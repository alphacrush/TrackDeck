using System.Diagnostics;
using System.Runtime.InteropServices;
using TrackDeck.Engine.Touchpad;

namespace TrackDeck.Engine.Input;

/// <summary>
/// Manages global trackpad cursor locking using low-level mouse & keyboard hooks plus ClipCursor.
/// - Toggleable via UI button or global Ctrl+Shift+L hotkey.
/// - Pressing Esc ALWAYS immediately releases the cursor lock.
/// </summary>
public sealed class CursorLockManager : IDisposable
{
    private static IntPtr _staticMouseHook;
    private static IntPtr _staticKeyboardHook;
    private static volatile bool _staticIsLocked;
    private static volatile bool _doubleClickToggleEnabled = true;

    private readonly NativeMethods.LowLevelProc _mouseProc;
    private readonly NativeMethods.LowLevelProc _keyboardProc;
    private long _lastRightClickMs;
    private int _lastRightClickX;
    private int _lastRightClickY;
    private long _suppressRightUpUntilMs;
    private bool _ctrlShiftLLatch;
    private bool _ctrlShiftHLatch;
    private bool _disposed;

    private const long DoubleClickMaxMs = 420;
    private const int DoubleClickMaxDistPx = 28;

    public bool IsLocked => _staticIsLocked;
    public bool DoubleClickToggleEnabled => _doubleClickToggleEnabled;

    public event Action<bool>? LockStateChanged;
    public event Action? HudToggleRequested;
    public event Action<string>? LogMessage;

    public CursorLockManager()
    {
        // Keep delegate references alive for the entire lifetime of the hooks
        _mouseProc = MouseHookCallback;
        _keyboardProc = KeyboardHookCallback;
    }

    public void SetDoubleClickToggleEnabled(bool enabled)
    {
        _doubleClickToggleEnabled = enabled;
        _lastRightClickMs = 0;
        _suppressRightUpUntilMs = 0;
        LogMessage?.Invoke(enabled
            ? "Double right-click toggle ENABLED (right-click 2× anywhere to lock/unlock)."
            : "Double right-click toggle DISABLED.");
    }

    public void Start()
    {
        using var currentProcess = Process.GetCurrentProcess();
        using var currentModule = currentProcess.MainModule;
        var moduleHandle = NativeMethods.GetModuleHandle(currentModule?.ModuleName);

        if (_staticKeyboardHook == IntPtr.Zero)
        {
            _staticKeyboardHook = NativeMethods.SetWindowsHookEx(
                NativeMethods.WH_KEYBOARD_LL,
                _keyboardProc,
                moduleHandle,
                0);

            if (_staticKeyboardHook == IntPtr.Zero)
                LogMessage?.Invoke($"Failed to install keyboard hook (Win32 error {Marshal.GetLastWin32Error()}).");
        }

        if (_staticMouseHook == IntPtr.Zero)
        {
            _staticMouseHook = NativeMethods.SetWindowsHookEx(
                NativeMethods.WH_MOUSE_LL,
                _mouseProc,
                moduleHandle,
                0);

            if (_staticMouseHook == IntPtr.Zero)
                LogMessage?.Invoke($"Failed to install mouse hook (Win32 error {Marshal.GetLastWin32Error()}).");
        }
    }

    public void SetLocked(bool locked)
    {
        if (locked == _staticIsLocked)
            return;

        if (locked)
        {
            _staticIsLocked = true;
            if (NativeMethods.GetCursorPos(out var pt))
            {
                var clipRect = new NativeMethods.RECT
                {
                    Left = pt.X,
                    Top = pt.Y,
                    Right = pt.X + 1,
                    Bottom = pt.Y + 1
                };
                NativeMethods.ClipCursor(ref clipRect);
            }

            LogMessage?.Invoke("Trackpad cursor LOCKED. Press Esc or Ctrl+Shift+L to release.");
        }
        else
        {
            _staticIsLocked = false;
            NativeMethods.ClipCursor(IntPtr.Zero);
            LogMessage?.Invoke("Trackpad cursor UNLOCKED (normal mouse mode active).");
        }

        LockStateChanged?.Invoke(_staticIsLocked);
    }

    public void Toggle() => SetLocked(!_staticIsLocked);

    public static void EmergencyUnlock()
    {
        _staticIsLocked = false;
        NativeMethods.ClipCursor(IntPtr.Zero);

        if (_staticMouseHook != IntPtr.Zero)
        {
            NativeMethods.UnhookWindowsHookEx(_staticMouseHook);
            _staticMouseHook = IntPtr.Zero;
        }

        if (_staticKeyboardHook != IntPtr.Zero)
        {
            NativeMethods.UnhookWindowsHookEx(_staticKeyboardHook);
            _staticKeyboardHook = IntPtr.Zero;
        }
    }

