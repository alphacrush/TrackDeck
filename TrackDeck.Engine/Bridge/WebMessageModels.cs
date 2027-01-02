using System.Text.Json.Serialization;

namespace TrackDeck.Engine.Bridge;

public sealed record TouchContactDto(
    [property: JsonPropertyName("contactId")] int ContactId,
    [property: JsonPropertyName("x")] double X,
    [property: JsonPropertyName("y")] double Y,
    [property: JsonPropertyName("isDown")] bool IsDown
);

public sealed record TouchFrameMessage(
    [property: JsonPropertyName("type")] string Type,
    [property: JsonPropertyName("deviceDetected")] bool DeviceDetected,
    [property: JsonPropertyName("deviceName")] string DeviceName,
    [property: JsonPropertyName("isLocked")] bool IsLocked,
    [property: JsonPropertyName("timestamp")] long Timestamp,
    [property: JsonPropertyName("contacts")] IReadOnlyList<TouchContactDto> Contacts
);

public sealed record StatusMessage(
    [property: JsonPropertyName("type")] string Type,
    [property: JsonPropertyName("touchpadDetected")] bool TouchpadDetected,
    [property: JsonPropertyName("touchpadName")] string TouchpadName,
    [property: JsonPropertyName("touchpadLive")] bool TouchpadLive,
    [property: JsonPropertyName("midiConnected")] bool MidiConnected,
    [property: JsonPropertyName("midiPortName")] string MidiPortName,
    [property: JsonPropertyName("availableMidiPorts")] IReadOnlyList<string> AvailableMidiPorts,
    [property: JsonPropertyName("midiInConnected")] bool MidiInConnected,
    [property: JsonPropertyName("midiInPortName")] string MidiInPortName,
    [property: JsonPropertyName("availableMidiInPorts")] IReadOnlyList<string> AvailableMidiInPorts,
    [property: JsonPropertyName("isLocked")] bool IsLocked,
    [property: JsonPropertyName("doubleClickToggle")] bool DoubleClickToggle,
    [property: JsonPropertyName("hudOverlay")] bool HudOverlay,
    [property: JsonPropertyName("isTopmost")] bool IsTopmost,
    [property: JsonPropertyName("opacity")] double Opacity,
    [property: JsonPropertyName("hudOpacity")] double HudOpacity,
    [property: JsonPropertyName("activeFingers")] int ActiveFingers,
    [property: JsonPropertyName("phoneServerRunning")] bool PhoneServerRunning,
    [property: JsonPropertyName("phoneConnectedCount")] int PhoneConnectedCount,
    [property: JsonPropertyName("phoneUrls")] IReadOnlyList<string> PhoneUrls,
    [property: JsonPropertyName("envMode")] string EnvMode,
    [property: JsonPropertyName("appVersion")] string AppVersion
);

public sealed record MidiInMessage(
    [property: JsonPropertyName("type")] string Type,
    [property: JsonPropertyName("messageType")] string MessageType,
    [property: JsonPropertyName("channel")] int Channel,
    [property: JsonPropertyName("data1")] int Data1,
    [property: JsonPropertyName("data2")] int Data2,
    [property: JsonPropertyName("timestamp")] long Timestamp
);

public sealed record TrackInfoPayload(
    [property: JsonPropertyName("title")] string Title,
    [property: JsonPropertyName("artist")] string Artist,
    [property: JsonPropertyName("bpm")] double? Bpm
);

public sealed record TrackInfoMessage(
    [property: JsonPropertyName("type")] string Type,
    [property: JsonPropertyName("deck1")] TrackInfoPayload? Deck1,
    [property: JsonPropertyName("deck2")] TrackInfoPayload? Deck2,
    [property: JsonPropertyName("pitchRange")] double PitchRange,
    [property: JsonPropertyName("eqMode")] string EqMode,
    [property: JsonPropertyName("timestamp")] long Timestamp
);

public sealed record MixerModeMessage(
    [property: JsonPropertyName("type")] string Type,
    [property: JsonPropertyName("mode")] string Mode,
    [property: JsonPropertyName("timestamp")] long Timestamp
);

public sealed record WaveformDataMessage(
    [property: JsonPropertyName("type")] string Type,
    [property: JsonPropertyName("deck")] int Deck,
    [property: JsonPropertyName("title")] string Title,
    [property: JsonPropertyName("durationSeconds")] double DurationSeconds,
    [property: JsonPropertyName("firstBeatSec")] double FirstBeatSec,
    [property: JsonPropertyName("bucketCount")] int BucketCount,
    [property: JsonPropertyName("lowB64")] string LowB64,
    [property: JsonPropertyName("midB64")] string MidB64,
    [property: JsonPropertyName("highB64")] string HighB64,
    [property: JsonPropertyName("timestamp")] long Timestamp
);

