using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Reflection;
using System.Text.Json;
using TrackDeck.Engine.Bridge;

namespace TrackDeck.Engine.Updates;

/// <summary>
/// Checks GitHub Releases for newer TrackDeck versions, streams the installer
/// with live progress reporting, and launches it for a smooth in-place update.
/// </summary>
public sealed class AutoUpdater : IDisposable
{
    private const string RepoOwner = "alphacrush";
    private const string RepoName = "TrackDeck";
    private const string LatestReleaseApi = $"https://api.github.com/repos/{RepoOwner}/{RepoName}/releases/latest";

    private readonly HttpClient _http;
    private readonly SemaphoreSlim _gate = new(1, 1);

    private string _latestVersion = string.Empty;
    private string _assetName = string.Empty;
    private string _downloadUrl = string.Empty;
    private string _releaseNotes = string.Empty;
    private string _releaseUrl = string.Empty;
    private long _assetSize;
    private bool _disposed;

    public string CurrentVersion { get; }
    public event Action<UpdateStatusMessage>? StatusChanged;
    public event Action? RequestAppShutdown;

    public AutoUpdater()
    {
        var ver = Assembly.GetExecutingAssembly().GetName().Version;
        CurrentVersion = ver is null ? "1.0.0" : $"{ver.Major}.{ver.Minor}.{Math.Max(0, ver.Build)}";

        _http = new HttpClient
        {
            Timeout = TimeSpan.FromSeconds(15)
        };
        _http.DefaultRequestHeaders.UserAgent.ParseAdd($"TrackDeck-Updater/{CurrentVersion}");
        _http.DefaultRequestHeaders.Accept.ParseAdd("application/vnd.github+json");
    }

    public async Task CheckForUpdatesAsync(bool manual = false)
    {
        if (_disposed)
            return;

        if (!await _gate.WaitAsync(0).ConfigureAwait(false))
            return;

        try
        {
            if (manual)
                Emit("checking", "Checking GitHub for updates...");

            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(12));
            using var response = await _http.GetAsync(LatestReleaseApi, cts.Token).ConfigureAwait(false);

            if (!response.IsSuccessStatusCode)
            {
                if (manual)
                    Emit("error", $"Update check failed (HTTP {(int)response.StatusCode}).");
                return;
            }

            await using var stream = await response.Content.ReadAsStreamAsync(cts.Token).ConfigureAwait(false);
            using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: cts.Token).ConfigureAwait(false);
            var root = doc.RootElement;

            var tagName = root.TryGetProperty("tag_name", out var tagEl) ? tagEl.GetString() ?? string.Empty : string.Empty;
            var htmlUrl = root.TryGetProperty("html_url", out var urlEl) ? urlEl.GetString() ?? string.Empty : string.Empty;
            var rawBody = root.TryGetProperty("body", out var bodyEl) ? bodyEl.GetString() ?? string.Empty : string.Empty;

            var cleanLatest = tagName.Trim().TrimStart('v', 'V');
            if (!TryParseVersion(cleanLatest, out var latestVer) || !TryParseVersion(CurrentVersion, out var currentVer))
            {
                if (manual)
                    Emit("upToDate", $"You're up to date (v{CurrentVersion}).");
                return;
            }

            _releaseUrl = htmlUrl;
            _releaseNotes = rawBody;

            if (latestVer <= currentVer)
            {
                _latestVersion = cleanLatest;
                if (manual)
                    Emit("upToDate", $"TrackDeck v{CurrentVersion} is the latest version.");
                return;
            }

            // Pick TrackDeck-Setup.exe (preferred) or the first .exe asset
            string chosenName = string.Empty;
            string chosenUrl = string.Empty;
            long chosenSize = 0;

