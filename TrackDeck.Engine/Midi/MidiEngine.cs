using NAudio.Midi;
using TrackDeck.Engine.Bridge;

namespace TrackDeck.Engine.Midi;

/// <summary>
/// Two-way NAudio MIDI engine:
/// - MidiOut auto-connects to the virtual port containing "TrackDeck" (preferring exact/non-feedback port).
/// - MidiIn listens on "TrackDeck_Feedback" (if present to avoid loopMIDI feedback protection) or "TrackDeck".
/// - Echo-loop guard: incoming MidiIn messages are strictly read-only and NEVER re-sent to MidiOut.
/// </summary>
public sealed class MidiEngine : IDisposable
{
    private const string TargetPortKeyword = "TrackDeck";
    private const string FeedbackPortKeyword = "TrackDeck_Feedback";

    private readonly object _sync = new();
    private readonly List<SentRecord> _recentSent = new(64);
    private MidiOut? _midiOut;
    private MidiIn? _midiIn;
    private bool _disposed;

    private const long EchoWindowMs = 260;
    private readonly record struct SentRecord(string Type, int Channel, int Data1, int Data2, long TimestampMs);

    public bool IsConnected { get; private set; }
    public string ConnectedPortName { get; private set; } = string.Empty;
    public IReadOnlyList<string> AvailablePorts { get; private set; } = Array.Empty<string>();

    public bool IsInputConnected { get; private set; }
    public string ConnectedInputPortName { get; private set; } = string.Empty;
    public IReadOnlyList<string> AvailableInputPorts { get; private set; } = Array.Empty<string>();

    public event Action? ConnectionStateChanged;
    public event Action<MidiSentMessage>? MessageSent;
    public event Action<MidiInMessage>? MessageReceived;
    public event Action<string>? LogMessage;

    public void ScanAndConnect(bool verbose = false)
    {
        lock (_sync)
        {
            if (_disposed)
                return;

            var stateChanged = false;
            stateChanged |= ScanOutputLocked(verbose);
            stateChanged |= ScanInputLocked(verbose);

            if (stateChanged)
                ConnectionStateChanged?.Invoke();
        }
    }

    private bool ScanOutputLocked(bool verbose)
    {
        var ports = new List<string>();
        var targetIndex = -1;
        var targetName = string.Empty;
        var fallbackIndex = -1;
        var fallbackName = string.Empty;

        var deviceCount = MidiOut.NumberOfDevices;
        for (var i = 0; i < deviceCount; i++)
        {
            string name;
            try
            {
                name = MidiOut.DeviceInfo(i).ProductName ?? string.Empty;
            }
            catch
            {
                continue;
            }

            ports.Add(name);

            if (!name.Contains(TargetPortKeyword, StringComparison.OrdinalIgnoreCase))
                continue;

            // Prefer the primary port over the feedback port when both exist
            if (name.Contains(FeedbackPortKeyword, StringComparison.OrdinalIgnoreCase))
            {
                if (fallbackIndex < 0)
                {
                    fallbackIndex = i;
                    fallbackName = name;
                }
            }
            else if (targetIndex < 0)
            {
                targetIndex = i;
                targetName = name;
            }
        }

        if (targetIndex < 0)
        {
            targetIndex = fallbackIndex;
            targetName = fallbackName;
        }

        var portsChanged = !ports.SequenceEqual(AvailablePorts);
        AvailablePorts = ports;

        if (IsConnected && targetIndex >= 0 && string.Equals(ConnectedPortName, targetName, StringComparison.OrdinalIgnoreCase))
            return portsChanged;

        if (targetIndex < 0)
        {
            var wasConnected = IsConnected;
            CloseOutputLocked();
            if (verbose || wasConnected)
                LogMessage?.Invoke($"No MIDI Out port containing \"{TargetPortKeyword}\" found. Create one in loopMIDI.");
            return wasConnected || portsChanged || verbose;
        }

        CloseOutputLocked();
        try
        {
            _midiOut = new MidiOut(targetIndex);
            IsConnected = true;
            ConnectedPortName = targetName;
            LogMessage?.Invoke($"MIDI Out connected: {targetName}");
            return true;
        }
        catch (Exception ex)
        {
            CloseOutputLocked();
            LogMessage?.Invoke($"Failed to open MIDI Out \"{targetName}\": {ex.Message}");
            return true;
        }
    }

