using System.Globalization;
using System.IO;
using System.Xml.Linq;
using TrackDeck.Engine.Bridge;

namespace TrackDeck.Engine.Remote;

/// <summary>
/// Reads exact per-deck live song Title, Artist, base BPM, and pitchRange directly from
/// VirtualDJ's Documents\VirtualDJ\settings.xml (<VDJScriptGlobalVariables>), populated
/// instantaneously by TrackDeck_Mapper.xml's ONINIT loop whenever a deck track changes.
/// </summary>
public sealed class VirtualDjTrackReader
{
    private readonly string _settingsPath;
    private readonly string _databasePath;
    private DateTime _lastSettingsWriteUtc;
    private DateTime _lastDbWriteUtc;
    private Dictionary<string, string> _dbTitleAuthorToPath = new(StringComparer.OrdinalIgnoreCase);
    private Dictionary<string, string> _dbTitleToPath = new(StringComparer.OrdinalIgnoreCase);
    private string _lastSig = string.Empty;

    public TrackInfoPayload? CurrentDeck1 { get; private set; }
    public TrackInfoPayload? CurrentDeck2 { get; private set; }
    public string? CurrentDeck1Path { get; private set; }
    public string? CurrentDeck2Path { get; private set; }
    public double PitchRange { get; private set; } = 50.0;
    public string EqMode { get; private set; } = "eq";

    public event Action<TrackInfoMessage>? TrackInfoUpdated;

    public VirtualDjTrackReader()
    {
        var docs = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
        _settingsPath = Path.Combine(docs, "VirtualDJ", "settings.xml");
        _databasePath = Path.Combine(docs, "VirtualDJ", "database.xml");
    }

    public bool HasActiveTrackData => CurrentDeck1 is not null || CurrentDeck2 is not null;

    public void ForceResetCache()
    {
        _lastSettingsWriteUtc = DateTime.MinValue;
        _lastSig = string.Empty;
        CurrentDeck1 = null;
        CurrentDeck2 = null;
        CurrentDeck1Path = null;
        CurrentDeck2Path = null;
    }

