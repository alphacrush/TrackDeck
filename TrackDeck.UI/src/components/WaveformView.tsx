import { Play, RefreshCw, SkipBack } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { DeckFeedbackState } from '../types/trackdeck';

interface WaveformViewProps {
  feedbackRef: React.MutableRefObject<DeckFeedbackState>;
  isPhoneMode?: boolean;
  sendNoteOn: (channel: number, note: number, velocity?: number) => boolean;
  sendNoteOff: (channel: number, note: number, velocity?: number) => boolean;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export function WaveformView({
  feedbackRef,
  isPhoneMode = false,
  sendNoteOn,
  sendNoteOff,
}: WaveformViewProps) {
  const zoomCanvas1Ref = useRef<HTMLCanvasElement>(null);
  const zoomCanvas2Ref = useRef<HTMLCanvasElement>(null);
  const overCanvas1Ref = useRef<HTMLCanvasElement>(null);
  const overCanvas2Ref = useRef<HTMLCanvasElement>(null);

  const title1Ref = useRef<HTMLDivElement>(null);
  const title2Ref = useRef<HTMLDivElement>(null);
  const meta1Ref = useRef<HTMLDivElement>(null);
  const meta2Ref = useRef<HTMLDivElement>(null);
  const time1Ref = useRef<HTMLDivElement>(null);
  const time2Ref = useRef<HTMLDivElement>(null);
  const playBtn1Ref = useRef<HTMLButtonElement>(null);
  const playBtn2Ref = useRef<HTMLButtonElement>(null);
  const syncBtn1Ref = useRef<HTMLButtonElement>(null);
  const syncBtn2Ref = useRef<HTMLButtonElement>(null);

  const smoothPosRef = useRef<{ 1: number; 2: number }>({ 1: 0, 2: 0 });
  const lastSyncPosRef = useRef<{ 1: number; 2: number }>({ 1: 0, 2: 0 });

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const drawDeck = (
      deck: 1 | 2,
      dt: number,
      zoomCanvas: HTMLCanvasElement | null,
      overCanvas: HTMLCanvasElement | null,
      titleEl: HTMLDivElement | null,
      metaEl: HTMLDivElement | null,
      timeEl: HTMLDivElement | null,
      playEl: HTMLButtonElement | null,
      syncEl: HTMLButtonElement | null
    ) => {
      const fb = feedbackRef.current;
      const wave = fb.waveforms[deck];
      const track = fb.track[deck];
      const isPlaying = fb.play[deck];
      const isSynced = fb.sync[deck];
      const bpm = fb.bpm[deck];
      const accent = deck === 1 ? '#22d3ee' : '#a78bfa';
      const accentDim = deck === 1 ? 'rgba(34, 211, 238, 0.32)' : 'rgba(167, 139, 250, 0.32)';
      const accentSoft = deck === 1 ? 'rgba(34, 211, 238, 0.14)' : 'rgba(167, 139, 250, 0.14)';

      // Smooth playhead prediction anchored to MIDI CC 118/119
      const rawPos = fb.position[deck] ?? 0;
      const duration = wave?.durationSeconds ?? 0;

      if (Math.abs(rawPos - lastSyncPosRef.current[deck]) > 0.0001) {
        const diff = Math.abs(rawPos - smoothPosRef.current[deck]);
        // Re-snap immediately on seek/cue/loop jump (> 2.5% jump), otherwise gently correct drift
        if (diff > 0.025 || !isPlaying || duration <= 0) {
          smoothPosRef.current[deck] = rawPos;
        } else {
          smoothPosRef.current[deck] += (rawPos - smoothPosRef.current[deck]) * 0.22;
        }
        lastSyncPosRef.current[deck] = rawPos;
      } else if (isPlaying && duration > 0) {
        // Compute live pitch-adjusted playback rate
        const pitchVal = fb.controlValues[deck === 1 ? 'd1-pitch' : 'd2-pitch'] ?? 64;
        const pitchPct = ((pitchVal - 64) / 63) * (fb.pitchRange || 50);
        const rate = Math.max(0.1, 1 + pitchPct / 100);
        smoothPosRef.current[deck] = Math.min(1, smoothPosRef.current[deck] + (dt * rate) / duration);
      }

      const pos = Math.max(0, Math.min(1, smoothPosRef.current[deck]));

      // Update text labels without triggering React re-renders
      if (titleEl) {
        const displayTitle = track?.title || wave?.title || `Deck ${deck} — Empty`;
        if (titleEl.textContent !== displayTitle) titleEl.textContent = displayTitle;
      }
      if (metaEl) {
        const bpmStr = bpm ? `${bpm.toFixed(2)} BPM` : '--.-- BPM';
        const artistStr = track?.artist ? `${track.artist} · ` : '';
        const text = `${artistStr}${bpmStr}`;
        if (metaEl.textContent !== text) metaEl.textContent = text;
      }
      if (timeEl) {
        const elapsed = duration * pos;
        const remain = Math.max(0, duration - elapsed);
        const text = duration > 0 ? `${formatTime(elapsed)}  /  -${formatTime(remain)}` : '--:--  /  --:--';
        if (timeEl.textContent !== text) timeEl.textContent = text;
      }
      if (playEl) {
        playEl.dataset.active = isPlaying ? '1' : '0';
      }
      if (syncEl) {
        syncEl.dataset.active = isSynced ? '1' : '0';
      }

      // Draw Zoomed Scrolling Waveform
      if (zoomCanvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const rect = zoomCanvas.getBoundingClientRect();
        const w = Math.max(10, Math.round(rect.width * dpr));
        const h = Math.max(10, Math.round(rect.height * dpr));
        if (zoomCanvas.width !== w || zoomCanvas.height !== h) {
          zoomCanvas.width = w;
          zoomCanvas.height = h;
        }
        const ctx = zoomCanvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, w, h);
          const midY = h * 0.5;

          // Center baseline
          ctx.fillStyle = 'rgba(255,255,255,0.06)';
          ctx.fillRect(0, midY - 0.5 * dpr, w, 1 * dpr);

          if (wave && wave.peaks.length > 0 && wave.durationSeconds > 0) {
            // Show ~18 seconds window centered on playhead
            const windowSec = 18;
            const windowFrac = Math.min(1, windowSec / wave.durationSeconds);
            const startFrac = pos - windowFrac / 2;
            const endFrac = pos + windowFrac / 2;

            // Beat grid vertical ticks
            if (bpm && bpm > 40) {
              const secPerBeat = 60 / bpm;
              const startSec = Math.max(0, startFrac * wave.durationSeconds);
              const endSec = Math.min(wave.durationSeconds, endFrac * wave.durationSeconds);
              const firstBeat = Math.floor(startSec / secPerBeat);
              const lastBeat = Math.ceil(endSec / secPerBeat);

              for (let b = firstBeat; b <= lastBeat; b++) {
                const beatSec = b * secPerBeat;
                const beatFrac = beatSec / wave.durationSeconds;
                const x = ((beatFrac - startFrac) / windowFrac) * w;
                if (x < 0 || x > w) continue;
                const isBar = b % 4 === 0;
                ctx.fillStyle = isBar ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.06)';
                ctx.fillRect(x, isBar ? 0 : h * 0.14, isBar ? 1.2 * dpr : 1 * dpr, isBar ? h : h * 0.72);
              }
            }

            // Draw real waveform bars
            const barStep = Math.max(2 * dpr, Math.round(3.5 * dpr));
            const barW = Math.max(1.2 * dpr, barStep - 1.2 * dpr);
            const peaks = wave.peaks;
            const n = peaks.length;

            for (let x = 0; x < w; x += barStep) {
              const frac = startFrac + (x / w) * windowFrac;
              if (frac < 0 || frac > 1) continue;

              const idxF = frac * (n - 1);
              const i0 = Math.floor(idxF);
              const i1 = Math.min(n - 1, i0 + 1);
              const t = idxF - i0;
              const peak = (peaks[i0] * (1 - t) + peaks[i1] * t) / 255;

              const barH = Math.max(2 * dpr, peak * h * 0.44);
              const isPast = frac < pos;
              ctx.fillStyle = isPast ? accentDim : accent;
              ctx.fillRect(x, midY - barH, barW, barH * 2);
            }
          } else {
            // Subtle empty state label
            ctx.fillStyle = 'rgba(255,255,255,0.22)';
            ctx.font = `${Math.round(12 * dpr)}px ui-monospace, SFMono-Regular, monospace`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(
              track?.title ? 'Analyzing track waveform...' : `Load a song on Deck ${deck} in VirtualDJ`,
              w / 2,
              midY
            );
          }

          // Center crisp playhead needle
          const centerX = w * 0.5;
          ctx.fillStyle = accentSoft;
          ctx.fillRect(centerX - 6 * dpr, 0, 12 * dpr, h);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(centerX - 1 * dpr, 0, 2 * dpr, h);
        }
      }

      // Draw Full-Song Overview Waveform
      if (overCanvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const rect = overCanvas.getBoundingClientRect();
        const w = Math.max(10, Math.round(rect.width * dpr));
        const h = Math.max(10, Math.round(rect.height * dpr));
        if (overCanvas.width !== w || overCanvas.height !== h) {
          overCanvas.width = w;
          overCanvas.height = h;
        }
        const ctx = overCanvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, w, h);
          const midY = h * 0.5;

          if (wave && wave.peaks.length > 0) {
            const peaks = wave.peaks;
            const n = peaks.length;
            const barStep = Math.max(1 * dpr, w / 260);
            for (let x = 0; x < w; x += barStep) {
              const frac = x / w;
              const idx = Math.min(n - 1, Math.floor(frac * n));
              const peak = peaks[idx] / 255;
              const barH = Math.max(1 * dpr, peak * h * 0.42);
              ctx.fillStyle = frac < pos ? accentDim : accent;
              ctx.fillRect(x, midY - barH, Math.max(1 * dpr, barStep * 0.72), barH * 2);
            }
          } else {
            ctx.fillStyle = 'rgba(255,255,255,0.06)';
            ctx.fillRect(0, midY - 0.5 * dpr, w, 1 * dpr);
          }

          // Overview playhead line
          const px = pos * w;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(px - 1 * dpr, 0, 2 * dpr, h);
        }
      }
    };

    const loop = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;

      drawDeck(
        1,
        dt,
        zoomCanvas1Ref.current,
        overCanvas1Ref.current,
        title1Ref.current,
        meta1Ref.current,
        time1Ref.current,
        playBtn1Ref.current,
        syncBtn1Ref.current
      );
      drawDeck(
        2,
        dt,
        zoomCanvas2Ref.current,
        overCanvas2Ref.current,
        title2Ref.current,
        meta2Ref.current,
        time2Ref.current,
        playBtn2Ref.current,
        syncBtn2Ref.current
      );

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [feedbackRef]);

  const pulseNote = (note: number) => {
    sendNoteOn(1, note, 127);
    window.setTimeout(() => sendNoteOff(1, note, 0), 90);
  };

  const renderDeckLane = (deck: 1 | 2) => {
    const isCyan = deck === 1;
    const playNote = isCyan ? 11 : 21;
    const cueNote = isCyan ? 12 : 22;
    const syncNote = isCyan ? 13 : 23;

    return (
      <section
        className={`relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border bg-[#06070a] ${
          isCyan ? 'border-cyan-500/20' : 'border-violet-500/20'
        } ${isPhoneMode ? 'p-2' : 'p-3.5'}`}
      >
        {/* Deck Header Row */}
        <div className="mb-2 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className={`shrink-0 rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${
                isCyan ? 'bg-cyan-500/15 text-cyan-300' : 'bg-violet-500/15 text-violet-300'
              }`}
            >
              Deck {deck}
            </span>
            <div className="min-w-0">
              <div
                ref={isCyan ? title1Ref : title2Ref}
                className={`truncate font-semibold tracking-tight text-white ${
                  isPhoneMode ? 'text-xs' : 'text-sm'
                }`}
              >
                Deck {deck} — Empty
              </div>
              <div
                ref={isCyan ? meta1Ref : meta2Ref}
                className="truncate font-mono text-[10px] text-zinc-400"
              >
                --.-- BPM
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <div
              ref={isCyan ? time1Ref : time2Ref}
              className="hidden font-mono text-[11px] tabular-nums text-zinc-300 sm:block"
            >
              --:-- / --:--
            </div>

            <button
              ref={isCyan ? playBtn1Ref : playBtn2Ref}
              type="button"
              onClick={() => pulseNote(playNote)}
              data-active="0"
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-zinc-300 transition hover:bg-white/[0.1] data-[active=1]:border-emerald-400/60 data-[active=1]:bg-emerald-500/20 data-[active=1]:text-emerald-300"
              title={`Play / Pause Deck ${deck}`}
            >
              <Play className="h-3.5 w-3.5 fill-current" />
            </button>
            <button
              type="button"
              onClick={() => pulseNote(cueNote)}
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-zinc-300 transition hover:border-amber-400/50 hover:bg-amber-500/20 hover:text-amber-300"
              title={`Cue Deck ${deck}`}
            >
              <SkipBack className="h-3.5 w-3.5" />
            </button>
            <button
              ref={isCyan ? syncBtn1Ref : syncBtn2Ref}
              type="button"
              onClick={() => pulseNote(syncNote)}
              data-active="0"
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-zinc-300 transition hover:bg-white/[0.1] data-[active=1]:border-cyan-400/60 data-[active=1]:bg-cyan-500/20 data-[active=1]:text-cyan-200"
              title={`Sync Deck ${deck}`}
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Zoomed Scrolling Real Waveform */}
        <div className="relative min-h-0 flex-1 overflow-hidden rounded-xl border border-white/[0.06] bg-black/70">
          <canvas
            ref={isCyan ? zoomCanvas1Ref : zoomCanvas2Ref}
            className="h-full w-full"
          />
        </div>

        {/* Full-Track Overview Waveform */}
        <div
          className={`mt-2 shrink-0 overflow-hidden rounded-lg border border-white/[0.06] bg-black/60 ${
            isPhoneMode ? 'h-7' : 'h-10'
          }`}
        >
          <canvas
            ref={isCyan ? overCanvas1Ref : overCanvas2Ref}
            className="h-full w-full"
          />
        </div>
      </section>
    );
  };

  return (
    <div
      className={`flex h-full min-h-0 w-full flex-col ${
        isPhoneMode ? 'gap-2 px-1 py-0.5' : 'gap-3 px-6 py-2'
      }`}
    >
      {renderDeckLane(1)}
      {renderDeckLane(2)}
    </div>
  );
}
