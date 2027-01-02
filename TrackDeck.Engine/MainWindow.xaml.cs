using System.IO;
using System.Text.Json;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Threading;
using Microsoft.Web.WebView2.Core;
using TrackDeck.Engine.Audio;
using TrackDeck.Engine.Bridge;
using TrackDeck.Engine.Input;
using TrackDeck.Engine.Midi;
using TrackDeck.Engine.Overlay;
using TrackDeck.Engine.Remote;
using TrackDeck.Engine.Touchpad;
using TrackDeck.Engine.Updates;

namespace TrackDeck.Engine;

public partial class MainWindow : Window
{
    private const string DevServerUrl = "http://localhost:5173";
    private const string ReleaseHost = "app.trackdeck";
    private const long LiveWindowMs = 1500;

    private readonly PrecisionTouchpadReader _touchpad = new();
    private readonly CursorLockManager _cursorLock = new();
    private readonly MidiEngine _midi = new();
    private readonly TouchOverlayWindow _hudOverlay = new();
    private readonly VirtualDjTrackReader _trackReader = new();
    private readonly WaveformExtractor _waveformExtractor = new();
    private readonly AutoUpdater _updater = new();
    private WaveformDataMessage? _lastWave1;
    private WaveformDataMessage? _lastWave2;
    private string? _lastWavePath1;
    private string? _lastWavePath2;
    private readonly DispatcherTimer _statusTimer;
    private readonly DispatcherTimer _midiRescanTimer;
    private readonly DispatcherTimer _trackPollTimer;
    private readonly Dictionary<string, int> _controlValues = new();
    private readonly Dictionary<int, bool> _ledStates = new()
    {
        // All 8 stems default to unmuted/active (true) until VirtualDJ reports muted on CC 72-79
        [38] = true, [39] = true, [40] = true, [41] = true,
        [58] = true, [59] = true, [60] = true, [61] = true,
    };

    private static readonly Dictionary<int, (int Note, bool Invert)> PadFeedbackCcToNote = new()
    {
        // Deck 1 Transport (normal: >0 = active, 0 = off)
        [51] = (11, false), [52] = (12, false), [53] = (13, false),
        // Deck 2 Transport (normal: >0 = active, 0 = off)
        [54] = (21, false), [55] = (22, false), [56] = (23, false),
        // EQ Mode switch (CC 57 = Frequency EQ -> Note 70, CC 58 = Stems -> Note 71)
        [57] = (70, false), [58] = (71, false),
        // Deck 1 Hot Cues (normal: >0 = cue set, 0 = empty/grey)
        [12] = (30, false), [13] = (31, false), [14] = (32, false), [15] = (33, false),
        // Deck 1 Auto-Loops (normal: >0 = loop active, 0 = off/grey)
        [16] = (34, false), [17] = (35, false), [18] = (36, false), [19] = (37, false),
        // Deck 2 Hot Cues (normal: >0 = cue set, 0 = empty/grey)
        [22] = (50, false), [23] = (51, false), [24] = (52, false), [25] = (53, false),
        // Deck 2 Auto-Loops (normal: >0 = loop active, 0 = off/grey)
        [26] = (54, false), [27] = (55, false), [28] = (56, false), [29] = (57, false),
        // Deck 1 Stems (inverted: 0 = active/colored, 127 = muted/grey)
        [72] = (38, true),  [73] = (39, true),  [74] = (40, true),  [75] = (41, true),
        // Deck 2 Stems (inverted: 0 = active/colored, 127 = muted/grey)
        [76] = (58, true),  [77] = (59, true),  [78] = (60, true),  [79] = (61, true),
    };
    private readonly object _rotSync = new();
    private int _lastRot1 = -1;
    private int _lastRot2 = -1;
    private long _lastRot1PhoneMs;
    private long _lastRot2PhoneMs;
    private int _lastBeat1 = -1;
    private int _lastBeat2 = -1;
    private long _lastBeat1PhoneMs;
    private long _lastBeat2PhoneMs;
    private long _lastBeat1UiMs;
    private long _lastBeat2UiMs;
    private readonly int[] _lastStemLvl = { -1, -1, -1, -1, -1, -1, -1, -1 };
    private readonly long[] _lastStemLvlPhoneMs = new long[8];
    private readonly long[] _lastStemLvlUiMs = new long[8];
    private PhoneRemoteServer? _phoneServer;
    private bool _hudOverlayEnabled = true;
    private double _hudOpacity = 1.0;
    private bool _wasVdjRunning;
    private string _mixerMode = "eq";
    private bool _mixerModeSyncedFromMidi;

    private static readonly Dictionary<int, string> FeedbackCcToControl = new()
    {
        [80] = "d1-pitch",
        [81] = "d1-eq-high",
        [82] = "d1-eq-mid",
        [83] = "d1-eq-low",
        [84] = "d1-filter",
        [85] = "d1-vol",
        [86] = "d2-pitch",
        [87] = "d2-eq-high",
        [88] = "d2-eq-mid",
        [89] = "d2-eq-low",
        [90] = "d2-filter",
        [91] = "d2-vol",
        [92] = "crossfader",
        [96] = "d1-gain",
        [97] = "d2-gain",
        [108] = "d1-stem-instru",
        [109] = "d1-stem-hihat",
        [110] = "d1-stem-vocal",
        [111] = "d1-stem-kick",
        [112] = "d1-stem-bass",
        [113] = "d2-stem-instru",
        [114] = "d2-stem-hihat",
        [115] = "d2-stem-vocal",
        [116] = "d2-stem-kick",
        [117] = "d2-stem-bass",
    };