    private IntPtr MouseHookCallback(int nCode, IntPtr wParam, IntPtr lParam)
    {
        if (nCode >= 0)
        {
            var msg = wParam.ToInt32();

            // Double right-click anywhere toggles TrackDeck Lock Mode globally (works inside VirtualDJ
            // and never interferes with left-clicks, light touch taps, Hot Cues, or EQ knob double-tap resets).
            if (_doubleClickToggleEnabled)
            {
                if (msg == NativeMethods.WM_RBUTTONUP && _suppressRightUpUntilMs > 0)
                {
                    var expireAt = _suppressRightUpUntilMs;
                    _suppressRightUpUntilMs = 0;
                    if (Environment.TickCount64 <= expireAt)
                        return (IntPtr)1;
                }

                if (msg == NativeMethods.WM_RBUTTONDOWN)
                {
                    var ptX = Marshal.ReadInt32(lParam, 0);
                    var ptY = Marshal.ReadInt32(lParam, 4);
                    var now = Environment.TickCount64;

                    var isDoubleRightClick =
                        _lastRightClickMs > 0 &&
                        now - _lastRightClickMs <= DoubleClickMaxMs &&
                        Math.Abs(ptX - _lastRightClickX) <= DoubleClickMaxDistPx &&
                        Math.Abs(ptY - _lastRightClickY) <= DoubleClickMaxDistPx;

                    if (isDoubleRightClick)
                    {
                        _lastRightClickMs = 0; // Reset so triple right-click never flips back
                        _suppressRightUpUntilMs = now + 350; // Swallow only the toggle's release (auto-expires)
                        Toggle();
                        return (IntPtr)1;
                    }

                    _lastRightClickMs = now;
                    _lastRightClickX = ptX;
                    _lastRightClickY = ptY;
                }
            }

            if (_staticIsLocked)
            {
                // Suppress all mouse movement, clicks, and scrolls while locked so
                // touchpad gestures never click around VirtualDJ or the desktop.
                return (IntPtr)1;
            }
        }

        return NativeMethods.CallNextHookEx(_staticMouseHook, nCode, wParam, lParam);
    }

    private IntPtr KeyboardHookCallback(int nCode, IntPtr wParam, IntPtr lParam)
    {
        if (nCode >= 0)
        {
            var msg = wParam.ToInt32();
            var isKeyDown = msg == NativeMethods.WM_KEYDOWN || msg == NativeMethods.WM_SYSKEYDOWN;
            var isKeyUp = msg == NativeMethods.WM_KEYUP || msg == NativeMethods.WM_SYSKEYUP;
            var vkCode = (int)Marshal.ReadInt32(lParam);

            // Esc ALWAYS immediately releases the cursor lock
            if (isKeyDown && vkCode == NativeMethods.VK_ESCAPE && _staticIsLocked)
            {
                SetLocked(false);
                return (IntPtr)1;
            }

            // Global hotkey: Ctrl+Shift+L toggles Trackpad Lock
            if (vkCode == NativeMethods.VK_L)
            {
                if (isKeyUp)
                {
                    _ctrlShiftLLatch = false;
                }
                else if (isKeyDown && !_ctrlShiftLLatch)
                {
                    var ctrlDown = (NativeMethods.GetAsyncKeyState(NativeMethods.VK_CONTROL) & 0x8000) != 0;
                    var shiftDown = (NativeMethods.GetAsyncKeyState(NativeMethods.VK_SHIFT) & 0x8000) != 0;

                    if (ctrlDown && shiftDown)
                    {
                        _ctrlShiftLLatch = true;
                        Toggle();
                        return (IntPtr)1;
                    }
                }
            }

            // Global hotkey: Ctrl+Shift+H toggles floating HUD overlay
            if (vkCode == NativeMethods.VK_H)
            {
                if (isKeyUp)
                {
                    _ctrlShiftHLatch = false;
                }
                else if (isKeyDown && !_ctrlShiftHLatch)
                {
                    var ctrlDown = (NativeMethods.GetAsyncKeyState(NativeMethods.VK_CONTROL) & 0x8000) != 0;
                    var shiftDown = (NativeMethods.GetAsyncKeyState(NativeMethods.VK_SHIFT) & 0x8000) != 0;

                    if (ctrlDown && shiftDown)
                    {
                        _ctrlShiftHLatch = true;
                        HudToggleRequested?.Invoke();
                        return (IntPtr)1;
                    }
                }
            }
        }

        return NativeMethods.CallNextHookEx(_staticKeyboardHook, nCode, wParam, lParam);
    }

    public void Dispose()
    {
        if (_disposed)
            return;

        _disposed = true;
        EmergencyUnlock();
    }
}
