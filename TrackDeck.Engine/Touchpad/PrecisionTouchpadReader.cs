using System.Runtime.InteropServices;
using TrackDeck.Engine.Bridge;

namespace TrackDeck.Engine.Touchpad;

/// <summary>
/// Registers for Windows Raw Input targeting HID Precision Touchpads (Usage Page 0x0D, Usage 0x05)
/// and parses multi-touch finger contacts using hid.dll HidP_* functions.
/// Handles both parallel and hybrid (multi-report per frame) HID contact delivery.
/// </summary>
public sealed class PrecisionTouchpadReader : IDisposable
{
    private readonly Dictionary<IntPtr, DeviceProfile> _deviceProfiles = new();
    private readonly Dictionary<int, TouchContactDto> _pendingContacts = new();
    private readonly ushort[] _usageScratch = new ushort[16];
    private byte[] _rawInputBuffer = new byte[4096];
    private byte[] _reportScratch = new byte[256];

    private IntPtr _registeredHwnd;
    private int _expectedContactsRemaining;
    private long _lastHybridTimestamp;
    private bool _disposed;

    public bool IsDeviceDetected { get; private set; }
    public string DeviceName { get; private set; } = "None";
    public long LastReportTimestampMs { get; private set; }

    public event Action<IReadOnlyList<TouchContactDto>>? ContactsUpdated;
    public event Action<string>? LogMessage;

    public bool Register(IntPtr hwnd)
    {
        _registeredHwnd = hwnd;

        // First enumerate connected Precision Touchpads for immediate UI status
        ScanConnectedDevices();

        var devices = new[]
        {
            new NativeMethods.RAWINPUTDEVICE
            {
                usUsagePage = NativeMethods.HID_USAGE_PAGE_DIGITIZER,
                usUsage = NativeMethods.HID_USAGE_DIGITIZER_TOUCH_PAD,
                // RIDEV_INPUTSINK keeps streaming WM_INPUT even when TrackDeck is unfocused (e.g., DJing in VirtualDJ)
                dwFlags = NativeMethods.RIDEV_INPUTSINK,
                hwndTarget = hwnd
            }
        };

        var ok = NativeMethods.RegisterRawInputDevices(
            devices,
            (uint)devices.Length,
            (uint)Marshal.SizeOf<NativeMethods.RAWINPUTDEVICE>());

        if (!ok)
        {
            var err = Marshal.GetLastWin32Error();
            LogMessage?.Invoke($"Failed to register Precision Touchpad Raw Input (Win32 error {err}).");
            return false;
        }

        LogMessage?.Invoke(IsDeviceDetected
            ? $"Raw Input registered. Detected touchpad: {DeviceName}"
            : "Raw Input registered. Waiting for Precision Touchpad device...");
        return true;
    }

    public void ScanConnectedDevices()
    {
        uint deviceCount = 0;
        var entrySize = (uint)Marshal.SizeOf<NativeMethods.RAWINPUTDEVICELIST>();

        if (NativeMethods.GetRawInputDeviceList(null, ref deviceCount, entrySize) != 0 || deviceCount == 0)
            return;

        var list = new NativeMethods.RAWINPUTDEVICELIST[deviceCount];
        var fetched = NativeMethods.GetRawInputDeviceList(list, ref deviceCount, entrySize);
        if (fetched == uint.MaxValue)
            return;

        var infoSize = 32u;
        var infoPtr = Marshal.AllocHGlobal((int)infoSize);
        try
        {
            for (var i = 0; i < fetched; i++)
            {
                if (list[i].dwType != NativeMethods.RIM_TYPEHID)
                    continue;

                Marshal.WriteInt32(infoPtr, 0, (int)infoSize); // cbSize
                var copied = NativeMethods.GetRawInputDeviceInfo(list[i].hDevice, NativeMethods.RIDI_DEVICEINFO, infoPtr, ref infoSize);
                if (copied == uint.MaxValue)
                {
                    infoSize = 32u;
                    continue;
                }

                // On x64, RID_DEVICE_INFO_HID begins at offset 8: VendorId(8), ProductId(12), Version(16), UsagePage(20), Usage(22)
                var usagePage = (ushort)Marshal.ReadInt16(infoPtr, 20);
                var usage = (ushort)Marshal.ReadInt16(infoPtr, 22);

                if (usagePage == NativeMethods.HID_USAGE_PAGE_DIGITIZER &&
                    usage == NativeMethods.HID_USAGE_DIGITIZER_TOUCH_PAD)
                {
                    var profile = GetOrCreateProfile(list[i].hDevice);
                    if (profile is not null)
                    {
                        IsDeviceDetected = true;
                        DeviceName = profile.DisplayName;
                        return;
                    }
                }
            }
        }
        finally
        {
            Marshal.FreeHGlobal(infoPtr);
        }
    }