    private static readonly Dictionary<int, string> InputCcToControl = new()
    {
        [11] = "d1-pitch",
        [21] = "d2-pitch",
        [30] = "d1-eq-high",
        [31] = "d1-eq-mid",
        [32] = "d1-eq-low",
        [33] = "d1-filter",
        [35] = "d1-gain",
        [40] = "d2-eq-high",
        [41] = "d2-eq-mid",
        [42] = "d2-eq-low",
        [43] = "d2-filter",
        [45] = "d2-gain",
        [50] = "crossfader",
        [70] = "d1-vol",
        [71] = "d2-vol",
        [98] = "d1-stem-instru",
        [99] = "d1-stem-hihat",
        [100] = "d1-stem-vocal",
        [101] = "d1-stem-kick",
        [102] = "d1-stem-bass",
        [103] = "d2-stem-instru",
        [104] = "d2-stem-hihat",
        [105] = "d2-stem-vocal",
        [106] = "d2-stem-kick",
        [107] = "d2-stem-bass",
    };
    private readonly JsonSerializerOptions _jsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase
    };

    private HwndSource? _hwndSource;
    private int _activeFingers;
    private bool _webViewReady;
    private bool _lastTouchpadLive;
#if DEBUG
    private int _devRetryAttempts;
#endif

    public MainWindow()
    {
        InitializeComponent();

        // Set pure black WebView2 background in code-behind to avoid XAML ColorConverter quirks
        WebView.DefaultBackgroundColor = System.Drawing.Color.Black;

        _touchpad.ContactsUpdated += OnTouchContactsUpdated;
        _touchpad.LogMessage += msg => PostLog("info", msg);

        _cursorLock.LockStateChanged += locked => Dispatcher.BeginInvoke(() =>
        {
            if (_hudOverlayEnabled)
                _hudOverlay.ShowOverlay();
            else
                _hudOverlay.HideOverlay();
            PostStatus();
        });
        _cursorLock.HudToggleRequested += () => Dispatcher.BeginInvoke(() =>
        {
            SetHudOverlayEnabled(!_hudOverlayEnabled);
            PostLog("info", _hudOverlayEnabled
                ? "Floating HUD overlay ENABLED (Ctrl+Shift+H)."
                : "Floating HUD overlay DISABLED (Ctrl+Shift+H).");
        });
        _cursorLock.LogMessage += msg => PostLog("info", msg);

        _midi.ConnectionStateChanged += () => Dispatcher.BeginInvoke(() => PostStatus());
        _midi.MessageSent += msg => Dispatcher.BeginInvoke(() =>
        {
            _hudOverlay.SetLastMidiText(
                msg.Ok
                    ? $"TX {msg.MessageType} · CH{msg.Channel} · {msg.Data1}:{msg.Data2}"
                    : $"TX ERR · {msg.Detail}",
                msg.Ok);
            PostJson(msg);
            BroadcastToPhones(msg);
        });
        _midi.MessageReceived += msg =>
        {
            // Dedicated echo-free Transport / EQ Mode / Performance Pad feedback:
            // - Transport (CC 51-56), EQ Mode (CC 57-58), Hot Cues (CC 12-15, 22-25) & Loops (CC 16-19, 26-29): >0 = lit, 0 = off
            // - Stems (CC 72-79): 0 = unmuted/lit, 127 = muted/grey
            if (msg.Channel == 1 &&
                msg.MessageType == "cc" &&
                PadFeedbackCcToNote.TryGetValue(msg.Data1, out var padMap))
            {
                var isActive = padMap.Invert ? msg.Data2 == 0 : msg.Data2 > 0;
                msg = msg with
                {
                    MessageType = isActive ? "noteOn" : "noteOff",
                    Data1 = padMap.Note,
                    Data2 = isActive ? 127 : 0
                };
            }

            var isRot1 = msg.Channel == 1 && msg.MessageType == "cc" && msg.Data1 == 60;
            var isRot2 = msg.Channel == 1 && msg.MessageType == "cc" && msg.Data1 == 61;
            var isLevel1 = msg.Channel == 1 && msg.MessageType == "cc" && msg.Data1 == 66;
            var isLevel2 = msg.Channel == 1 && msg.MessageType == "cc" && msg.Data1 == 67;
            var stemSlot = msg.Channel == 1 && msg.MessageType == "cc"
                ? msg.Data1 switch
                {
                    39 => 0, 37 => 1, 49 => 2, 44 => 3,
                    46 => 4, 47 => 5, 48 => 6, 59 => 7,
                    _ => -1
                }
                : -1;

            // Thread-safe deduplication & rate-limiting of high-frequency rotation & audio/stem ticks
            // so neither the WPF Dispatcher nor WebView2/Phone gets starved during two-deck play.
            var shouldBroadcastPhone = true;
            var shouldPostUi = true;
            var isDroppable = isRot1 || isRot2 || isLevel1 || isLevel2 || stemSlot >= 0;
            if (isDroppable)
            {
                var now = Environment.TickCount64;
                lock (_rotSync)
                {
                    if (isRot1)
                    {
                        if (msg.Data2 == _lastRot1) return;
                        _lastRot1 = msg.Data2;
                        shouldBroadcastPhone = now - _lastRot1PhoneMs >= 28;
                        if (shouldBroadcastPhone) _lastRot1PhoneMs = now;
                    }
                    else if (isRot2)
                    {
                        if (msg.Data2 == _lastRot2) return;
                        _lastRot2 = msg.Data2;
                        shouldBroadcastPhone = now - _lastRot2PhoneMs >= 28;
                        if (shouldBroadcastPhone) _lastRot2PhoneMs = now;
                    }
                    else if (isLevel1)
                    {
                        if (msg.Data2 == _lastBeat1) return;
                        _lastBeat1 = msg.Data2;
                        shouldPostUi = msg.Data2 == 0 || now - _lastBeat1UiMs >= 33;
                        if (shouldPostUi) _lastBeat1UiMs = now;
                        shouldBroadcastPhone = msg.Data2 == 0 || now - _lastBeat1PhoneMs >= 36;
                        if (shouldBroadcastPhone) _lastBeat1PhoneMs = now;
                    }
                    else if (isLevel2)
                    {
                        if (msg.Data2 == _lastBeat2) return;
                        _lastBeat2 = msg.Data2;
                        shouldPostUi = msg.Data2 == 0 || now - _lastBeat2UiMs >= 33;
                        if (shouldPostUi) _lastBeat2UiMs = now;
                        shouldBroadcastPhone = msg.Data2 == 0 || now - _lastBeat2PhoneMs >= 36;
                        if (shouldBroadcastPhone) _lastBeat2PhoneMs = now;
                    }
                    else
                    {
                        if (msg.Data2 == _lastStemLvl[stemSlot]) return;
                        _lastStemLvl[stemSlot] = msg.Data2;
                        shouldPostUi = msg.Data2 == 0 || now - _lastStemLvlUiMs[stemSlot] >= 33;
                        if (shouldPostUi) _lastStemLvlUiMs[stemSlot] = now;
                        shouldBroadcastPhone = msg.Data2 == 0 || now - _lastStemLvlPhoneMs[stemSlot] >= 40;
                        if (shouldBroadcastPhone) _lastStemLvlPhoneMs[stemSlot] = now;
                    }
                }
            }

            if (!shouldBroadcastPhone && !shouldPostUi)
                return;

            // Serialize once for Desktop WebView2 & Phone WebSocket
            var json = JsonSerializer.Serialize(msg, _jsonOptions);

            if (shouldBroadcastPhone)
                _phoneServer?.BroadcastJson(json, droppable: isDroppable);

            if (!shouldPostUi)
                return;

            Dispatcher.BeginInvoke(() =>
            {
                HandleMidiFeedbackState(msg);
                if (_webViewReady && WebView.CoreWebView2 is not null)
                {
                    try { WebView.CoreWebView2.PostWebMessageAsJson(json); } catch { }
                }
            });
        };
        _midi.LogMessage += msg => PostLog("info", msg);

        _statusTimer = new DispatcherTimer
        {
            Interval = TimeSpan.FromMilliseconds(350)
        };
        _statusTimer.Tick += (_, _) =>
        {
            var isLive = IsTouchpadLive();
            if (isLive != _lastTouchpadLive)
            {
                _lastTouchpadLive = isLive;
                PostStatus();
            }
        };

        _midiRescanTimer = new DispatcherTimer
        {
            Interval = TimeSpan.FromSeconds(2.5)
        };
        _midiRescanTimer.Tick += (_, _) =>
        {
            if (!_midi.IsConnected || !_midi.IsInputConnected)
                _midi.ScanAndConnect();
        };

        _trackReader.TrackInfoUpdated += msg => Dispatcher.BeginInvoke(() =>
        {
            if (!_mixerModeSyncedFromMidi && !string.IsNullOrWhiteSpace(msg.EqMode))
            {
                _mixerMode = msg.EqMode;
                _hudOverlay.SetMixerMode(_mixerMode == "stems");
            }
            PostJson(msg);
            BroadcastToPhones(msg);
            QueueWaveformExtract(1, _trackReader.CurrentDeck1Path, msg.Deck1?.Title);
            QueueWaveformExtract(2, _trackReader.CurrentDeck2Path, msg.Deck2?.Title);
        });
        _trackPollTimer = new DispatcherTimer
        {
            Interval = TimeSpan.FromMilliseconds(300)
        };
        _trackPollTimer.Tick += (_, _) => _ = Task.Run(PollVirtualDjState);

        _updater.StatusChanged += msg => Dispatcher.BeginInvoke(() => PostJson(msg));
        _updater.RequestAppShutdown += () => Dispatcher.BeginInvoke(() => Application.Current.Shutdown());

        SourceInitialized += OnSourceInitialized;
        Loaded += OnLoaded;
        Closing += OnClosing;
    }

    private void OnSourceInitialized(object? sender, EventArgs e)
    {
        var hwnd = new WindowInteropHelper(this).Handle;
        ApplyDarkTitleBar(hwnd);
        _hwndSource = HwndSource.FromHwnd(hwnd);
        _hwndSource?.AddHook(WndProc);

        _touchpad.Register(hwnd);
        _cursorLock.Start();
        _midi.ScanAndConnect();

        var webRoot = ResolveDistPath() ?? Path.Combine(AppContext.BaseDirectory, "wwwroot");
        _phoneServer = new PhoneRemoteServer(webRoot, 8765);
        _phoneServer.MessageReceived += json => Dispatcher.BeginInvoke(() => HandleIncomingJson(json, fromPhone: true));
        _phoneServer.ClientCountChanged += _ => Dispatcher.BeginInvoke(() => PostStatus());
        _phoneServer.LogMessage += msg => PostLog("info", msg);
        _phoneServer.Start();

        _statusTimer.Start();
        _midiRescanTimer.Start();
        _trackPollTimer.Start();
        _ = Task.Run(() => _trackReader.Poll());
    }

    private async void OnLoaded(object sender, RoutedEventArgs e)
    {
        try
        {
            var userDataFolder = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "TrackDeck",
                "WebView2");

            var env = await CoreWebView2Environment.CreateAsync(userDataFolder: userDataFolder);
            await WebView.EnsureCoreWebView2Async(env);

            var core = WebView.CoreWebView2;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsZoomControlEnabled = false;
            core.Settings.IsPinchZoomEnabled = false;
#if DEBUG
            core.Settings.AreDevToolsEnabled = true;
#else
            core.Settings.AreDevToolsEnabled = false;
#endif
            core.WebMessageReceived += OnWebMessageReceived;
            core.NavigationCompleted += OnNavigationCompleted;
            core.NewWindowRequested += (_, args) =>
            {
                if (Uri.TryCreate(args.Uri, UriKind.Absolute, out var uri) &&
                    (uri.Scheme == Uri.UriSchemeHttps || uri.Scheme == Uri.UriSchemeHttp))
                {
                    args.Handled = true;
                    try
                    {
                        System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo
                        {
                            FileName = uri.AbsoluteUri,
                            UseShellExecute = true
                        });
                    }
                    catch { }
                }
            };

            _webViewReady = true;

            // Silently check GitHub Releases for updates shortly after startup
            _ = Task.Run(async () =>
            {
                await Task.Delay(4000).ConfigureAwait(false);
                await _updater.CheckForUpdatesAsync(manual: false).ConfigureAwait(false);
            });

