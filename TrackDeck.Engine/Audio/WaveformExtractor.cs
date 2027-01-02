using System.Collections.Concurrent;
using System.IO;
using NAudio.Wave;
using TrackDeck.Engine.Bridge;

namespace TrackDeck.Engine.Audio;

/// <summary>
/// Extracts ultra-HD 3-band (Low / Mid / High) waveforms (10,000 buckets, Base64 Uint8)
/// from local audio files using NAudio and fast 1-pole IIR crossover filters (~200 Hz / ~2.2 kHz).
/// Also estimates the first beat onset so beatgrid markers line up with real kicks.
/// </summary>
public sealed class WaveformExtractor
{
    public const int DefaultBuckets = 10000;

    private readonly ConcurrentDictionary<string, WaveformDataMessage> _cache = new(StringComparer.OrdinalIgnoreCase);

    public WaveformDataMessage? ExtractForDeck(int deck, string? filePath, string? title)
    {
        if (string.IsNullOrWhiteSpace(filePath) || !File.Exists(filePath))
            return null;

        DateTime lastWriteUtc;
        try { lastWriteUtc = File.GetLastWriteTimeUtc(filePath); }
        catch { return null; }

        var cacheKey = $"{filePath}|{lastWriteUtc.Ticks}|hd10k-rms-v5";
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
            WaveStream baseReader;
            ISampleProvider sampleProvider;
            var ext = Path.GetExtension(filePath);
            if (ext.Equals(".flac", StringComparison.OrdinalIgnoreCase) ||
                ext.Equals(".m4a", StringComparison.OrdinalIgnoreCase) ||
                ext.Equals(".aac", StringComparison.OrdinalIgnoreCase) ||
                ext.Equals(".wma", StringComparison.OrdinalIgnoreCase))
            {
                var mf = new MediaFoundationReader(filePath);
                baseReader = mf;
                sampleProvider = mf.ToSampleProvider();
            }
            else
            {
                var afr = new AudioFileReader(filePath);
                baseReader = afr;
                sampleProvider = afr;
            }

            using var reader = baseReader;
            var durationSeconds = reader.TotalTime.TotalSeconds;
            if (durationSeconds <= 0.5)
                return null;

            var channels = Math.Max(1, sampleProvider.WaveFormat.Channels);
            var sampleRate = Math.Max(1, sampleProvider.WaveFormat.SampleRate);
            var totalFrames = (long)Math.Max(1, durationSeconds * sampleRate);
            var bucketCount = DefaultBuckets;
            var framesPerBucket = Math.Max(1, (int)Math.Ceiling((double)totalFrames / bucketCount));

            // 1-pole IIR filter coefficients for clean DJ 3-band split
            // Low: < 190 Hz | Mid: 190–2400 Hz | High: > 2400 Hz
            var dt = 1.0f / sampleRate;
            var rcLow = 1.0f / (2.0f * MathF.PI * 190.0f);
            var alphaLow = dt / (rcLow + dt);

            var rcHigh = 1.0f / (2.0f * MathF.PI * 2400.0f);
            var alphaHigh = dt / (rcHigh + dt);

            // Steep 2-pole high-pass (~3.2 kHz) dedicated ONLY to the white drum/hi-hat transient layer
            var rcDrumHp = 1.0f / (2.0f * MathF.PI * 3200.0f);
            var alphaDrumHp = dt / (rcDrumHp + dt);

            var lowLp = 0f;
            var midLp = 0f;
            var drumLp1 = 0f;
            var drumLp2 = 0f;

            var rawLow = new float[bucketCount];
            var rawMid = new float[bucketCount];
            var rawHigh = new float[bucketCount];

            var bufferFrames = Math.Max(1024, Math.Min(16384, framesPerBucket * 4));
            var buffer = new float[bufferFrames * channels];

            var bucketIdx = 0;
            var framesInBucket = 0;
            float bLow = 0f, bMid = 0f, bHigh = 0f;
            float maxLow = 0.0001f, maxMid = 0.0001f, maxHigh = 0.0001f;

            while (bucketIdx < bucketCount)
            {
                var read = sampleProvider.Read(buffer, 0, buffer.Length);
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

                    lowLp += alphaLow * (mono - lowLp);
                    midLp += alphaHigh * (mono - midLp);

                    drumLp1 += alphaDrumHp * (mono - drumLp1);
                    var drumHp1 = mono - drumLp1;
                    drumLp2 += alphaDrumHp * (drumHp1 - drumLp2);

                    var low = Math.Abs(lowLp);
                    var mid = Math.Abs(midLp - lowLp);
                    var high = Math.Abs(drumHp1 - drumLp2);

                    if (low > bLow) bLow = low;
                    if (mid > bMid) bMid = mid;
                    if (high > bHigh) bHigh = high;

                    framesInBucket++;
                    if (framesInBucket >= framesPerBucket)
                    {
                        rawLow[bucketIdx] = bLow;
                        rawMid[bucketIdx] = bMid;
                        rawHigh[bucketIdx] = bHigh;

                        if (bLow > maxLow) maxLow = bLow;
                        if (bMid > maxMid) maxMid = bMid;
                        if (bHigh > maxHigh) maxHigh = bHigh;

                        bucketIdx++;
                        framesInBucket = 0;
                        bLow = bMid = bHigh = 0f;
                        if (bucketIdx >= bucketCount)
                            break;
                    }
                }
            }