    public void ProcessWmInput(IntPtr hRawInput)
    {
        if (_disposed)
            return;

        var headerSize = (uint)Marshal.SizeOf<NativeMethods.RAWINPUTHEADER>();
        uint dataSize = 0;

        if (NativeMethods.GetRawInputData(hRawInput, NativeMethods.RID_INPUT, IntPtr.Zero, ref dataSize, headerSize) != 0 ||
            dataSize < headerSize + 8)
        {
            return;
        }

        if (_rawInputBuffer.Length < dataSize)
            _rawInputBuffer = new byte[dataSize];

        var handle = GCHandle.Alloc(_rawInputBuffer, GCHandleType.Pinned);
        try
        {
            var ptr = handle.AddrOfPinnedObject();
            var read = NativeMethods.GetRawInputData(hRawInput, NativeMethods.RID_INPUT, ptr, ref dataSize, headerSize);
            if (read != dataSize)
                return;

            var dwType = BitConverter.ToUInt32(_rawInputBuffer, 0);
            if (dwType != NativeMethods.RIM_TYPEHID)
                return;

            // RAWINPUTHEADER on x64 is 24 bytes: dwType(0), dwSize(4), hDevice(8), wParam(16)
            var hDevice = IntPtr.Size == 8
                ? (IntPtr)BitConverter.ToInt64(_rawInputBuffer, 8)
                : (IntPtr)BitConverter.ToInt32(_rawInputBuffer, 8);

            var profile = GetOrCreateProfile(hDevice);
            if (profile is null || !profile.IsPrecisionTouchpad)
                return;

            IsDeviceDetected = true;
            DeviceName = profile.DisplayName;

            var hidOffset = (int)headerSize;
            var dwSizeHid = BitConverter.ToUInt32(_rawInputBuffer, hidOffset);
            var dwCount = BitConverter.ToUInt32(_rawInputBuffer, hidOffset + 4);
            var rawDataOffset = hidOffset + 8;

            if (dwSizeHid == 0 || dwCount == 0 || rawDataOffset + (dwSizeHid * dwCount) > dataSize)
                return;

            if (_reportScratch.Length < dwSizeHid)
                _reportScratch = new byte[dwSizeHid];

            for (var r = 0; r < dwCount; r++)
            {
                Buffer.BlockCopy(_rawInputBuffer, rawDataOffset + (int)(r * dwSizeHid), _reportScratch, 0, (int)dwSizeHid);
                ParseHidReport(profile, _reportScratch, dwSizeHid);
            }
        }
        finally
        {
            handle.Free();
        }
    }