            if (root.TryGetProperty("assets", out var assetsEl) && assetsEl.ValueKind == JsonValueKind.Array)
            {
                foreach (var asset in assetsEl.EnumerateArray())
                {
                    var name = asset.TryGetProperty("name", out var nEl) ? nEl.GetString() ?? string.Empty : string.Empty;
                    var dl = asset.TryGetProperty("browser_download_url", out var dEl) ? dEl.GetString() ?? string.Empty : string.Empty;
                    var size = asset.TryGetProperty("size", out var sEl) && sEl.TryGetInt64(out var sv) ? sv : 0;

                    if (string.IsNullOrWhiteSpace(name) || string.IsNullOrWhiteSpace(dl))
                        continue;

                    if (!name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
                        continue;

                    if (string.IsNullOrEmpty(chosenUrl) || name.Contains("Setup", StringComparison.OrdinalIgnoreCase))
                    {
                        chosenName = name;
                        chosenUrl = dl;
                        chosenSize = size;
                        if (name.Equals("TrackDeck-Setup.exe", StringComparison.OrdinalIgnoreCase))
                            break;
                    }
                }
            }

            _latestVersion = cleanLatest;
            _assetName = chosenName;
            _downloadUrl = chosenUrl;
            _assetSize = chosenSize;

            if (string.IsNullOrEmpty(_downloadUrl))
            {
                if (manual)
                    Emit("error", $"Update v{cleanLatest} found, but no installer .exe is attached yet.");
                return;
            }

            Emit("available", $"TrackDeck v{cleanLatest} is ready to download and install.");
        }
        catch (Exception ex)
        {
            if (manual)
                Emit("error", $"Could not check for updates: {ex.Message}");
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task DownloadAndInstallAsync()
    {
        if (_disposed || string.IsNullOrWhiteSpace(_downloadUrl))
        {
            Emit("error", "No update download is ready. Please check for updates first.");
            return;
        }

        if (!await _gate.WaitAsync(0).ConfigureAwait(false))
            return;

        try
        {
            var tempDir = Path.Combine(Path.GetTempPath(), "TrackDeck-Update");
            Directory.CreateDirectory(tempDir);

            var fileName = string.IsNullOrWhiteSpace(_assetName) ? "TrackDeck-Setup.exe" : Path.GetFileName(_assetName);
            var targetPath = Path.Combine(tempDir, fileName);

            Emit("downloading", $"Downloading {fileName}...", progress: 0, downloaded: 0);

            using var downloadClient = new HttpClient { Timeout = TimeSpan.FromMinutes(10) };
            downloadClient.DefaultRequestHeaders.UserAgent.ParseAdd($"TrackDeck-Updater/{CurrentVersion}");

            using var response = await downloadClient.GetAsync(
                _downloadUrl,
                HttpCompletionOption.ResponseHeadersRead).ConfigureAwait(false);
            response.EnsureSuccessStatusCode();

            var totalBytes = response.Content.Headers.ContentLength ?? _assetSize;
            await using (var remoteStream = await response.Content.ReadAsStreamAsync().ConfigureAwait(false))
            await using (var localStream = new FileStream(targetPath, FileMode.Create, FileAccess.Write, FileShare.None, 81920, useAsync: true))
            {
                var buffer = new byte[81920];
                long downloaded = 0;
                long lastReportMs = 0;

                while (true)
                {
                    var read = await remoteStream.ReadAsync(buffer).ConfigureAwait(false);
                    if (read <= 0)
                        break;

                    await localStream.WriteAsync(buffer.AsMemory(0, read)).ConfigureAwait(false);
                    downloaded += read;

                    var nowMs = Environment.TickCount64;
                    if (nowMs - lastReportMs >= 120 || (totalBytes > 0 && downloaded >= totalBytes))
                    {
                        lastReportMs = nowMs;
                        var pct = totalBytes > 0 ? (int)Math.Clamp(downloaded * 100L / totalBytes, 0, 100) : 0;
                        Emit("downloading", $"Downloading v{_latestVersion} ({pct}%)...", progress: pct, downloaded: downloaded);
                    }
                }
            }

            if (!File.Exists(targetPath) || new FileInfo(targetPath).Length < 1024 * 100)
            {
                Emit("error", "Downloaded installer looks incomplete. Please try again.");
                return;
            }

            Emit("installing", $"Installing TrackDeck v{_latestVersion}...", progress: 100, downloaded: totalBytes);

            // Launch Inno Setup silently (shows compact progress bar, closes old app, relaunches new version)
            var psi = new ProcessStartInfo
            {
                FileName = targetPath,
                Arguments = "/SP- /SILENT /CLOSEAPPLICATIONS /NORESTART",
                UseShellExecute = true
            };
            Process.Start(psi);

            await Task.Delay(500).ConfigureAwait(false);
            RequestAppShutdown?.Invoke();
        }
        catch (Exception ex)
        {
            Emit("error", $"Update download failed: {ex.Message}");
        }
        finally
        {
            _gate.Release();
        }
    }

    private void Emit(string state, string message, int progress = 0, long downloaded = 0)
    {
        StatusChanged?.Invoke(new UpdateStatusMessage(
            "updateStatus",
            state,
            CurrentVersion,
            _latestVersion,
            _assetName,
            _assetSize,
            downloaded,
            progress,
            message,
            _releaseNotes,
            _releaseUrl,
            DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()));
    }

    private static bool TryParseVersion(string text, out Version version)
    {
        version = new Version(0, 0, 0);
        if (string.IsNullOrWhiteSpace(text))
            return false;

        // Strip any pre-release suffix like "-beta.1"
        var core = text.Split('-', '+')[0].Trim();
        return Version.TryParse(core, out var parsed) && parsed is not null
            ? (version = parsed) is not null
            : false;
    }

    public void Dispose()
    {
        if (_disposed)
            return;

        _disposed = true;
        _http.Dispose();
        _gate.Dispose();
    }
}