    private bool ScanInputLocked(bool verbose)
    {
        var ports = new List<string>();
        var preferredIndex = -1;
        var preferredName = string.Empty;
        var fallbackIndex = -1;
        var fallbackName = string.Empty;

        var deviceCount = MidiIn.NumberOfDevices;
        for (var i = 0; i < deviceCount; i++)
        {
            string name;
            try
            {
                name = MidiIn.DeviceInfo(i).ProductName ?? string.Empty;
            }
            catch
            {
                continue;
            }

            ports.Add(name);

            if (name.Contains(FeedbackPortKeyword, StringComparison.OrdinalIgnoreCase))
            {
                if (preferredIndex < 0)
                {
                    preferredIndex = i;
                    preferredName = name;
                }
            }
            else if (name.Contains(TargetPortKeyword, StringComparison.OrdinalIgnoreCase))
            {
                // Single-port loopMIDI fallback: we allow MidiIn on the same port as MidiOut
                // because RecordSent() + IsSelfEcho() filters out our own outgoing bytes cleanly,
                // while VirtualDJ's separate feedback CCs (60-63, 80-92) and LED state changes pass through!
                if (fallbackIndex < 0)
                {
                    fallbackIndex = i;
                    fallbackName = name;
                }
            }
        }

        var targetIndex = preferredIndex >= 0 ? preferredIndex : fallbackIndex;
        var targetName = preferredIndex >= 0 ? preferredName : fallbackName;

        var portsChanged = !ports.SequenceEqual(AvailableInputPorts);
        AvailableInputPorts = ports;

        if (IsInputConnected && targetIndex >= 0 && string.Equals(ConnectedInputPortName, targetName, StringComparison.OrdinalIgnoreCase))
            return portsChanged;

        if (targetIndex < 0)
        {
            var wasConnected = IsInputConnected;
            CloseInputLocked();
            if (verbose && !wasConnected)
                LogMessage?.Invoke($"No MIDI In feedback port (\"{FeedbackPortKeyword}\" or \"{TargetPortKeyword}\") found.");
            return wasConnected || portsChanged;
        }

        CloseInputLocked();
        try
        {
            _midiIn = new MidiIn(targetIndex);
            _midiIn.MessageReceived += OnMidiInMessageReceived;
            _midiIn.ErrorReceived += OnMidiInErrorReceived;
            _midiIn.Start();

            IsInputConnected = true;
            ConnectedInputPortName = targetName;
            LogMessage?.Invoke($"MIDI In feedback connected: {targetName}");
            return true;
        }
        catch (Exception ex)
        {
            CloseInputLocked();
            LogMessage?.Invoke($"Failed to open MIDI In \"{targetName}\": {ex.Message}");
            return true;
        }
    }

    private void OnMidiInMessageReceived(object? sender, MidiInMessageEventArgs e)
    {
        // Echo-loop guard: strictly forward to UI only; NEVER call MidiOut from here.
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var midiEvent = e.MidiEvent;

        if (midiEvent is NoteOnEvent noteOn)
        {
            var type = noteOn.Velocity > 0 ? "noteOn" : "noteOff";
            if (IsSelfEcho(type, noteOn.Channel, noteOn.NoteNumber, noteOn.Velocity))
                return;

            MessageReceived?.Invoke(new MidiInMessage(
                "midiIn",
                type,
                noteOn.Channel,
                noteOn.NoteNumber,
                noteOn.Velocity,
                now));
        }
        else if (midiEvent is NoteEvent noteEvent && midiEvent.CommandCode == MidiCommandCode.NoteOff)
        {
            if (IsSelfEcho("noteOff", noteEvent.Channel, noteEvent.NoteNumber, noteEvent.Velocity))
                return;

            MessageReceived?.Invoke(new MidiInMessage(
                "midiIn",
                "noteOff",
                noteEvent.Channel,
                noteEvent.NoteNumber,
                noteEvent.Velocity,
                now));
        }
        else if (midiEvent is ControlChangeEvent cc)
        {
            if (IsSelfEcho("cc", cc.Channel, (int)cc.Controller, cc.ControllerValue))
                return;

            MessageReceived?.Invoke(new MidiInMessage(
                "midiIn",
                "cc",
                cc.Channel,
                (int)cc.Controller,
                cc.ControllerValue,
                now));
        }
    }

    private void RecordSent(string label, int channel, int data1, int data2)
    {
        var normType = label switch
        {
            "NOTE ON" => "noteOn",
            "NOTE OFF" => "noteOff",
            _ => "cc"
        };
        var now = Environment.TickCount64;

        lock (_recentSent)
        {
            _recentSent.RemoveAll(r => now - r.TimestampMs > EchoWindowMs);
            _recentSent.Add(new SentRecord(normType, channel, data1, data2, now));
        }
    }