    private void ParseHidReport(DeviceProfile profile, byte[] report, uint reportLength)
    {
        var now = Environment.TickCount64;
        LastReportTimestampMs = now;

        // If a previous hybrid frame went stale (> 60ms), reset accumulator
        if (_expectedContactsRemaining > 0 && now - _lastHybridTimestamp > 60)
        {
            _pendingContacts.Clear();
            _expectedContactsRemaining = 0;
        }

        // Report ID is always byte 0 in Windows HID reports with numbered reports
        var reportId = reportLength > 0 ? report[0] : (byte)0;

        // Read top-level ContactCount (0x0D / 0x54). In hybrid multi-report frames,
        // only the first sub-report contains a non-zero ContactCount.
        uint contactCount = 0;
        var hasContactCount = NativeMethods.HidP_GetUsageValue(
            NativeMethods.HIDP_REPORT_TYPE.HidP_Input,
            NativeMethods.HID_USAGE_PAGE_DIGITIZER,
            profile.ContactCountLinkCollection,
            NativeMethods.HID_USAGE_DIGITIZER_CONTACT_COUNT,
            out contactCount,
            profile.PreparsedData,
            report,
            reportLength) == NativeMethods.HIDP_STATUS_SUCCESS;

        if (hasContactCount && contactCount > 0)
        {
            _pendingContacts.Clear();
            _expectedContactsRemaining = (int)contactCount;
            _lastHybridTimestamp = now;
        }
        else if (hasContactCount && contactCount == 0 && _expectedContactsRemaining == 0)
        {
            // Explicit zero-contact frame (all fingers lifted)
            _pendingContacts.Clear();
            ContactsUpdated?.Invoke(Array.Empty<TouchContactDto>());
            return;
        }

        var collections = profile.GetFingerCollections(reportId);
        var parsedInThisReport = 0;

        foreach (var fc in collections)
        {
            // Read TipSwitch (IsDown) via HidP_GetUsages
            var isDown = false;
            var usageLen = (uint)_usageScratch.Length;
            var usagesStatus = NativeMethods.HidP_GetUsages(
                NativeMethods.HIDP_REPORT_TYPE.HidP_Input,
                NativeMethods.HID_USAGE_PAGE_DIGITIZER,
                fc.LinkCollection,
                _usageScratch,
                ref usageLen,
                profile.PreparsedData,
                report,
                reportLength);

            if (usagesStatus == NativeMethods.HIDP_STATUS_SUCCESS)
            {
                for (var u = 0; u < usageLen; u++)
                {
                    if (_usageScratch[u] == NativeMethods.HID_USAGE_DIGITIZER_TIP_SWITCH)
                    {
                        isDown = true;
                        break;
                    }
                }
            }

            // Read ContactId (0x0D / 0x51)
            var idStatus = NativeMethods.HidP_GetUsageValue(
                NativeMethods.HIDP_REPORT_TYPE.HidP_Input,
                NativeMethods.HID_USAGE_PAGE_DIGITIZER,
                fc.LinkCollection,
                NativeMethods.HID_USAGE_DIGITIZER_CONTACT_ID,
                out var rawContactId,
                profile.PreparsedData,
                report,
                reportLength);

            if (idStatus != NativeMethods.HIDP_STATUS_SUCCESS)
                continue;

            // Read X (0x01 / 0x30) & Y (0x01 / 0x31)
            var xStatus = NativeMethods.HidP_GetUsageValue(
                NativeMethods.HIDP_REPORT_TYPE.HidP_Input,
                NativeMethods.HID_USAGE_PAGE_GENERIC,
                fc.LinkCollection,
                NativeMethods.HID_USAGE_GENERIC_X,
                out var rawX,
                profile.PreparsedData,
                report,
                reportLength);

            var yStatus = NativeMethods.HidP_GetUsageValue(
                NativeMethods.HIDP_REPORT_TYPE.HidP_Input,
                NativeMethods.HID_USAGE_PAGE_GENERIC,
                fc.LinkCollection,
                NativeMethods.HID_USAGE_GENERIC_Y,
                out var rawY,
                profile.PreparsedData,
                report,
                reportLength);

            if (xStatus != NativeMethods.HIDP_STATUS_SUCCESS || yStatus != NativeMethods.HIDP_STATUS_SUCCESS)
                continue;

            var normX = Normalize(rawX, fc.XCap);
            var normY = Normalize(rawY, fc.YCap);
            var contactId = (int)rawContactId;

            parsedInThisReport++;

            // In hybrid mode, empty trailing slots may repeat contactId=0 with isDown=false and (0,0)
            if (_expectedContactsRemaining > 0 && parsedInThisReport > _expectedContactsRemaining && !isDown)
                continue;

            _pendingContacts[contactId] = new TouchContactDto(contactId, normX, normY, isDown);
        }

        if (_expectedContactsRemaining > 0)
        {
            _expectedContactsRemaining -= parsedInThisReport;
            _lastHybridTimestamp = now;

            if (_expectedContactsRemaining <= 0)
            {
                _expectedContactsRemaining = 0;
                EmitCurrentFrame();
            }
        }
        else if (parsedInThisReport > 0 || !hasContactCount)
        {
            EmitCurrentFrame();
        }
    }

    private void EmitCurrentFrame()
    {
        if (_pendingContacts.Count == 0)
        {
            ContactsUpdated?.Invoke(Array.Empty<TouchContactDto>());
            return;
        }

        var snapshot = new List<TouchContactDto>(_pendingContacts.Count);
        foreach (var contact in _pendingContacts.Values)
        {
            if (contact.IsDown)
                snapshot.Add(contact);
        }

        snapshot.Sort(static (a, b) => a.ContactId.CompareTo(b.ContactId));
        _pendingContacts.Clear();

        ContactsUpdated?.Invoke(snapshot);
    }

    private static double Normalize(uint rawValue, NativeMethods.HIDP_VALUE_CAPS cap)
    {
        var min = cap.LogicalMin;
        var max = cap.LogicalMax;

        if (max <= min)
        {
            min = cap.PhysicalMin;
            max = cap.PhysicalMax;
        }

        if (max <= min)
            return 0.0;

        double signedValue = rawValue;
        if (min < 0 && cap.BitSize is > 0 and < 32)
        {
            var signBit = 1u << (cap.BitSize - 1);
            if ((rawValue & signBit) != 0)
            {
                var mask = ~0u << cap.BitSize;
                signedValue = unchecked((int)(rawValue | mask));
            }
        }

        var norm = (signedValue - min) / (max - min);
        return Math.Clamp(norm, 0.0, 1.0);
    }

