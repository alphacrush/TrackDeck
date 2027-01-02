using System.Collections.Concurrent;
using System.IO;
using NAudio.Wave;
using TrackDeck.Engine.Bridge;

namespace TrackDeck.Engine.Audio;

/// <summary>
/// Extracts real amplitude peak waveforms from local audio files using NAudio.
/// Cached in memory by (filePath, lastWriteUtc) so reloading tracks is instantaneous.
/// </summary>
public sealed class WaveformExtractor
{
    public const int DefaultBuckets = 720;

    private readonly ConcurrentDictionary<string, WaveformDataMessage> _cache = new(StringComparer.OrdinalIgnoreCase);

    public WaveformDataMessage? ExtractForDeck(int deck, string? filePath, string? title)
    {
        if (string.IsNullOrWhiteSpace(filePath) || !File.Exists(filePath))
            return null;

        DateTime lastWriteUtc;
        try { lastWriteUtc = File.GetLastWriteTimeUtc(filePath); }
        catch { return null; }

        var cacheKey = $"{filePath}|{lastWriteUtc.Ticks}";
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
            var totalSamples = (long)Math.Max(channels, durationSeconds * sampleRate * channels);
            var bucketCount = DefaultBuckets;
            var samplesPerBucket = Math.Max(channels, (int)Math.Ceiling((double)totalSamples / bucketCount));
            // Align to channel frame boundary
            samplesPerBucket -= samplesPerBucket % channels;
            if (samplesPerBucket < channels) samplesPerBucket = channels;

            var peaks = new float[bucketCount];
            var buffer = new float[Math.Min(65536 - (65536 % channels), Math.Max(channels * 1024, samplesPerBucket))];

            var bucketIdx = 0;
            var samplesInBucket = 0;
            var bucketMax = 0f;
            var overallMax = 0.0001f;

            while (bucketIdx < bucketCount)
            {
                var read = reader.Read(buffer, 0, buffer.Length);
                if (read <= 0)
                    break;

                for (var i = 0; i < read; i++)
                {
                    var abs = Math.Abs(buffer[i]);
                    if (abs > bucketMax)
                        bucketMax = abs;

                    samplesInBucket++;
                    if (samplesInBucket >= samplesPerBucket)
                    {
                        peaks[bucketIdx] = bucketMax;
                        if (bucketMax > overallMax)
                            overallMax = bucketMax;
                        bucketIdx++;
                        samplesInBucket = 0;
                        bucketMax = 0f;
                        if (bucketIdx >= bucketCount)
                            break;
                    }
                }
            }

            if (bucketIdx < bucketCount && samplesInBucket > 0)
            {
                peaks[bucketIdx] = bucketMax;
                if (bucketMax > overallMax)
                    overallMax = bucketMax;
            }

            var quantized = new int[bucketCount];
            for (var i = 0; i < bucketCount; i++)
            {
                var norm = Math.Clamp(peaks[i] / overallMax, 0f, 1f);
                // Slight visual punch curve so quiet breakdowns and heavy drops both read cleanly
                quantized[i] = (int)Math.Round(Math.Pow(norm, 0.85) * 255.0);
            }

            var result = new WaveformDataMessage(
                "waveformData",
                deck,
                title ?? Path.GetFileNameWithoutExtension(filePath),
                Math.Round(durationSeconds, 2),
                quantized,
                DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());

            // Keep cache bounded
            if (_cache.Count > 40)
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
