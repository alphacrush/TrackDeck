using System.Collections.Concurrent;
using System.IO;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;

namespace TrackDeck.Engine.Remote;

/// <summary>
/// Zero-admin embedded HTTP + RFC 6455 WebSocket server (pure .NET TcpListener).
/// Serves the TrackDeck.UI bundle (wwwroot/) over local Wi-Fi so any Android phone
/// or tablet can connect and control VirtualDJ with true multi-touch over WebSocket.
/// </summary>
public sealed class PhoneRemoteServer : IDisposable
{
    private const string WebSocketMagicGuid = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

    private readonly string _wwwrootPath;
    private readonly int _port;
    private readonly ConcurrentDictionary<Guid, WebSocketClient> _clients = new();

    private TcpListener? _listener;
    private CancellationTokenSource? _cts;
    private bool _disposed;

    public int Port => _port;
    public int ConnectedCount => _clients.Count;
    public bool IsRunning { get; private set; }
    public string PrimaryUrl => GetLanUrls().FirstOrDefault() ?? $"http://localhost:{_port}/?mode=phone";

    public event Action<string>? MessageReceived;
    public event Action<int>? ClientCountChanged;
    public event Action<string>? LogMessage;

    public PhoneRemoteServer(string wwwrootPath, int port = 8765)
    {
        _wwwrootPath = wwwrootPath;
        _port = port;
    }

    public void Start()
    {
        if (IsRunning || _disposed)
            return;

        try
        {
            _cts = new CancellationTokenSource();
            _listener = new TcpListener(IPAddress.Any, _port);
            _listener.Start();
            IsRunning = true;

            _ = AcceptLoopAsync(_cts.Token);
            LogMessage?.Invoke($"Phone server ready at {PrimaryUrl}");
        }
        catch (Exception ex)
        {
            IsRunning = false;
            LogMessage?.Invoke($"Phone server failed to start on port {_port}: {ex.Message}");
        }
    }

    public IReadOnlyList<string> GetLanUrls()
    {
        var preferred = new List<string>();
        var secondary = new List<string>();

        try
        {
            foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (ni.OperationalStatus != OperationalStatus.Up)
                    continue;

                if (ni.NetworkInterfaceType is NetworkInterfaceType.Loopback or NetworkInterfaceType.Tunnel)
                    continue;

                var desc = $"{ni.Name} {ni.Description}".ToLowerInvariant();
                var isVirtual = desc.Contains("vethernet") || desc.Contains("hyper-v") ||
                                desc.Contains("virtualbox") || desc.Contains("vmware") ||
                                desc.Contains("wsl") || desc.Contains("bluetooth");

                foreach (var ua in ni.GetIPProperties().UnicastAddresses)
                {
                    if (ua.Address.AddressFamily != AddressFamily.InterNetwork)
                        continue;

                    var ip = ua.Address.ToString();
                    if (ip.StartsWith("127.") || ip.StartsWith("169.254."))
                        continue;

                    var url = $"http://{ip}:{_port}/?mode=phone";
                    if (!isVirtual && ni.NetworkInterfaceType == NetworkInterfaceType.Wireless80211)
                        preferred.Insert(0, url);
                    else if (!isVirtual)
                        preferred.Add(url);
                    else
                        secondary.Add(url);
                }
            }
        }
        catch
        {
            // Ignore enumeration errors
        }