    private DeviceProfile? GetOrCreateProfile(IntPtr hDevice)
    {
        if (_deviceProfiles.TryGetValue(hDevice, out var cached))
            return cached;

        // Raw Input exposes preparsed data via GetRawInputDeviceInfo(RIDI_PREPARSEDDATA),
        // which supplies the exact buffer consumed by hid.dll's HidP_GetCaps / HidP_GetValueCaps /
        // HidP_GetUsageValue / HidP_GetUsages.
        uint preparsedSize = 0;
        var res = NativeMethods.GetRawInputDeviceInfo(hDevice, NativeMethods.RIDI_PREPARSEDDATA, IntPtr.Zero, ref preparsedSize);
        if (res != 0 || preparsedSize == 0)
            return null;

        var preparsedPtr = Marshal.AllocHGlobal((int)preparsedSize);
        var success = false;
        try
        {
            var copied = NativeMethods.GetRawInputDeviceInfo(hDevice, NativeMethods.RIDI_PREPARSEDDATA, preparsedPtr, ref preparsedSize);
            if (copied == uint.MaxValue)
                return null;

            if (NativeMethods.HidP_GetCaps(preparsedPtr, out var caps) != NativeMethods.HIDP_STATUS_SUCCESS)
                return null;

            var isTouchpad =
                caps.UsagePage == NativeMethods.HID_USAGE_PAGE_DIGITIZER &&
                caps.Usage == NativeMethods.HID_USAGE_DIGITIZER_TOUCH_PAD;

            var valueCapsCount = caps.NumberInputValueCaps;
            var valueCaps = valueCapsCount > 0
                ? new NativeMethods.HIDP_VALUE_CAPS[valueCapsCount]
                : Array.Empty<NativeMethods.HIDP_VALUE_CAPS>();

            if (valueCapsCount > 0)
            {
                var status = NativeMethods.HidP_GetValueCaps(
                    NativeMethods.HIDP_REPORT_TYPE.HidP_Input,
                    valueCaps,
                    ref valueCapsCount,
                    preparsedPtr);

                if (status != NativeMethods.HIDP_STATUS_SUCCESS)
                    valueCaps = Array.Empty<NativeMethods.HIDP_VALUE_CAPS>();
            }

            var name = ReadDeviceDisplayName(hDevice);
            var profile = new DeviceProfile(preparsedPtr, isTouchpad, name, valueCaps, valueCapsCount);
            _deviceProfiles[hDevice] = profile;
            success = true;
            return profile;
        }
        finally
        {
            if (!success)
                Marshal.FreeHGlobal(preparsedPtr);
        }
    }

    private static string ReadDeviceDisplayName(IntPtr hDevice)
    {
        uint size = 0;
        if (NativeMethods.GetRawInputDeviceInfo(hDevice, NativeMethods.RIDI_DEVICENAME, IntPtr.Zero, ref size) != 0 || size == 0)
            return "Precision Touchpad";

        var byteSize = (int)(size * 2);
        var ptr = Marshal.AllocHGlobal(byteSize);
        try
        {
            var copied = NativeMethods.GetRawInputDeviceInfo(hDevice, NativeMethods.RIDI_DEVICENAME, ptr, ref size);
            if (copied == uint.MaxValue)
                return "Precision Touchpad";

            var rawPath = Marshal.PtrToStringUni(ptr) ?? string.Empty;
            // Format device path nicely (e.g., extract VID/PID snippet)
            var vidIdx = rawPath.IndexOf("VID_", StringComparison.OrdinalIgnoreCase);
            if (vidIdx >= 0)
            {
                var pidEnd = rawPath.IndexOf('#', vidIdx);
                var snippet = pidEnd > vidIdx ? rawPath[vidIdx..pidEnd] : rawPath[vidIdx..];
                return $"Precision Touchpad ({snippet})";
            }

            return "Precision Touchpad";
        }
        finally
        {
            Marshal.FreeHGlobal(ptr);
        }
    }