            if (bucketIdx < bucketCount && framesInBucket > 0)
            {
                rawLow[bucketIdx] = bLow;
                rawMid[bucketIdx] = bMid;
                rawHigh[bucketIdx] = bHigh;
                if (bLow > maxLow) maxLow = bLow;
                if (bMid > maxMid) maxMid = bMid;
                if (bHigh > maxHigh) maxHigh = bHigh;
            }

            // Light smoothing pass on Low & Mid so envelopes look solid and silky (no jagged strobe spikes).
            // Keep High untouched so hi-hats/claps/snares stay razor sharp.
            for (var pass = 0; pass < 2; pass++)
            {
                float prevL = rawLow[0], prevM = rawMid[0];
                for (var i = 1; i < bucketCount - 1; i++)
                {
                    var curL = rawLow[i];
                    var curM = rawMid[i];
                    rawLow[i] = prevL * 0.22f + curL * 0.56f + rawLow[i + 1] * 0.22f;
                    rawMid[i] = prevM * 0.22f + curM * 0.56f + rawMid[i + 1] * 0.22f;
                    prevL = curL;
                    prevM = curM;
                }
            }

            // White layer ONLY: isolate crisp drum/hi-hat/clap transients against a gentle local baseline.
            // Uses 98th-percentile normalization so a single loud crash never crushes normal hi-hats/snares!
            var drumWindow = Math.Clamp((int)Math.Round(bucketCount * (0.24 / durationSeconds)), 6, 40);
            var drumAlpha = 2.0f / (drumWindow + 1.0f);
            var slowHighEnv = 0f;
            var drumRaw = new float[bucketCount];

            for (var i = 0; i < bucketCount; i++)
            {
                var h = rawHigh[i];
                slowHighEnv += drumAlpha * (h - slowHighEnv);
                var transient = Math.Max(0f, h - slowHighEnv * 0.50f);
                drumRaw[i] = transient * 0.70f + h * 0.45f;
            }

            // 98th percentile ceiling prevents one peak spike from hiding the rest of the track's drums
            var nonZeroCount = 0;
            for (var i = 0; i < bucketCount; i++)
            {
                if (drumRaw[i] > 0.0001f) nonZeroCount++;
            }
            var drumCeil = 0.0001f;
            if (nonZeroCount > 0)
            {
                var sorted = new float[nonZeroCount];
                var sIdx = 0;
                for (var i = 0; i < bucketCount; i++)
                {
                    if (drumRaw[i] > 0.0001f) sorted[sIdx++] = drumRaw[i];
                }
                Array.Sort(sorted);
                drumCeil = Math.Max(0.0001f, sorted[(int)Math.Min(sorted.Length - 1, sorted.Length * 0.98)]);
            }

            var qLow = new byte[bucketCount];
            var qMid = new byte[bucketCount];
            var qHigh = new byte[bucketCount];

            // Also detect first real kick/energy onset (first 25s) so beatgrid aligns better
            var firstBeatSec = 0.0;
            var searchLimit = Math.Min(bucketCount, (int)(bucketCount * Math.Min(1.0, 25.0 / durationSeconds)));
            var foundOnset = false;

            for (var i = 0; i < bucketCount; i++)
            {
                var lNorm = Math.Clamp(rawLow[i] / maxLow, 0f, 1f);
                var mNorm = Math.Clamp(rawMid[i] / maxMid, 0f, 1f);
                var hNorm = Math.Clamp(drumRaw[i] / drumCeil, 0f, 1f);

                if (!foundOnset && i < searchLimit && lNorm > 0.48f)
                {
                    firstBeatSec = (i / (double)bucketCount) * durationSeconds;
                    foundOnset = true;
                }

                qLow[i] = (byte)Math.Round(Math.Pow(lNorm, 0.80) * 255.0);
                qMid[i] = (byte)Math.Round(Math.Pow(mNorm, 0.88) * 255.0);
                // Clean floor gate without double-gating; soft hits visible, hard hits max height
                qHigh[i] = hNorm < 0.14f
                    ? (byte)0
                    : (byte)Math.Round(Math.Pow((hNorm - 0.14f) / 0.86f, 0.78) * 255.0);
            }

            var result = new WaveformDataMessage(
                "waveformData",
                deck,
                title ?? Path.GetFileNameWithoutExtension(filePath),
                Math.Round(durationSeconds, 2),
                Math.Round(firstBeatSec, 3),
                bucketCount,
                Convert.ToBase64String(qLow),
                Convert.ToBase64String(qMid),
                Convert.ToBase64String(qHigh),
                DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());

            if (_cache.Count > 16)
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