public sealed record StateSnapshotMessage(
    [property: JsonPropertyName("type")] string Type,
    [property: JsonPropertyName("values")] IReadOnlyDictionary<string, int> Values,
    [property: JsonPropertyName("leds")] IReadOnlyDictionary<int, bool> Leds,
    [property: JsonPropertyName("mixerMode")] string MixerMode,
    [property: JsonPropertyName("timestamp")] long Timestamp
);

public sealed record ControlSyncMessage(
    [property: JsonPropertyName("type")] string Type,
    [property: JsonPropertyName("controlId")] string ControlId,
    [property: JsonPropertyName("value")] int Value,
    [property: JsonPropertyName("timestamp")] long Timestamp
);

public sealed record PeerButtonMessage(
    [property: JsonPropertyName("type")] string Type,
    [property: JsonPropertyName("note")] int Note,
    [property: JsonPropertyName("pressed")] bool Pressed,
    [property: JsonPropertyName("timestamp")] long Timestamp
);

public sealed record PeerJogMessage(
    [property: JsonPropertyName("type")] string Type,
    [property: JsonPropertyName("deck")] int Deck,
    [property: JsonPropertyName("deltaSteps")] int DeltaSteps,
    [property: JsonPropertyName("timestamp")] long Timestamp
);

public sealed record MidiSentMessage(
    [property: JsonPropertyName("type")] string Type,
    [property: JsonPropertyName("messageType")] string MessageType,
    [property: JsonPropertyName("channel")] int Channel,
    [property: JsonPropertyName("data1")] int Data1,
    [property: JsonPropertyName("data2")] int Data2,
    [property: JsonPropertyName("ok")] bool Ok,
    [property: JsonPropertyName("detail")] string Detail,
    [property: JsonPropertyName("timestamp")] long Timestamp
);

public sealed record LogMessage(
    [property: JsonPropertyName("type")] string Type,
    [property: JsonPropertyName("level")] string Level,
    [property: JsonPropertyName("message")] string Message,
    [property: JsonPropertyName("timestamp")] long Timestamp
);

public sealed record VdjInstallResultMessage(
    [property: JsonPropertyName("type")] string Type,
    [property: JsonPropertyName("ok")] bool Ok,
    [property: JsonPropertyName("message")] string Message,
    [property: JsonPropertyName("devicesDir")] string DevicesDir,
    [property: JsonPropertyName("mappersDir")] string MappersDir,
    [property: JsonPropertyName("timestamp")] long Timestamp
);

public sealed record UpdateStatusMessage(
    [property: JsonPropertyName("type")] string Type,
    [property: JsonPropertyName("state")] string State,
    [property: JsonPropertyName("currentVersion")] string CurrentVersion,
    [property: JsonPropertyName("latestVersion")] string LatestVersion,
    [property: JsonPropertyName("assetName")] string AssetName,
    [property: JsonPropertyName("assetSize")] long AssetSize,
    [property: JsonPropertyName("downloadedBytes")] long DownloadedBytes,
    [property: JsonPropertyName("progress")] int Progress,
    [property: JsonPropertyName("message")] string Message,
    [property: JsonPropertyName("releaseNotes")] string ReleaseNotes,
    [property: JsonPropertyName("releaseUrl")] string ReleaseUrl,
    [property: JsonPropertyName("timestamp")] long Timestamp
);

public sealed class IncomingWebMessage
{
    [JsonPropertyName("action")]
    public string? Action { get; set; }

    [JsonPropertyName("locked")]
    public bool? Locked { get; set; }

    [JsonPropertyName("channel")]
    public int? Channel { get; set; }

    [JsonPropertyName("note")]
    public int? Note { get; set; }

    [JsonPropertyName("velocity")]
    public int? Velocity { get; set; }

    [JsonPropertyName("controller")]
    public int? Controller { get; set; }

    [JsonPropertyName("value")]
    public int? Value { get; set; }

    [JsonPropertyName("topmost")]
    public bool? Topmost { get; set; }

    [JsonPropertyName("opacity")]
    public double? Opacity { get; set; }

    [JsonPropertyName("enabled")]
    public bool? Enabled { get; set; }

    [JsonPropertyName("page")]
    public string? Page { get; set; }
}