    public void Poll()
    {
        if (!File.Exists(_settingsPath))
            return;

        DateTime writeUtc;
        try { writeUtc = File.GetLastWriteTimeUtc(_settingsPath); }
        catch { return; }

        if (writeUtc == _lastSettingsWriteUtc)
            return;

        try
        {
            using var fs = new FileStream(_settingsPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            var doc = XDocument.Load(fs);
            _lastSettingsWriteUtc = writeUtc;

            var pitchStr = doc.Descendants("pitchRange").FirstOrDefault()?.Value;
            if (double.TryParse(pitchStr, NumberStyles.Float, CultureInfo.InvariantCulture, out var pr) &&
                pr is > 0 and <= 100)
            {
                PitchRange = pr;
            }

            var eqModeRaw = doc.Descendants("eqMode").FirstOrDefault()?.Value;
            if (!string.IsNullOrWhiteSpace(eqModeRaw))
            {
                EqMode = eqModeRaw.Equals("Stems", StringComparison.OrdinalIgnoreCase) ? "stems" : "eq";
            }

            var globalsText = doc.Descendants("VDJScriptGlobalVariables").FirstOrDefault()?.Value ?? string.Empty;
            var vars = ParseGlobalVars(globalsText);

            var d1Title = CleanTitle(vars.GetValueOrDefault("$td_d1"));
            var d1Artist = vars.GetValueOrDefault("$td_a1") ?? string.Empty;
            var d1Bpm = ParseBpm(vars.GetValueOrDefault("$td_b1"));
            var d1Path = ResolveExactFilePath(d1Title, d1Artist, CleanPath(vars.GetValueOrDefault("$td_f1")));

            var d2Title = CleanTitle(vars.GetValueOrDefault("$td_d2"));
            var d2Artist = vars.GetValueOrDefault("$td_a2") ?? string.Empty;
            var d2Bpm = ParseBpm(vars.GetValueOrDefault("$td_b2"));
            var d2Path = ResolveExactFilePath(d2Title, d2Artist, CleanPath(vars.GetValueOrDefault("$td_f2")));

            CurrentDeck1 = d1Title is not null ? new TrackInfoPayload(d1Title, d1Artist, d1Bpm) : null;
            CurrentDeck2 = d2Title is not null ? new TrackInfoPayload(d2Title, d2Artist, d2Bpm) : null;
            CurrentDeck1Path = d1Title is not null ? d1Path : null;
            CurrentDeck2Path = d2Title is not null ? d2Path : null;

            var sig = $"{PitchRange:F2}|{EqMode}|{d1Title}|{d1Artist}|{d1Bpm:F2}|{d1Path}|{d2Title}|{d2Artist}|{d2Bpm:F2}|{d2Path}";
            if (sig == _lastSig)
                return;

            _lastSig = sig;
            TrackInfoUpdated?.Invoke(new TrackInfoMessage(
                "trackInfo",
                CurrentDeck1,
                CurrentDeck2,
                PitchRange,
                EqMode,
                DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()));
        }
        catch
        {
            // VirtualDJ may be momentarily flushing settings.xml; retry on next poll
        }
    }

    private static Dictionary<string, string> ParseGlobalVars(string raw)
    {
        var dict = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (string.IsNullOrWhiteSpace(raw))
            return dict;

        // Format: "$td_d1=0=*Song Title, $td_b1=0=126.00000, ..."
        // Split only right before another "key=<num>=" entry so titles with commas stay intact
        var parts = System.Text.RegularExpressions.Regex.Split(raw, @", (?=[a-zA-Z0-9_$]+=\d+=)");
        foreach (var part in parts)
        {
            if (!part.StartsWith("$td_", StringComparison.OrdinalIgnoreCase))
                continue;

            var firstEq = part.IndexOf('=');
            if (firstEq <= 0) continue;

            var secondEq = part.IndexOf('=', firstEq + 1);
            if (secondEq <= firstEq) continue;

            var key = part[..firstEq].Trim();
            var value = part[(secondEq + 1)..];
            if (value.StartsWith('*'))
                value = value[1..];

            dict[key] = value.Trim();
        }

        return dict;
    }

    private static string? CleanTitle(string? title)
    {
        if (string.IsNullOrWhiteSpace(title))
            return null;

        if (title.Contains("Drag a song on this deck", StringComparison.OrdinalIgnoreCase))
            return null;

        return title;
    }

    private string? ResolveExactFilePath(string? title, string artist, string? rawPath)
    {
        if (string.IsNullOrWhiteSpace(title))
            return null;

        // 1. Trust $td_f1 / $td_f2 ONLY if the file exists AND matches the current song title
        if (!string.IsNullOrWhiteSpace(rawPath) && File.Exists(rawPath))
        {
            var baseName = Path.GetFileNameWithoutExtension(rawPath);
            if (baseName.Contains(title, StringComparison.OrdinalIgnoreCase) ||
                title.Contains(baseName, StringComparison.OrdinalIgnoreCase))
            {
                return rawPath;
            }
        }

        // 2. Fallback: exact lookup from VirtualDJ's database.xml (Title + Author, then Title)
        EnsureDatabaseIndex();
        if (!string.IsNullOrWhiteSpace(artist) &&
            _dbTitleAuthorToPath.TryGetValue($"{title}|{artist}", out var exactMatch) &&
            File.Exists(exactMatch))
        {
            return exactMatch;
        }
        if (_dbTitleToPath.TryGetValue(title, out var titleMatch) && File.Exists(titleMatch))
        {
            return titleMatch;
        }

        // 3. Last resort: return rawPath if it exists
        return !string.IsNullOrWhiteSpace(rawPath) && File.Exists(rawPath) ? rawPath : null;
    }

    private void EnsureDatabaseIndex()
    {
        if (!File.Exists(_databasePath))
            return;

        DateTime writeUtc;
        try { writeUtc = File.GetLastWriteTimeUtc(_databasePath); }
        catch { return; }

        if (writeUtc == _lastDbWriteUtc && _dbTitleToPath.Count > 0)
            return;

        try
        {
            using var fs = new FileStream(_databasePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            var doc = XDocument.Load(fs);
            var byTitleAuthor = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            var byTitle = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

            foreach (var song in doc.Descendants("Song"))
            {
                var fp = song.Attribute("FilePath")?.Value;
                if (string.IsNullOrWhiteSpace(fp)) continue;

                var tags = song.Element("Tags");
                var t = tags?.Attribute("Title")?.Value;
                var a = tags?.Attribute("Author")?.Value ?? string.Empty;

                if (!string.IsNullOrWhiteSpace(t))
                {
                    byTitle.TryAdd(t.Trim(), fp);
                    if (!string.IsNullOrWhiteSpace(a))
                        byTitleAuthor.TryAdd($"{t.Trim()}|{a.Trim()}", fp);
                }
                else
                {
                    var fallbackTitle = Path.GetFileNameWithoutExtension(fp);
                    if (!string.IsNullOrWhiteSpace(fallbackTitle))
                        byTitle.TryAdd(fallbackTitle.Trim(), fp);
                }
            }

            _dbTitleAuthorToPath = byTitleAuthor;
            _dbTitleToPath = byTitle;
            _lastDbWriteUtc = writeUtc;
        }
        catch
        {
            // Ignore transient read locks
        }
    }

    private static string? CleanPath(string? path)
    {
        if (string.IsNullOrWhiteSpace(path))
            return null;

        var trimmed = path.Trim().Trim('"');
        return trimmed.Length > 3 ? trimmed : null;
    }

    private static double? ParseBpm(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw))
            return null;

        if (double.TryParse(raw, NumberStyles.Float, CultureInfo.InvariantCulture, out var bpm) &&
            bpm is >= 30.0 and <= 300.0)
        {
            return Math.Round(bpm, 2);
        }

        return null;
    }
}