    private bool IsSelfEcho(string type, int channel, int data1, int data2)
    {
        // Only filter when MidiIn and MidiOut share the exact same single loopMIDI port
        if (!string.Equals(ConnectedInputPortName, ConnectedPortName, StringComparison.OrdinalIgnoreCase))
            return false;

        var now = Environment.TickCount64;
        lock (_recentSent)
        {
            for (var i = _recentSent.Count - 1; i >= 0; i--)
            {
                var r = _recentSent[i];
                if (now - r.TimestampMs > EchoWindowMs)
                {
                    _recentSent.RemoveAt(i);
                    continue;
                }

                if (r.Type == type && r.Channel == channel && r.Data1 == data1 && r.Data2 == data2)
                {
                    // Consume once: loopMIDI echoes our exact outgoing byte 1x.
                    // Removing it ensures VirtualDJ's legitimate LED reply (e.g., noteOff 38 0)
                    // arriving right after is NEVER dropped as a self-echo.
                    _recentSent.RemoveAt(i);
                    return true;
                }
            }
        }
        return false;
    }

    private void OnMidiInErrorReceived(object? sender, MidiInMessageEventArgs e)
    {
        LogMessage?.Invoke($"MIDI In error: raw=0x{e.RawMessage:X8}");
    }

    public bool SendNoteOn(int channel, int note, int velocity)
    {
        channel = Math.Clamp(channel, 1, 16);
        note = Math.Clamp(note, 0, 127);
        velocity = Math.Clamp(velocity, 0, 127);

        return SendRaw(
            "NOTE ON",
            channel,
            note,
            velocity,
            () => MidiMessage.StartNote(note, velocity, channel).RawData);
    }

    public bool SendNoteOff(int channel, int note, int velocity = 0)
    {
        channel = Math.Clamp(channel, 1, 16);
        note = Math.Clamp(note, 0, 127);
        velocity = Math.Clamp(velocity, 0, 127);

        return SendRaw(
            "NOTE OFF",
            channel,
            note,
            velocity,
            () => MidiMessage.StopNote(note, velocity, channel).RawData);
    }

    public bool SendControlChange(int channel, int controller, int value)
    {
        channel = Math.Clamp(channel, 1, 16);
        controller = Math.Clamp(controller, 0, 127);
        value = Math.Clamp(value, 0, 127);

        return SendRaw(
            "CC",
            channel,
            controller,
            value,
            () => MidiMessage.ChangeControl(controller, value, channel).RawData);
    }

    public async void SendTestMidi()
    {
        var ok = SendNoteOn(channel: 1, note: 60, velocity: 100);
        if (!ok)
            return;

        await Task.Delay(180).ConfigureAwait(false);

        lock (_sync)
        {
            if (_disposed || !IsConnected)
                return;
        }

        SendNoteOff(channel: 1, note: 60, velocity: 0);
    }

    private bool SendRaw(string label, int channel, int data1, int data2, Func<int> buildRawMessage)
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        lock (_sync)
        {
            if (_midiOut is null || !IsConnected)
            {
                MessageSent?.Invoke(new MidiSentMessage(
                    "midiSent",
                    label,
                    channel,
                    data1,
                    data2,
                    false,
                    $"MIDI port \"{TargetPortKeyword}\" not connected",
                    now));
                return false;
            }

            try
            {
                RecordSent(label, channel, data1, data2);
                _midiOut.Send(buildRawMessage());
                MessageSent?.Invoke(new MidiSentMessage(
                    "midiSent",
                    label,
                    channel,
                    data1,
                    data2,
                    true,
                    ConnectedPortName,
                    now));
                return true;
            }
            catch (Exception ex)
            {
                CloseOutputLocked();
                ConnectionStateChanged?.Invoke();
                MessageSent?.Invoke(new MidiSentMessage(
                    "midiSent",
                    label,
                    channel,
                    data1,
                    data2,
                    false,
                    ex.Message,
                    now));
                return false;
            }
        }
    }

    private void CloseOutputLocked()
    {
        if (_midiOut is not null)
        {
            try
            {
                _midiOut.Close();
                _midiOut.Dispose();
            }
            catch
            {
                // Ignore close failures on removed virtual ports
            }
            _midiOut = null;
        }

        IsConnected = false;
        ConnectedPortName = string.Empty;
    }

    private void CloseInputLocked()
    {
        if (_midiIn is not null)
        {
            try
            {
                _midiIn.MessageReceived -= OnMidiInMessageReceived;
                _midiIn.ErrorReceived -= OnMidiInErrorReceived;
                _midiIn.Stop();
                _midiIn.Dispose();
            }
            catch
            {
                // Ignore close failures on removed virtual ports
            }
            _midiIn = null;
        }

        IsInputConnected = false;
        ConnectedInputPortName = string.Empty;
    }

    public void Dispose()
    {
        lock (_sync)
        {
            if (_disposed)
                return;

            _disposed = true;
            CloseInputLocked();
            CloseOutputLocked();
        }
    }
}