#if DEBUG
            core.Navigate(DevServerUrl);
#else
            var distPath = ResolveDistPath();
            if (distPath is not null)
            {
                core.SetVirtualHostNameToFolderMapping(
                    ReleaseHost,
                    distPath,
                    CoreWebView2HostResourceAccessKind.Allow);
                core.Navigate($"https://{ReleaseHost}/index.html");
            }
            else
            {
                core.NavigateToString(
                    "<body style='background:#000;color:#fff;font-family:sans-serif;display:grid;place-items:center;height:100vh;margin:0'>" +
                    "<div><h2>TrackDeck UI bundle not found</h2><p>Run <code>npm run build</code> inside <code>TrackDeck.UI</code> and rebuild in Release mode.</p></div></body>");
            }
#endif
        }
        catch (Exception ex)
        {
            MessageBox.Show(
                $"WebView2 failed to initialize:\n{ex.Message}\n\nMake sure the Microsoft Edge WebView2 Runtime is installed.",
                "TrackDeck",
                MessageBoxButton.OK,
                MessageBoxImage.Error);
        }
    }

    private static string? ResolveDistPath()
    {
        var baseDir = AppContext.BaseDirectory;

        // Primary Release bundle path populated by build.ps1
        var wwwrootDir = Path.Combine(baseDir, "wwwroot");
        if (File.Exists(Path.Combine(wwwrootDir, "index.html")))
            return wwwrootDir;

        var besideExe = Path.Combine(baseDir, "dist");
        if (File.Exists(Path.Combine(besideExe, "index.html")))
            return besideExe;

        var siblingProject = Path.GetFullPath(Path.Combine(baseDir, "..", "..", "..", "..", "TrackDeck.UI", "dist"));
        if (File.Exists(Path.Combine(siblingProject, "index.html")))
            return siblingProject;

        return null;
    }

    private void OnNavigationCompleted(object? sender, CoreWebView2NavigationCompletedEventArgs e)
    {
        if (e.IsSuccess)
        {
#if DEBUG
            _devRetryAttempts = 0;
#endif
            PostStatus();
            return;
        }

#if DEBUG
        // If Vite dev server is still booting, retry cleanly a few times
        if (_devRetryAttempts < 12 && _webViewReady)
        {
            _devRetryAttempts++;
            _ = RetryDevNavigateAsync();
        }
#endif
    }