    public void Dispose()
    {
        if (_disposed)
            return;

        _disposed = true;

        if (_registeredHwnd != IntPtr.Zero)
        {
            var remove = new[]
            {
                new NativeMethods.RAWINPUTDEVICE
                {
                    usUsagePage = NativeMethods.HID_USAGE_PAGE_DIGITIZER,
                    usUsage = NativeMethods.HID_USAGE_DIGITIZER_TOUCH_PAD,
                    dwFlags = NativeMethods.RIDEV_REMOVE,
                    hwndTarget = IntPtr.Zero
                }
            };
            NativeMethods.RegisterRawInputDevices(remove, 1, (uint)Marshal.SizeOf<NativeMethods.RAWINPUTDEVICE>());
            _registeredHwnd = IntPtr.Zero;
        }

        foreach (var profile in _deviceProfiles.Values)
            profile.Dispose();

        _deviceProfiles.Clear();
    }

    private sealed record FingerCollectionInfo(
        ushort LinkCollection,
        NativeMethods.HIDP_VALUE_CAPS XCap,
        NativeMethods.HIDP_VALUE_CAPS YCap
    );

    private sealed class DeviceProfile : IDisposable
    {
        private readonly Dictionary<byte, List<FingerCollectionInfo>> _fingersByReportId = new();
        private readonly List<FingerCollectionInfo> _allFingers = new();

        public IntPtr PreparsedData { get; }
        public bool IsPrecisionTouchpad { get; }
        public string DisplayName { get; }
        public ushort ContactCountLinkCollection { get; }

        public DeviceProfile(
            IntPtr preparsedData,
            bool isPrecisionTouchpad,
            string displayName,
            NativeMethods.HIDP_VALUE_CAPS[] valueCaps,
            int count)
        {
            PreparsedData = preparsedData;
            IsPrecisionTouchpad = isPrecisionTouchpad;
            DisplayName = displayName;

            var xByCollection = new Dictionary<(byte ReportId, ushort Link), NativeMethods.HIDP_VALUE_CAPS>();
            var yByCollection = new Dictionary<(byte ReportId, ushort Link), NativeMethods.HIDP_VALUE_CAPS>();
            var fingerLinks = new HashSet<(byte ReportId, ushort Link)>();

            ushort contactCountLink = 0;

            for (var i = 0; i < count && i < valueCaps.Length; i++)
            {
                var cap = valueCaps[i];

                if (MatchesUsage(cap, NativeMethods.HID_USAGE_PAGE_DIGITIZER, NativeMethods.HID_USAGE_DIGITIZER_CONTACT_COUNT))
                {
                    contactCountLink = cap.LinkCollection;
                }

                if (cap.LinkCollection == 0)
                    continue;

                var key = (cap.ReportID, cap.LinkCollection);

                if (MatchesUsage(cap, NativeMethods.HID_USAGE_PAGE_GENERIC, NativeMethods.HID_USAGE_GENERIC_X))
                {
                    xByCollection[key] = cap;
                    fingerLinks.Add(key);
                }
                else if (MatchesUsage(cap, NativeMethods.HID_USAGE_PAGE_GENERIC, NativeMethods.HID_USAGE_GENERIC_Y))
                {
                    yByCollection[key] = cap;
                    fingerLinks.Add(key);
                }
                else if (cap.LinkUsagePage == NativeMethods.HID_USAGE_PAGE_DIGITIZER &&
                         cap.LinkUsage == NativeMethods.HID_USAGE_DIGITIZER_FINGER)
                {
                    fingerLinks.Add(key);
                }
            }

            ContactCountLinkCollection = contactCountLink;

            foreach (var key in fingerLinks.OrderBy(k => k.ReportId).ThenBy(k => k.Link))
            {
                if (!xByCollection.TryGetValue(key, out var xCap) || !yByCollection.TryGetValue(key, out var yCap))
                    continue;

                var info = new FingerCollectionInfo(key.Link, xCap, yCap);
                _allFingers.Add(info);

                if (!_fingersByReportId.TryGetValue(key.ReportId, out var list))
                {
                    list = new List<FingerCollectionInfo>();
                    _fingersByReportId[key.ReportId] = list;
                }

                list.Add(info);
            }
        }

        public IReadOnlyList<FingerCollectionInfo> GetFingerCollections(byte reportId)
        {
            if (_fingersByReportId.TryGetValue(reportId, out var list))
                return list;

            return _allFingers;
        }

        private static bool MatchesUsage(NativeMethods.HIDP_VALUE_CAPS cap, ushort usagePage, ushort usage)
        {
            if (cap.UsagePage != usagePage)
                return false;

            return cap.IsRange != 0
                ? usage >= cap.UsageMin && usage <= cap.UsageMax
                : cap.UsageMin == usage; // NotRange.Usage shares offset 56 with Range.UsageMin
        }

        public void Dispose()
        {
            if (PreparsedData != IntPtr.Zero)
                Marshal.FreeHGlobal(PreparsedData);
        }
    }
}