        var result = preferred.Count > 0 ? preferred : secondary;
        return result.Distinct(StringComparer.OrdinalIgnoreCase).ToList();
    }

    public void BroadcastJson(string json, bool droppable = false)
    {
        if (_clients.IsEmpty)
            return;

        var frame = BuildTextFrame(json);
        foreach (var pair in _clients)
        {
            var client = pair.Value;
            // Drop stale rotation/high-frequency frames instead of piling up Wi-Fi TCP backlog
            if (droppable && client.IsBusy)
                continue;

            _ = SendOrEvictAsync(pair.Key, client, frame);
        }
    }

    private async Task SendOrEvictAsync(Guid id, WebSocketClient client, byte[] frame)
    {
        var ok = await client.SendFrameAsync(frame).ConfigureAwait(false);
        if (!ok && _clients.TryRemove(id, out _))
        {
            ClientCountChanged?.Invoke(_clients.Count);
        }
    }

    private async Task AcceptLoopAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested && _listener is not null)
        {
            TcpClient tcp;
            try
            {
                tcp = await _listener.AcceptTcpClientAsync(ct).ConfigureAwait(false);
            }
            catch
            {
                break;
            }

            tcp.NoDelay = true; // Sub-millisecond MIDI packet delivery
            _ = HandleConnectionAsync(tcp, ct);
        }
    }

    private async Task HandleConnectionAsync(TcpClient tcp, CancellationToken ct)
    {
        try
        {
            using var stream = tcp.GetStream();
            var requestText = await ReadHttpHeadersAsync(stream, ct).ConfigureAwait(false);
            if (string.IsNullOrEmpty(requestText))
                return;

            var lines = requestText.Split("\r\n", StringSplitOptions.RemoveEmptyEntries);
            if (lines.Length == 0)
                return;

            var parts = lines[0].Split(' ');
            if (parts.Length < 2)
                return;

            var rawTarget = parts[1];
            var qIdx = rawTarget.IndexOf('?');
            var path = qIdx >= 0 ? rawTarget[..qIdx] : rawTarget;

            var headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            for (var i = 1; i < lines.Length; i++)
            {
                var colon = lines[i].IndexOf(':');
                if (colon > 0)
                    headers[lines[i][..colon].Trim()] = lines[i][(colon + 1)..].Trim();
            }

            if (path.Equals("/ws", StringComparison.OrdinalIgnoreCase) &&
                headers.TryGetValue("Sec-WebSocket-Key", out var wsKey))
            {
                await HandleWebSocketAsync(tcp, stream, wsKey, ct).ConfigureAwait(false);
                return;
            }

            await ServeStaticFileAsync(stream, path, ct).ConfigureAwait(false);
        }
        catch
        {
            // Ignore abrupt mobile disconnects
        }
        finally
        {
            try { tcp.Dispose(); } catch { }
        }
    }

    private async Task HandleWebSocketAsync(TcpClient tcp, NetworkStream stream, string wsKey, CancellationToken ct)
    {
        var acceptRaw = SHA1.HashData(Encoding.ASCII.GetBytes(wsKey + WebSocketMagicGuid));
        var acceptKey = Convert.ToBase64String(acceptRaw);

        var handshake =
            "HTTP/1.1 101 Switching Protocols\r\n" +
            "Upgrade: websocket\r\n" +
            "Connection: Upgrade\r\n" +
            $"Sec-WebSocket-Accept: {acceptKey}\r\n\r\n";

        var handshakeBytes = Encoding.ASCII.GetBytes(handshake);
        await stream.WriteAsync(handshakeBytes, ct).ConfigureAwait(false);

        var id = Guid.NewGuid();
        var client = new WebSocketClient(stream);
        _clients[id] = client;
        ClientCountChanged?.Invoke(_clients.Count);
        LogMessage?.Invoke($"Phone connected ({_clients.Count} online).");

        try
        {
            while (!ct.IsCancellationRequested && tcp.Connected)
            {
                var message = await ReadWebSocketMessageAsync(stream, ct).ConfigureAwait(false);
                if (message is null)
                    break;

                if (message.Value.Opcode == 0x8) // Close
                    break;

                if (message.Value.Opcode == 0x9) // Ping -> Pong
                {
                    await client.SendFrameAsync(BuildControlFrame(0xA, message.Value.Payload)).ConfigureAwait(false);
                    continue;
                }

                if (message.Value.Opcode == 0x1) // Text JSON command
                {
                    var text = Encoding.UTF8.GetString(message.Value.Payload);
                    MessageReceived?.Invoke(text);
                }
            }
        }
        finally
        {
            _clients.TryRemove(id, out _);
            ClientCountChanged?.Invoke(_clients.Count);
            LogMessage?.Invoke($"Phone disconnected ({_clients.Count} online).");
        }
    }

    private async Task ServeStaticFileAsync(NetworkStream stream, string path, CancellationToken ct)
    {
        if (string.IsNullOrEmpty(path) || path == "/")
            path = "/index.html";

        var safeRelative = path.TrimStart('/').Replace('/', Path.DirectorySeparatorChar);
        var fullPath = Path.GetFullPath(Path.Combine(_wwwrootPath, safeRelative));
        var rootFull = Path.GetFullPath(_wwwrootPath);

        // Guard against path traversal
        if (!fullPath.StartsWith(rootFull, StringComparison.OrdinalIgnoreCase) || !File.Exists(fullPath))
        {
            var fallback = Path.Combine(rootFull, "index.html");
            if (File.Exists(fallback) && !Path.HasExtension(safeRelative))
            {
                fullPath = fallback;
            }
            else
            {
                var notFound = Encoding.UTF8.GetBytes("HTTP/1.1 404 Not Found\r\nContent-Length: 9\r\nConnection: close\r\n\r\nNot Found");
                await stream.WriteAsync(notFound, ct).ConfigureAwait(false);
                return;
            }
        }

        var body = await File.ReadAllBytesAsync(fullPath, ct).ConfigureAwait(false);
        var mime = GetMimeType(fullPath);
        var header =
            "HTTP/1.1 200 OK\r\n" +
            $"Content-Type: {mime}\r\n" +
            $"Content-Length: {body.Length}\r\n" +
            "Cache-Control: no-store, no-cache, must-revalidate, max-age=0\r\n" +
            "Pragma: no-cache\r\n" +
            "Connection: close\r\n\r\n";

        var headerBytes = Encoding.ASCII.GetBytes(header);
        await stream.WriteAsync(headerBytes, ct).ConfigureAwait(false);
        await stream.WriteAsync(body, ct).ConfigureAwait(false);
    }

    private static string GetMimeType(string path)
    {
        return Path.GetExtension(path).ToLowerInvariant() switch
        {
            ".html" => "text/html; charset=utf-8",
            ".js" or ".mjs" => "application/javascript; charset=utf-8",
            ".css" => "text/css; charset=utf-8",
            ".json" or ".webmanifest" => "application/manifest+json; charset=utf-8",
            ".svg" => "image/svg+xml",
            ".png" => "image/png",
            ".ico" => "image/x-icon",
            _ => "application/octet-stream"
        };
    }

    private static async Task<string?> ReadHttpHeadersAsync(NetworkStream stream, CancellationToken ct)
    {
        var buffer = new byte[8192];
        var total = 0;

        while (total < buffer.Length)
        {
            var read = await stream.ReadAsync(buffer.AsMemory(total, buffer.Length - total), ct).ConfigureAwait(false);
            if (read == 0)
                return null;

            total += read;
            var text = Encoding.ASCII.GetString(buffer, 0, total);
            var endIdx = text.IndexOf("\r\n\r\n", StringComparison.Ordinal);
            if (endIdx >= 0)
                return text[..endIdx];
        }

        return null;
    }

    private static async Task<(byte Opcode, byte[] Payload)?> ReadWebSocketMessageAsync(NetworkStream stream, CancellationToken ct)
    {
        var header = new byte[2];
        if (!await ReadExactAsync(stream, header, ct).ConfigureAwait(false))
            return null;

        var opcode = (byte)(header[0] & 0x0F);
        var masked = (header[1] & 0x80) != 0;
        long payloadLen = header[1] & 0x7F;

        if (payloadLen == 126)
        {
            var ext = new byte[2];
            if (!await ReadExactAsync(stream, ext, ct).ConfigureAwait(false))
                return null;
            payloadLen = (ext[0] << 8) | ext[1];
        }
        else if (payloadLen == 127)
        {
            var ext = new byte[8];
            if (!await ReadExactAsync(stream, ext, ct).ConfigureAwait(false))
                return null;
            payloadLen = 0;
            for (var i = 0; i < 8; i++)
                payloadLen = (payloadLen << 8) | ext[i];
        }

        if (payloadLen > 1_048_576) // Guard against oversized frames
            return null;

        var maskKey = new byte[4];
        if (masked && !await ReadExactAsync(stream, maskKey, ct).ConfigureAwait(false))
            return null;

        var payload = new byte[payloadLen];
        if (payloadLen > 0 && !await ReadExactAsync(stream, payload, ct).ConfigureAwait(false))
            return null;

        if (masked)
        {
            for (var i = 0; i < payload.Length; i++)
                payload[i] ^= maskKey[i & 3];
        }

        return (opcode, payload);
    }

    private static async Task<bool> ReadExactAsync(NetworkStream stream, byte[] buffer, CancellationToken ct)
    {
        var offset = 0;
        while (offset < buffer.Length)
        {
            var read = await stream.ReadAsync(buffer.AsMemory(offset, buffer.Length - offset), ct).ConfigureAwait(false);
            if (read == 0)
                return false;
            offset += read;
        }
        return true;
    }

    private static byte[] BuildTextFrame(string json)
    {
        var payload = Encoding.UTF8.GetBytes(json);
        return BuildControlFrame(0x1, payload);
    }

    private static byte[] BuildControlFrame(byte opcode, byte[] payload)
    {
        var headerLen = payload.Length < 126 ? 2 : payload.Length <= 65535 ? 4 : 10;
        var frame = new byte[headerLen + payload.Length];
        frame[0] = (byte)(0x80 | (opcode & 0x0F));

        if (payload.Length < 126)
        {
            frame[1] = (byte)payload.Length;
        }
        else if (payload.Length <= 65535)
        {
            frame[1] = 126;
            frame[2] = (byte)((payload.Length >> 8) & 0xFF);
            frame[3] = (byte)(payload.Length & 0xFF);
        }
        else
        {
            frame[1] = 127;
            var len = (long)payload.Length;
            for (var i = 7; i >= 0; i--)
            {
                frame[2 + i] = (byte)(len & 0xFF);
                len >>= 8;
            }
        }

        Buffer.BlockCopy(payload, 0, frame, headerLen, payload.Length);
        return frame;
    }

    public void Dispose()
    {
        if (_disposed)
            return;

        _disposed = true;
        IsRunning = false;

        try { _cts?.Cancel(); } catch { }
        try { _listener?.Stop(); } catch { }
        _clients.Clear();
        _cts?.Dispose();
    }

    private sealed class WebSocketClient(NetworkStream stream)
    {
        private readonly SemaphoreSlim _writeLock = new(1, 1);

        public bool IsBusy => _writeLock.CurrentCount == 0;

        public async Task<bool> SendFrameAsync(byte[] frame)
        {
            await _writeLock.WaitAsync().ConfigureAwait(false);
            try
            {
                await stream.WriteAsync(frame).ConfigureAwait(false);
                return true;
            }
            catch
            {
                return false;
            }
            finally
            {
                _writeLock.Release();
            }
        }
    }
}