#if DEBUG
    private async Task RetryDevNavigateAsync()
    {
        await Task.Delay(500);
        if (_webViewReady && WebView.CoreWebView2 is not null)
            WebView.CoreWebView2.Navigate(DevServerUrl);
    }
#endif

    private IntPtr WndProc(IntPtr hwnd, int msg, IntPtr wParam, IntPtr lParam, ref bool handled)
    {
        if (msg == NativeMethods.WM_INPUT)
        {
            _touchpad.ProcessWmInput(lParam);
        }

        return IntPtr.Zero;
    }

    private void OnTouchContactsUpdated(IReadOnlyList<TouchContactDto> contacts)
    {
        _activeFingers = contacts.Count;
        if (_cursorLock.IsLocked && _hudOverlayEnabled)
            _hudOverlay.UpdateContacts(contacts);

        var isLive = IsTouchpadLive();
        var liveChanged = isLive != _lastTouchpadLive;
        _lastTouchpadLive = isLive;

        var frame = new TouchFrameMessage(
            "touch",
            _touchpad.IsDeviceDetected,
            _touchpad.DeviceName,
            _cursorLock.IsLocked,
            DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
            contacts);

        PostJson(frame);

        if (liveChanged)
            PostStatus();
    }

    private void OnWebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        try
        {
            var json = e.WebMessageAsJson;
            if (string.IsNullOrWhiteSpace(json))
                return;

            // Support both postMessage(object) and postMessage(JSON.stringify(object))
            if (json.StartsWith('"'))
                json = JsonSerializer.Deserialize<string>(json) ?? string.Empty;

            if (string.IsNullOrWhiteSpace(json))
                return;

            HandleIncomingJson(json, fromPhone: false);
        }
        catch (Exception ex)
        {
            PostLog("warn", $"Invalid WebView message: {ex.Message}");
        }
    }

    private void HandleIncomingJson(string json, bool fromPhone)
    {
        try
        {
            var message = JsonSerializer.Deserialize<IncomingWebMessage>(json, _jsonOptions);
            if (message?.Action is null)
                return;

            switch (message.Action)
            {
                case "getStatus":
                    PostStatus();
                    SendStateSnapshot();
                    if (_trackReader.CurrentDeck1 is not null || _trackReader.CurrentDeck2 is not null)
                    {
                        var info = new TrackInfoMessage(
                            "trackInfo",
                            _trackReader.CurrentDeck1,
                            _trackReader.CurrentDeck2,
                            _trackReader.PitchRange,
                            _mixerMode,
                            DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
                        PostJson(info);
                        BroadcastToPhones(info);
                    }
                    if (_lastWave1 is not null)
                    {
                        PostJson(_lastWave1);
                        BroadcastToPhones(_lastWave1);
                    }
                    if (_lastWave2 is not null)
                    {
                        PostJson(_lastWave2);
                        BroadcastToPhones(_lastWave2);
                    }
                    break;

                case "toggleLock":
                    if (!fromPhone) _cursorLock.Toggle();
                    break;

                case "setLock":
                    if (!fromPhone && message.Locked.HasValue)
                        _cursorLock.SetLocked(message.Locked.Value);
                    break;

                case "rescanMidi":
                    _midi.ScanAndConnect(verbose: true);
                    PostStatus();
                    break;

                case "sendTestMidi":
                    _midi.SendTestMidi();
                    break;

                case "sendNoteOn":
                {
                    var noteCh = message.Channel ?? 1;
                    var noteNum = message.Note ?? 60;
                    _midi.SendNoteOn(noteCh, noteNum, message.Velocity ?? 100);
                    if (noteCh == 1)
                    {
                        var ts = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                        if (noteNum == 70 || noteNum == 71)
                        {
                            var nextMode = noteNum == 71 ? "stems" : "eq";
                            _mixerMode = nextMode;
                            _mixerModeSyncedFromMidi = true;
                            _hudOverlay.SetMixerMode(nextMode == "stems");
                            var modeMsg = new MixerModeMessage("mixerMode", nextMode, ts);
                            PostJson(modeMsg);
                            BroadcastToPhones(modeMsg);
                        }
                        else if (noteNum is 10 or 11 or 12 or 13 or 20 or 21 or 22 or 23 or (>= 30 and <= 41) or (>= 50 and <= 61))
                        {
                            var peerBtn = new PeerButtonMessage("peerButton", noteNum, true, ts);
                            if (fromPhone) PostJson(peerBtn);
                            else BroadcastToPhones(peerBtn);
                        }
                    }
                    break;
                }

                case "sendNoteOff":
                {
                    var offCh = message.Channel ?? 1;
                    var offNote = message.Note ?? 60;
                    _midi.SendNoteOff(offCh, offNote, message.Velocity ?? 0);
                    if (offCh == 1 && (offNote is 10 or 11 or 12 or 13 or 20 or 21 or 22 or 23 or (>= 30 and <= 41) or (>= 50 and <= 61)))
                    {
                        var peerBtn = new PeerButtonMessage("peerButton", offNote, false, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
                        if (fromPhone) PostJson(peerBtn);
                        else BroadcastToPhones(peerBtn);
                    }
                    break;
                }

                case "sendCC":
                {
                    var ch = message.Channel ?? 1;
                    var cc = message.Controller ?? 1;
                    var val = Math.Clamp(message.Value ?? 0, 0, 127);
                    _midi.SendControlChange(ch, cc, val);
                    if (ch == 1 && InputCcToControl.TryGetValue(cc, out var ctrlId))
                    {
                        _controlValues[ctrlId] = val;
                        var sync = new ControlSyncMessage("controlSync", ctrlId, val, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
                        PostJson(sync);
                        BroadcastToPhones(sync);
                    }
                    else if (ch == 1 && (cc == 10 || cc == 20) && val != 64)
                    {
                        var jogMsg = new PeerJogMessage("peerJog", cc == 10 ? 1 : 2, val - 64, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
                        if (fromPhone) PostJson(jogMsg);
                        else BroadcastToPhones(jogMsg);
                    }
                    break;
                }

                case "installVdjMapping":
                    if (!fromPhone) InstallVdjMapping();
                    break;

                case "checkForUpdates":
                    if (!fromPhone) _ = Task.Run(() => _updater.CheckForUpdatesAsync(manual: true));
                    break;

                case "downloadAndInstallUpdate":
                    if (!fromPhone) _ = Task.Run(() => _updater.DownloadAndInstallAsync());
                    break;

                case "setTopmost":
                    if (!fromPhone && message.Topmost.HasValue)
                    {
                        Topmost = message.Topmost.Value;
                        PostStatus();
                    }
                    break;

                case "setOpacity":
                    if (!fromPhone && message.Opacity.HasValue)
                    {
                        ApplyWindowOpacity(message.Opacity.Value);
                        PostStatus();
                    }
                    break;

                case "setDoubleClickToggle":
                    if (!fromPhone && message.Enabled.HasValue)
                    {
                        _cursorLock.SetDoubleClickToggleEnabled(message.Enabled.Value);
                        PostStatus();
                    }
                    break;

                case "setHudOverlay":
                    if (!fromPhone && message.Enabled.HasValue)
                    {
                        SetHudOverlayEnabled(message.Enabled.Value);
                    }
                    break;

                case "setHudPage":
                    if (!fromPhone && !string.IsNullOrWhiteSpace(message.Page))
                    {
                        _hudOverlay.SetPageMode(message.Page.Equals("waves", StringComparison.OrdinalIgnoreCase));
                    }
                    break;

                case "setHudOpacity":
                    if (!fromPhone && message.Opacity.HasValue)
                    {
                        _hudOpacity = Math.Clamp(message.Opacity.Value, 0.0, 1.0);
                        _hudOverlay.SetHudOpacity(_hudOpacity);
                        if (_hudOverlayEnabled && _hudOpacity > 0)
                            _hudOverlay.ShowOverlay();
                        PostStatus();
                    }
                    break;
            }
        }
        catch (Exception ex)
        {
            PostLog("warn", $"Invalid {(fromPhone ? "phone" : "WebView")} message: {ex.Message}");
        }
    }

    private void SetHudOverlayEnabled(bool enabled)
    {
        _hudOverlayEnabled = enabled;
        if (_hudOverlayEnabled)
            _hudOverlay.ShowOverlay();
        else
            _hudOverlay.HideOverlay();
        PostStatus();
    }

    private void PollVirtualDjState()
    {
        var vdjRunning = System.Diagnostics.Process.GetProcessesByName("virtualdj").Length > 0;
        if (!vdjRunning)
        {
            if (_wasVdjRunning || _trackReader.HasActiveTrackData || _lastWave1 is not null || _lastWave2 is not null)
            {
                _wasVdjRunning = false;
                _trackReader.ForceResetCache();
                Dispatcher.BeginInvoke(() =>
                {
                    _lastWave1 = null;
                    _lastWave2 = null;
                    _lastWavePath1 = null;
                    _lastWavePath2 = null;
                    var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                    var emptyTrack = new TrackInfoMessage("trackInfo", null, null, _trackReader.PitchRange, _mixerMode, now);
                    PostJson(emptyTrack);
                    BroadcastToPhones(emptyTrack);

                    var emptyW1 = new WaveformDataMessage("waveformData", 1, string.Empty, 0, 0, 0, string.Empty, string.Empty, string.Empty, now);
                    var emptyW2 = new WaveformDataMessage("waveformData", 2, string.Empty, 0, 0, 0, string.Empty, string.Empty, string.Empty, now);
                    PostJson(emptyW1);
                    BroadcastToPhones(emptyW1);
                    PostJson(emptyW2);
                    BroadcastToPhones(emptyW2);

                    // Also clear deck loaded / play / cue / sync LEDs immediately
                    foreach (var cc in new[] { 93, 94 })
                    {
                        var unloaded = new MidiInMessage("midiIn", "cc", 1, cc, 0, now);
                        PostJson(unloaded);
                        BroadcastToPhones(unloaded);
                    }
                    foreach (var note in new[] { 11, 12, 13, 21, 22, 23 })
                    {
                        var off = new MidiInMessage("midiIn", "noteOff", 1, note, 0, now);
                        PostJson(off);
                        BroadcastToPhones(off);
                    }
                });
            }
            return;
        }

        if (!_wasVdjRunning)
        {
            _wasVdjRunning = true;
            _trackReader.ForceResetCache();
        }

        _trackReader.Poll();
    }

    private void QueueWaveformExtract(int deck, string? filePath, string? title)
    {
        var lastPath = deck == 1 ? _lastWavePath1 : _lastWavePath2;
        if (string.Equals(lastPath, filePath, StringComparison.OrdinalIgnoreCase))
            return;

        if (deck == 1) _lastWavePath1 = filePath;
        else _lastWavePath2 = filePath;

        if (string.IsNullOrWhiteSpace(filePath))
        {
            var empty = new WaveformDataMessage(
                "waveformData",
                deck,
                title ?? string.Empty,
                0,
                0,
                0,
                string.Empty,
                string.Empty,
                string.Empty,
                DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
            if (deck == 1) _lastWave1 = null;
            else _lastWave2 = null;
            PostJson(empty);
            BroadcastToPhones(empty);
            return;
        }

        _ = Task.Run(() =>
        {
            var wave = _waveformExtractor.ExtractForDeck(deck, filePath, title);
            if (wave is null)
                return;

            Dispatcher.BeginInvoke(() =>
            {
                if (deck == 1) _lastWave1 = wave;
                else _lastWave2 = wave;
                PostJson(wave);
                BroadcastToPhones(wave);
            });
        });
    }

    private void InstallVdjMapping()
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var docs = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
        var devicesDir = Path.Combine(docs, "VirtualDJ", "Devices");
        var mappersDir = Path.Combine(docs, "VirtualDJ", "Mappers");

        try
        {
            var sourceDir = ResolveVirtualDjSourcePath();
            if (sourceDir is null)
            {
                PostJson(new VdjInstallResultMessage(
                    "vdjInstallResult",
                    false,
                    "Could not locate VirtualDJ XML files (TrackDeck_Device.xml / TrackDeck_Mapper.xml).",
                    devicesDir,
                    mappersDir,
                    now));
                return;
            }

            var deviceSrc = Path.Combine(sourceDir, "TrackDeck_Device.xml");
            var mapperSrc = Path.Combine(sourceDir, "TrackDeck_Mapper.xml");

            Directory.CreateDirectory(devicesDir);
            Directory.CreateDirectory(mappersDir);

            File.Copy(deviceSrc, Path.Combine(devicesDir, "TrackDeck_Device.xml"), overwrite: true);
            File.Copy(mapperSrc, Path.Combine(mappersDir, "TrackDeck_Mapper.xml"), overwrite: true);

            var takeoverNote = TrySetVirtualDjInstantTakeover(docs);
            var okMsg = string.IsNullOrEmpty(takeoverNote)
                ? "Installed TrackDeck_Device.xml & TrackDeck_Mapper.xml into Documents\\VirtualDJ."
                : $"Installed VDJ mapping into Documents\\VirtualDJ. {takeoverNote}";
            PostLog("info", okMsg);
            PostJson(new VdjInstallResultMessage(
                "vdjInstallResult",
                true,
                okMsg,
                devicesDir,
                mappersDir,
                now));
        }
        catch (Exception ex)
        {
            var errMsg = $"Failed to install VDJ mapping: {ex.Message}";
            PostLog("warn", errMsg);
            PostJson(new VdjInstallResultMessage(
                "vdjInstallResult",
                false,
                errMsg,
                devicesDir,
                mappersDir,
                now));
        }
    }

    private static string TrySetVirtualDjInstantTakeover(string docsDir)
    {
        try
        {
            var settingsPath = Path.Combine(docsDir, "VirtualDJ", "settings.xml");
            if (!File.Exists(settingsPath))
                return string.Empty;

            if (System.Diagnostics.Process.GetProcessesByName("virtualdj").Length > 0)
                return "Restart VirtualDJ to apply (close it first to auto-set Instant takeover).";

            var doc = System.Xml.Linq.XDocument.Load(settingsPath);
            var root = doc.Root;
            if (root is null)
                return string.Empty;

            var changed = false;
            foreach (var tag in new[] { "controllerTakeoverMode", "controllerTakeoverModePitch" })
            {
                var el = doc.Descendants(tag).FirstOrDefault();
                if (el is not null)
                {
                    if (!string.Equals(el.Value, "Instant", StringComparison.OrdinalIgnoreCase))
                    {
                        el.Value = "Instant";
                        changed = true;
                    }
                }
                else
                {
                    root.Add(new System.Xml.Linq.XElement(tag, "Instant"));
                    changed = true;
                }
            }

            if (changed)
                doc.Save(settingsPath);

            return "Takeover mode set to Instant.";
        }
        catch
        {
            return string.Empty;
        }
    }

    private static string? ResolveVirtualDjSourcePath()
    {
        var baseDir = AppContext.BaseDirectory;
        var besideExe = Path.Combine(baseDir, "VirtualDJ");
        if (File.Exists(Path.Combine(besideExe, "TrackDeck_Device.xml")) &&
            File.Exists(Path.Combine(besideExe, "TrackDeck_Mapper.xml")))
            return besideExe;

        var siblingProject = Path.GetFullPath(Path.Combine(baseDir, "..", "..", "..", "..", "VirtualDJ"));
        if (File.Exists(Path.Combine(siblingProject, "TrackDeck_Device.xml")) &&
            File.Exists(Path.Combine(siblingProject, "TrackDeck_Mapper.xml")))
            return siblingProject;

        return null;
    }

    private bool IsTouchpadLive()
    {
        if (!_touchpad.IsDeviceDetected || _touchpad.LastReportTimestampMs == 0)
            return false;

        return Environment.TickCount64 - _touchpad.LastReportTimestampMs <= LiveWindowMs;
    }

    private static void ApplyDarkTitleBar(IntPtr hwnd)
    {
        try
        {
            var darkMode = 1;
            NativeMethods.DwmSetWindowAttribute(hwnd, NativeMethods.DWMWA_USE_IMMERSIVE_DARK_MODE, ref darkMode, sizeof(int));

            // Pure black (#000000) caption background, subtle dark border, crisp light title text
            var captionColor = 0x00000000;
            NativeMethods.DwmSetWindowAttribute(hwnd, NativeMethods.DWMWA_CAPTION_COLOR, ref captionColor, sizeof(int));

            var borderColor = 0x001A1A1A;
            NativeMethods.DwmSetWindowAttribute(hwnd, NativeMethods.DWMWA_BORDER_COLOR, ref borderColor, sizeof(int));

            var textColor = 0x00EAEAEA;
            NativeMethods.DwmSetWindowAttribute(hwnd, NativeMethods.DWMWA_TEXT_COLOR, ref textColor, sizeof(int));
        }
        catch
        {
            // Ignore on older Windows versions without DWM caption color attributes
        }
    }

    private double _windowOpacity = 1.0;

    private void ApplyWindowOpacity(double opacity)
    {
        _windowOpacity = Math.Clamp(opacity, 0.4, 1.0);
        var hwnd = new WindowInteropHelper(this).Handle;
        if (hwnd == IntPtr.Zero)
            return;

        // Use Win32 layered window alpha so transparency works cleanly alongside WebView2
        var exStyle = NativeMethods.GetWindowLong(hwnd, NativeMethods.GWL_EXSTYLE);
        if ((exStyle & NativeMethods.WS_EX_LAYERED) == 0)
            NativeMethods.SetWindowLong(hwnd, NativeMethods.GWL_EXSTYLE, exStyle | NativeMethods.WS_EX_LAYERED);

        var alpha = (byte)Math.Clamp(Math.Round(_windowOpacity * 255.0), 102, 255);
        NativeMethods.SetLayeredWindowAttributes(hwnd, 0, alpha, NativeMethods.LWA_ALPHA);
    }

    private void PostStatus()
    {
        var status = new StatusMessage(
            "status",
            _touchpad.IsDeviceDetected,
            _touchpad.DeviceName,
            IsTouchpadLive(),
            _midi.IsConnected,
            _midi.ConnectedPortName,
            _midi.AvailablePorts,
            _midi.IsInputConnected,
            _midi.ConnectedInputPortName,
            _midi.AvailableInputPorts,
            _cursorLock.IsLocked,
            _cursorLock.DoubleClickToggleEnabled,
            _hudOverlayEnabled,
            Topmost,
            _windowOpacity,
            _hudOpacity,
            _activeFingers,
            _phoneServer?.IsRunning ?? false,
            _phoneServer?.ConnectedCount ?? 0,
            _phoneServer?.GetLanUrls() ?? Array.Empty<string>(),
#if DEBUG
            "Debug",
#else
            "Release",
#endif
            _updater.CurrentVersion
        );

        PostJson(status);
        BroadcastToPhones(status);
    }

    private void HandleMidiFeedbackState(MidiInMessage msg)
    {
        if (msg.Channel != 1)
            return;

        if (msg.MessageType == "cc" && msg.Data1 == 95)
        {
            var nextMode = msg.Data2 > 0 ? "stems" : "eq";
            _mixerModeSyncedFromMidi = true;
            if (nextMode != _mixerMode)
            {
                _mixerMode = nextMode;
                _hudOverlay.SetMixerMode(nextMode == "stems");
                var modeMsg = new MixerModeMessage("mixerMode", nextMode, msg.Timestamp);
                PostJson(modeMsg);
                BroadcastToPhones(modeMsg);
            }
            return;
        }

        if (msg.MessageType == "cc" && FeedbackCcToControl.TryGetValue(msg.Data1, out var ctrlId))
        {
            // Invert pitch feedback (CC 80/86) in C# to match our inverted CDJ pitch fader polarity
            // (VirtualDJ <bar> sends raw 0=-50%, 64=0%, 127=+50%, ignoring XML inverted="true").
            var rawVal = (msg.Data1 is 80 or 86) ? (127 - msg.Data2) : msg.Data2;
            var val = Math.Clamp(rawVal, 0, 127);
            _controlValues[ctrlId] = val;
            var sync = new ControlSyncMessage("controlSync", ctrlId, val, msg.Timestamp);
            PostJson(sync);
            BroadcastToPhones(sync);
        }
        else if (msg.MessageType is "noteOn" or "noteOff")
        {
            var lit = msg.MessageType == "noteOn" && msg.Data2 > 0;
            _ledStates[msg.Data1] = lit;
            if (lit && (msg.Data1 == 70 || msg.Data1 == 71))
            {
                var nextMode = msg.Data1 == 71 ? "stems" : "eq";
                _mixerModeSyncedFromMidi = true;
                if (nextMode != _mixerMode)
                {
                    _mixerMode = nextMode;
                    _hudOverlay.SetMixerMode(nextMode == "stems");
                    var modeMsg = new MixerModeMessage("mixerMode", nextMode, msg.Timestamp);
                    PostJson(modeMsg);
                    BroadcastToPhones(modeMsg);
                }
            }
        }
    }

    private void SendStateSnapshot()
    {
        var snap = new StateSnapshotMessage(
            "stateSnapshot",
            new Dictionary<string, int>(_controlValues),
            new Dictionary<int, bool>(_ledStates),
            _mixerMode,
            DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        PostJson(snap);
        BroadcastToPhones(snap);
    }

    private void BroadcastToPhones<T>(T payload)
    {
        if (_phoneServer is null || _phoneServer.ConnectedCount == 0)
            return;

        try
        {
            var json = JsonSerializer.Serialize(payload, _jsonOptions);
            _phoneServer.BroadcastJson(json);
        }
        catch
        {
            // Ignore transient shutdown errors
        }
    }

    private void PostLog(string level, string message)
    {
        var log = new LogMessage("log", level, message, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        Dispatcher.BeginInvoke(() => PostJson(log));
    }

    private void PostJson<T>(T payload)
    {
        if (!_webViewReady || WebView.CoreWebView2 is null)
            return;

        try
        {
            var json = JsonSerializer.Serialize(payload, _jsonOptions);
            WebView.CoreWebView2.PostWebMessageAsJson(json);
        }
        catch
        {
            // Ignore transient shutdown errors
        }
    }

    private void OnClosing(object? sender, System.ComponentModel.CancelEventArgs e)
    {
        _webViewReady = false;
        _statusTimer.Stop();
        _midiRescanTimer.Stop();
        _trackPollTimer.Stop();
        _hwndSource?.RemoveHook(WndProc);
        _cursorLock.Dispose();
        _phoneServer?.Dispose();
        _hudOverlay.Close();
        _touchpad.Dispose();
        _midi.Dispose();
    }
}
