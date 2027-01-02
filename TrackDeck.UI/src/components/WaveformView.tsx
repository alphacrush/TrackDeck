import { Play, RefreshCw, SkipBack } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { DeckFeedbackState } from '../types/trackdeck';

interface WaveformViewProps {
  feedbackRef: React.MutableRefObject<DeckFeedbackState>;
  isPhoneMode?: boolean;
  sendNoteOn: (channel: number, note: number, velocity?: number) => boolean;
  sendNoteOff: (channel: number, note: number, velocity?: number) => boolean;
  sendCC: (channel: number, controller: number, value: number) => boolean;
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function drawBandSilhouette(
  ctx: CanvasRenderingContext2D,
  arr: number[],
  startFrac: number,
  windowFrac: number,
  w: number,
  h: number,
  maxAmpFrac: number,
  fillStyle: string,
  pixelStep: number
) {
  const n = arr.length;
  if (n < 2) return;

  const midY = h * 0.5;
  const maxHalfH = h * maxAmpFrac;

  const ptsX: number[] = [];
  const ptsH: number[] = [];

  for (let x = 0; x <= w; x += pixelStep) {
    const frac = startFrac + (x / w) * windowFrac;
    if (frac < 0 || frac > 1) {
      ptsX.push(x);
      ptsH.push(0);
      continue;
    }
    const idxF = frac * (n - 1);
    const i0 = Math.floor(idxF);
    const i1 = Math.min(n - 1, i0 + 1);
    const t = idxF - i0;
    const val = (arr[i0] * (1 - t) + arr[i1] * t) / 255;
    ptsX.push(x);
    ptsH.push(Math.max(0.5, val * maxHalfH));
  }

  if (ptsX.length < 2) return;

  ctx.beginPath();
  // Top half left -> right
  ctx.moveTo(ptsX[0], midY - ptsH[0]);
  for (let i = 1; i < ptsX.length; i++) {
    ctx.lineTo(ptsX[i], midY - ptsH[i]);
  }
  // Bottom half right -> left
  for (let i = ptsX.length - 1; i >= 0; i--) {
    ctx.lineTo(ptsX[i], midY + ptsH[i]);
  }
  ctx.closePath();
  ctx.fillStyle = fillStyle;
  ctx.fill();
}

export function WaveformView({
  feedbackRef,
  isPhoneMode = false,
  sendNoteOn,
  sendNoteOff,
  sendCC,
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
  const scrubRef = useRef<{
    deck: 1 | 2 | null;
    pointerId: number | null;
    lastX: number;
    accum: number;
  }>({ deck: null, pointerId: null, lastX: 0, accum: 0 });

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

      // VirtualDJ-style 3-band palette matching TrackDeck cyan (D1) / violet (D2)
      const bassColor = deck === 1 ? '#084b62' : '#3d1c61';
      const midColor = deck === 1 ? '#0ea5e9' : '#9366f5';
      const highColor = deck === 1 ? '#d6f7ff' : '#f5d0fe';
      const squareColor = deck === 1 ? '#22d3ee' : '#c084fc';

      // Smooth playhead prediction anchored to MIDI CC 118/119
      const rawPos = fb.position[deck] ?? 0;
      const duration = wave?.durationSeconds ?? 0;

      if (Math.abs(rawPos - lastSyncPosRef.current[deck]) > 0.0001) {
        const diff = Math.abs(rawPos - smoothPosRef.current[deck]);
        if (diff > 0.025 || !isPlaying || duration <= 0 || scrubRef.current.deck === deck) {
          smoothPosRef.current[deck] = rawPos;
        } else {
          smoothPosRef.current[deck] += (rawPos - smoothPosRef.current[deck]) * 0.25;
        }
        lastSyncPosRef.current[deck] = rawPos;
      } else if (isPlaying && duration > 0 && scrubRef.current.deck !== deck) {
        const pitchVal = fb.controlValues[deck === 1 ? 'd1-pitch' : 'd2-pitch'] ?? 64;
        const pitchPct = ((pitchVal - 64) / 63) * (fb.pitchRange || 50);
        const rate = Math.max(0.1, 1 + pitchPct / 100);
        smoothPosRef.current[deck] = Math.min(1, smoothPosRef.current[deck] + (dt * rate) / duration);
      }

      const pos = Math.max(0, Math.min(1, smoothPosRef.current[deck]));

      // Direct DOM updates (zero React re-renders)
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
      if (playEl) playEl.dataset.active = isPlaying ? '1' : '0';
      if (syncEl) syncEl.dataset.active = isSynced ? '1' : '0';

      // Draw Zoomed 3-Band Continuous Scrolling Waveform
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

          if (wave && wave.peaks.length > 0 && wave.durationSeconds > 0) {
            // Crisp ~14 second scrolling window like VirtualDJ
            const windowSec = isPhoneMode ? 10 : 14;
            const windowFrac = Math.min(1, windowSec / wave.durationSeconds);
            const startFrac = pos - windowFrac / 2;
            const endFrac = pos + windowFrac / 2;

            const lowArr = wave.low && wave.low.length > 1 ? wave.low : wave.peaks;
            const midArr = wave.mid && wave.mid.length > 1 ? wave.mid : wave.peaks;
            const highArr = wave.high && wave.high.length > 1 ? wave.high : [];
            const pxStep = Math.max(1.5 * dpr, 2);

            // 1. Subtle dimmed past tint overlay
            // 2. Layered 3-band continuous waveform silhouettes (Bass -> Mid -> High)
            drawBandSilhouette(ctx, lowArr, startFrac, windowFrac, w, h, 0.41, bassColor, pxStep);
            drawBandSilhouette(ctx, midArr, startFrac, windowFrac, w, h, 0.34, midColor, pxStep);
            if (highArr.length > 1) {
              drawBandSilhouette(ctx, highArr, startFrac, windowFrac, w, h, 0.25, highColor, pxStep);
            }

            // Soft darkened veil over already-played side (left of playhead) so upcoming beats pop
            ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
            ctx.fillRect(0, 0, w * 0.5, h);

            // Beat grid lines & colored downbeat squares (matching VirtualDJ)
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
                ctx.fillStyle = isBar ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.08)';
                ctx.fillRect(x, 0, isBar ? 1.2 * dpr : 1 * dpr, h);

                if (isBar) {
                  const sq = 5.5 * dpr;
                  const sqY = deck === 1 ? h - sq - 2 * dpr : 2 * dpr;
                  ctx.fillStyle = squareColor;
                  ctx.fillRect(x - sq / 2, sqY, sq, sq);
                }
              }
            }
          } else {
            ctx.fillStyle = 'rgba(255,255,255,0.06)';
            ctx.fillRect(0, midY - 0.5 * dpr, w, 1 * dpr);
            ctx.fillStyle = 'rgba(255,255,255,0.26)';
            ctx.font = `${Math.round(12 * dpr)}px ui-monospace, SFMono-Regular, monospace`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(
              track?.title ? 'Analyzing 3-band HD waveform...' : `Load a song on Deck ${deck} in VirtualDJ`,
              w / 2,
              midY
            );
          }

          // Center crisp playhead needle + tiny marker triangle
          const cx = w * 0.5;
          ctx.fillStyle = 'rgba(255,255,255,0.12)';
          ctx.fillRect(cx - 4 * dpr, 0, 8 * dpr, h);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(cx - 1.2 * dpr, 0, 2.4 * dpr, h);
        }
      }

      // Draw Full-Song 3-Band Overview Waveform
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
            const lowArr = wave.low && wave.low.length > 1 ? wave.low : wave.peaks;
            const midArr = wave.mid && wave.mid.length > 1 ? wave.mid : wave.peaks;
            const step = Math.max(1.5 * dpr, 2);
            drawBandSilhouette(ctx, lowArr, 0, 1, w, h, 0.44, bassColor, step);
            drawBandSilhouette(ctx, midArr, 0, 1, w, h, 0.32, midColor, step);

            // Played veil
            ctx.fillStyle = 'rgba(0,0,0,0.34)';
            ctx.fillRect(0, 0, pos * w, h);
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
  }, [feedbackRef, isPhoneMode]);

  const pulseNote = (note: number) => {
    sendNoteOn(1, note, 127);
    window.setTimeout(() => sendNoteOff(1, note, 0), 90);
  };

  // Interactive swipe/drag on the zoomed waveform scrubs/controls the deck in VirtualDJ!
  const onWavePointerDown = (deck: 1 | 2, e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    scrubRef.current = {
      deck,
      pointerId: e.pointerId,
      lastX: e.clientX,
      accum: 0,
    };
    sendNoteOn(1, deck === 1 ? 10 : 20, 127);
  };

  const onWavePointerMove = (deck: 1 | 2, e: React.PointerEvent<HTMLDivElement>) => {
    const s = scrubRef.current;
    if (s.deck !== deck || s.pointerId !== e.pointerId) return;
    e.stopPropagation();

    const dx = e.clientX - s.lastX;
    s.lastX = e.clientX;
    // Dragging wave LEFT moves song FORWARD (+); dragging RIGHT rewinds (-)
    s.accum += -dx * 0.28;

    const wholeSteps = Math.trunc(s.accum);
    if (wholeSteps !== 0) {
      s.accum -= wholeSteps;
      const clamped = Math.max(-16, Math.min(16, wholeSteps));
      sendCC(1, deck === 1 ? 10 : 20, 64 + clamped);

      // Instant local visual playhead shift so scrubbing feels buttery tight
      const wave = feedbackRef.current.waveforms[deck];
      if (wave && wave.durationSeconds > 0) {
        const deltaSec = (clamped / 128) * 1.8;
        smoothPosRef.current[deck] = Math.max(
          0,
          Math.min(1, smoothPosRef.current[deck] + deltaSec / wave.durationSeconds)
        );
      }
    }
  };

  const onWavePointerUp = (deck: 1 | 2, e: React.PointerEvent<HTMLDivElement>) => {
    const s = scrubRef.current;
    if (s.deck !== deck || s.pointerId !== e.pointerId) return;
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    sendNoteOff(1, deck === 1 ? 10 : 20, 0);
    scrubRef.current = { deck: null, pointerId: null, lastX: 0, accum: 0 };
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
        } ${isPhoneMode ? 'p-2' : 'p-3'}`}
      >
        {/* Deck Header Row */}
        <div className="mb-1.5 flex items-center justify-between gap-3">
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

        {/* Interactive Zoomed 3-Band Waveform (Drag/Swipe to Scratch & Control!) */}
        <div
          className="relative min-h-0 flex-1 cursor-grab touch-none overflow-hidden rounded-xl border border-white/[0.07] bg-[#080a0d] active:cursor-grabbing"
          onPointerDown={(e) => onWavePointerDown(deck, e)}
          onPointerMove={(e) => onWavePointerMove(deck, e)}
          onPointerUp={(e) => onWavePointerUp(deck, e)}
          onPointerCancel={(e) => onWavePointerUp(deck, e)}
          title={`Drag or swipe to scratch / beatmatch Deck ${deck}`}
        >
          <canvas
            ref={isCyan ? zoomCanvas1Ref : zoomCanvas2Ref}
            className="pointer-events-none h-full w-full"
          />
        </div>

        {/* Full-Track 3-Band Overview Waveform */}
        <div
          className={`mt-1.5 shrink-0 overflow-hidden rounded-lg border border-white/[0.06] bg-black/70 ${
            isPhoneMode ? 'h-6' : 'h-9'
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
        isPhoneMode ? 'gap-1.5 px-7 py-0.5' : 'gap-2.5 px-9 py-1.5'
      }`}
    >
      {renderDeckLane(1)}
      {renderDeckLane(2)}
    </div>
  );
}
