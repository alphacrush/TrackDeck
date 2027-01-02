using System.Collections.Concurrent;
using System.IO;
using NAudio.Wave;
using TrackDeck.Engine.Bridge;

namespace TrackDeck.Engine.Audio;

/// <summary>
/// Extracts HD 3-band (Low / Mid / High) amplitude waveforms from local audio files
/// using NAudio and fast 1-pole IIR crossover filters (~220 Hz and ~2.4 kHz).
/// Cached in memory by (filePath, lastWriteUtc) so reloading tracks is instant.
/// </summary>
public sealed class WaveformExtractor
{
    public const int DefaultBuckets = 3600;

    private readonly ConcurrentDictionary<string, WaveformDataMessage> _cache = new(StringComparer.OrdinalIgnoreCase);

    public WaveformDataMessage? ExtractForDeck(int deck, string? filePath, string? title)
    {
        if (string.IsNullOrWhiteSpace(filePath) || !File.Exists(filePath))
            return null;

        DateTime lastWriteUtc;
        try { lastWriteUtc = File.GetLastWriteTimeUtc(filePath); }
        catch { return null; }

        var cacheKey = $"{filePath}|{lastWriteUtc.Ticks}|3band-v2";
        if (_cache.TryGetValue(cacheKey, out var cached))
        {
            return cached with
            {
                Deck = deck,
                Title = title ?? cached.Title,
                Timestamp = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
            };
        }

        try
        {
            using var reader = new AudioFileReader(filePath);
            var durationSeconds = reader.TotalTime.TotalSeconds;
            if (durationSeconds <= 0.5)
                return null;

            var channels = Math.Max(1, reader.WaveFormat.Channels);
            var sampleRate = Math.Max(1, reader.WaveFormat.SampleRate);
            var totalFrames = (long)Math.Max(1, durationSeconds * sampleRate);
            var bucketCount = DefaultBuckets;
            var framesPerBucket = Math.Max(1, (int)Math.Ceiling((double)totalFrames / bucketCount));

            // 1-pole IIR filter coefficients for clean DJ 3-band split
            // Low: < 200 Hz | Mid: 200–2200 Hz | High: > 2200 Hz
            var dt = 1.0f / sampleRate;
            var rcLow = 1.0f / (2.0f * MathF.PI * 200.0f);
            var alphaLow = dt / (rcLow + dt);

            var rcHigh = 1.0f / (2.0f * MathF.PI * 2200.0f);
            var alphaHigh = dt / (rcHigh + dt);

            var lowLp = 0f;
            var midLp = 0f;

            var rawFull = new float[bucketCount];
            var rawLow = new float[bucketCount];
            var rawMid = new float[bucketCount];
            var rawHigh = new float[bucketCount];

            var bufferFrames = Math.Max(1024, Math.Min(16384, framesPerBucket));
            var buffer = new float[bufferFrames * channels];

            var bucketIdx = 0;
            var framesInBucket = 0;
            float bFull = 0f, bLow = 0f, bMid = 0f, bHigh = 0f;
            float maxFull = 0.0001f, maxLow = 0.0001f, maxMid = 0.0001f, maxHigh = 0.0001f;

            while (bucketIdx < bucketCount)
            {
                var read = reader.Read(buffer, 0, buffer.Length);
                if (read <= 0)
                    break;

                var framesRead = read / channels;
                for (var f = 0; f < framesRead; f++)
                {
                    var offset = f * channels;
                    float mono = 0f;
                    for (var c = 0; c < channels; c++)
                        mono += buffer[offset + c];
                    mono /= channels;

                    // 3-band split
                    lowLp += alphaLow * (mono - lowLp);
                    midLp += alphaHigh * (mono - midLp);

                    var low = Math.Abs(lowLp);
                    var mid = Math.Abs(midLp - lowLp);
                    var high = Math.Abs(mono - midLp);
                    var full = Math.Abs(mono);

                    if (full > bFull) bFull = full;
                    if (low > bLow) bLow = low;
                    if (mid > bMid) bMid = mid;
                    if (high > bHigh) bHigh = high;

                    framesInBucket++;
                    if (framesInBucket >= framesPerBucket)
                    {
                        rawFull[bucketIdx] = bFull;
                        rawLow[bucketIdx] = bLow;
                        rawMid[bucketIdx] = bMid;
                        rawHigh[bucketIdx] = bHigh;

                        if (bFull > maxFull) maxFull = bFull;
                        if (bLow > maxLow) maxLow = bLow;
                        if (bMid > maxMid) maxMid = bMid;
                        if (bHigh > maxHigh) maxHigh = bHigh;

                        bucketIdx++;
                        framesInBucket = 0;
                        bFull = bLow = bMid = bHigh = 0f;
                        if (bucketIdx >= bucketCount)
                            break;
                    }
                }
            }

            if (bucketIdx < bucketCount && framesInBucket > 0)
            {
                rawFull[bucketIdx] = bFull;
                rawLow[bucketIdx] = bLow;
                rawMid[bucketIdx] = bMid;
                rawHigh[bucketIdx] = bHigh;
                if (bFull > maxFull) maxFull = bFull;
                if (bLow > maxLow) maxLow = bLow;
                if (bMid > maxMid) maxMid = bMid;
                if (bHigh > maxHigh) maxHigh = bHigh;
            }

            var peaks = new int[bucketCount];
            var qLow = new int[bucketCount];
            var qMid = new int[bucketCount];
            var qHigh = new int[bucketCount];

            for (var i = 0; i < bucketCount; i++)
            {
                peaks[i] = (int)Math.Round(Math.Pow(Math.Clamp(rawFull[i] / maxFull, 0f, 1f), 0.85) * 255.0);
                qLow[i] = (int)Math.Round(Math.Pow(Math.Clamp(rawLow[i] / maxLow, 0f, 1f), 0.80) * 255.0);
                qMid[i] = (int)Math.Round(Math.Pow(Math.Clamp(rawMid[i] / maxMid, 0f, 1f), 0.90) * 255.0);
                // Slightly sharpen highs so snares / hi-hats spike cleanly like VirtualDJ
                qHigh[i] = (int)Math.Round(Math.Pow(Math.Clamp(rawHigh[i] / maxHigh, 0f, 1f), 1.15) * 255.0);
            }

            var result = new WaveformDataMessage(
                "waveformData",
                deck,
                title ?? Path.GetFileNameWithoutExtension(filePath),
                Math.Round(durationSeconds, 2),
                peaks,
                qLow,
                qMid,
                qHigh,
                DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());

            if (_cache.Count > 24)
                _cache.Clear();

            _cache[cacheKey] = result;
            return result;
        }
        catch
        {
            return null;
        }
    }
}
