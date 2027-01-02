import { Minus, Play, Plus, RefreshCw, SkipBack } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { DeckFeedbackState, SensitivitySettings, TouchContact } from '../types/trackdeck';

interface WaveformViewProps {
  feedbackRef: React.MutableRefObject<DeckFeedbackState>;
  sensitivityRef: React.MutableRefObject<SensitivitySettings>;
  contactsRef?: React.MutableRefObject<TouchContact[]>;
  isLockedRef?: React.MutableRefObject<boolean>;
  subscribeTouch?: (listener: (contacts: TouchContact[]) => void) => () => void;
  isActive?: boolean;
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
  arr: Uint8Array,
  startFrac: number,
  windowFrac: number,
  w: number,
  h: number,
  maxAmpFrac: number,
  fillStyle: string,
  gateThreshold = 0,
  exponent = 1
) {
  const n = arr.length;
  if (n < 2) return;

  const midY = h * 0.5;
  const maxHalfH = h * maxAmpFrac;
  const nMinus1 = n - 1;

  const rawStart = Math.max(0, Math.floor(startFrac * nMinus1) - 1);
  const rawEnd = Math.min(nMinus1, Math.ceil((startFrac + windowFrac) * nMinus1) + 1);
  const visibleCount = rawEnd - rawStart + 1;
  if (visibleCount < 2) return;

  // Lock bucketStep to a power of 2 and align iStart to a FIXED multiple of bucketStep!
  // This mathematically GUARANTEES zero even/odd strobe flickering at EVERY zoom (1.5s -> FULL).
  const targetCols = Math.max(180, w * 0.55);
  let bucketStep = 1;
  while (visibleCount / bucketStep > targetCols && bucketStep < 64) {
    bucketStep <<= 1;
  }

  const iStart = Math.floor(rawStart / bucketStep) * bucketStep;
  const iEnd = Math.min(nMinus1, Math.ceil(rawEnd / bucketStep) * bucketStep);
  const scaleX = w / windowFrac;
  const ampScale = maxHalfH;
  const inv255 = 1 / 255;

  const sampleAmp = (idx: number): number => {
    let peak = arr[idx];
    if (bucketStep > 1) {
      const end = Math.min(n, idx + bucketStep);
      for (let j = idx + 1; j < end; j++) {
        if (arr[j] > peak) peak = arr[j];
      }
    }
    let norm = peak * inv255;
    if (gateThreshold > 0) {
      if (norm <= gateThreshold) return 0;
      norm = (norm - gateThreshold) / (1 - gateThreshold);
    }
    if (exponent !== 1) norm = Math.pow(norm, exponent);
    return norm * ampScale;
  };

  ctx.beginPath();
  // Top contour left -> right (smooth connected silhouette — ZERO rectangular bars!)
  let first = true;
  let lastI = iStart;
  for (let i = iStart; i <= iEnd; i += bucketStep) {
    const x = (i / nMinus1 - startFrac) * scaleX;
    let halfH = sampleAmp(i);
    if (gateThreshold === 0 && halfH < 0.5) halfH = 0.5;
    if (first) {
      ctx.moveTo(x, midY - halfH);
      first = false;
    } else {
      ctx.lineTo(x, midY - halfH);
    }
    lastI = i;
  }
  // Bottom contour right -> left
  for (let i = lastI; i >= iStart; i -= bucketStep) {
    const x = (i / nMinus1 - startFrac) * scaleX;
    let halfH = sampleAmp(i);
    if (gateThreshold === 0 && halfH < 0.5) halfH = 0.5;
    ctx.lineTo(x, midY + halfH);
  }
  ctx.closePath();
  ctx.fillStyle = fillStyle;
  ctx.fill();
}

export function WaveformView({
  feedbackRef,
  sensitivityRef,
  isLockedRef,
  subscribeTouch,
  isActive = false,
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
  const waveUpdatedAtRef = useRef<{ 1: number; 2: number }>({ 1: 0, 2: 0 });
  const resyncAfterRef = useRef<{ 1: number; 2: number }>({ 1: 0, 2: 0 });
  const [windowSec, setWindowSec] = useState<number>(isPhoneMode ? 12 : 16);
  const windowSecRef = useRef<number>(isPhoneMode ? 12 : 16);
  const pinchDistRef = useRef<number | null>(null);
  const activeTouchesRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const isActiveRef = useRef<boolean>(isActive);
  isActiveRef.current = isActive;

  const applyZoom = (next: number) => {
    // Keep continuous float in windowSecRef so slow pinches & small wheel ticks ALWAYS accumulate smoothly!
    const clamped = Math.max(1.5, Math.min(600, next));
    windowSecRef.current = clamped;
    const display = clamped >= 295 ? Math.round(clamped) : Math.round(clamped * 2) / 2;
    setWindowSec((prev) => (prev === display ? prev : display));
  };

  const scrubRef = useRef<{
    deck: 1 | 2 | null;
    pointerId: number | null;
    lastX: number;
    lastTs: number;
    velStepsPerSec: number;
    accum: number;
  }>({ deck: null, pointerId: null, lastX: 0, lastTs: 0, velStepsPerSec: 0, accum: 0 });
  const overScrubRef = useRef<{
    deck: 1 | 2 | null;
    pointerId: number | null;
    lastSentCc: number;
  }>({ deck: null, pointerId: null, lastSentCc: -1 });
  const coastRef = useRef<{
    1: { vel: number; accum: number; active: boolean };
    2: { vel: number; accum: number; active: boolean };
  }>({
    1: { vel: 0, accum: 0, active: false },
    2: { vel: 0, accum: 0, active: false },
  });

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

      // Smooth playhead driven by exact real elapsed time (pitch-adjusted) and phase-locked
      // to VirtualDJ's live CC 118/119 position — NEVER assumes a wrong RPM like 1.8s/rev!
      const rawPos = fb.position[deck] ?? 0;
      const duration = wave?.durationSeconds ?? 0;
      const coast = coastRef.current[deck];
      const isScrubbing = scrubRef.current.deck === deck;

      // Reset position sync cleanly whenever a new song waveform loads
      if (wave && wave.updatedAt !== waveUpdatedAtRef.current[deck]) {
        waveUpdatedAtRef.current[deck] = wave.updatedAt;
        smoothPosRef.current[deck] = rawPos;
        lastSyncPosRef.current[deck] = rawPos;
      }

      // 1. Handle Free Spin waveform inertia (zero-latency 60fps local scroll + MIDI jog ticks!)
      const nowMs = performance.now();
      if (coast.active && !isScrubbing) {
        if (!sensitivityRef.current.freeSpin) {
          coast.active = false;
          coast.vel = 0;
          coast.accum = 0;
          resyncAfterRef.current[deck] = nowMs + 140;
          sendNoteOff(1, deck === 1 ? 10 : 20, 0);
        } else {
          const frameSteps = coast.vel * dt;
          if (duration > 0) {
            const deltaSec = (frameSteps / 128) * 1.8;
            smoothPosRef.current[deck] = Math.max(
              0,
              Math.min(1, smoothPosRef.current[deck] + deltaSec / duration)
            );
          }

          coast.accum += frameSteps;
          const whole = Math.trunc(coast.accum);
          if (whole !== 0) {
            coast.accum -= whole;
            const clamped = Math.max(-24, Math.min(24, whole));
            sendCC(1, deck === 1 ? 10 : 20, 64 + clamped);
          }
          coast.vel *= Math.exp(-1.15 * dt);
          if (Math.abs(coast.vel) < 3) {
            coast.active = false;
            coast.vel = 0;
            coast.accum = 0;
            resyncAfterRef.current[deck] = nowMs + 160;
            sendNoteOff(1, deck === 1 ? 10 : 20, 0);
          }
        }
      }

      const ignoreFeedback = isScrubbing || coast.active || nowMs < resyncAfterRef.current[deck];
      const isOverScrubbing = overScrubRef.current.deck === deck;

      // 2. Exact wall-clock playback rate (live BPM / base BPM, or pitch slider fallback)
      if (isPlaying && duration > 0 && !isScrubbing && !coast.active && !isOverScrubbing) {
        const baseBpm = track?.bpm;
        const liveBpm = fb.bpm[deck];
        let rate = 1;
        if (baseBpm && liveBpm && baseBpm > 40 && liveBpm > 40) {
          rate = Math.max(0.1, Math.min(2.5, liveBpm / baseBpm));
        } else {
          const pitchVal = fb.controlValues[deck === 1 ? 'd1-pitch' : 'd2-pitch'] ?? 64;
          const pitchPct = ((pitchVal - 64) / 63) * (fb.pitchRange || 50);
          rate = Math.max(0.1, Math.min(2.5, 1 + pitchPct / 100));
        }
        smoothPosRef.current[deck] = Math.min(1, smoothPosRef.current[deck] + (dt * rate) / duration);
      }

      // 3. Phase-lock to VirtualDJ CC 118/119 whenever a real step transition arrives.
      // Never twitch backwards during normal forward playback (eliminates "go and come again" jitter).
      if (Math.abs(rawPos - lastSyncPosRef.current[deck]) > 0.0001) {
        const isStepForward = rawPos > lastSyncPosRef.current[deck] && rawPos - lastSyncPosRef.current[deck] < 0.02;
        const vdjTruePos = isStepForward ? Math.max(0, rawPos - 0.5 / 127) : rawPos;
        const err = vdjTruePos - smoothPosRef.current[deck];
        if (!ignoreFeedback && !isOverScrubbing) {
          if (Math.abs(err) > 0.045 || lastSyncPosRef.current[deck] === 0 || duration <= 0) {
            smoothPosRef.current[deck] = vdjTruePos;
          } else if (err > 0) {
            smoothPosRef.current[deck] += err * 0.12;
          } else if (!isPlaying) {
            smoothPosRef.current[deck] += err * 0.18;
          }
          // When playing forward and slightly ahead by <4.5%, let real time catch up smoothly instead of jumping backwards!
        }
        lastSyncPosRef.current[deck] = rawPos;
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

      // Draw Zoomed 3-Band Continuous Scrolling Waveform (zero-alloc fast path)
      if (zoomCanvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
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

          if (wave && wave.low.length > 0 && wave.durationSeconds > 0) {
            // User-controllable zoom window (1.5s VirtualDJ max zoom -> full song overview)
            const currentZoomSec = windowSecRef.current;
            const windowFrac =
              currentZoomSec >= wave.durationSeconds
                ? 1
                : Math.max(0.004, currentZoomSec / wave.durationSeconds);
            const startFrac = windowFrac >= 1 ? 0 : pos - windowFrac / 2;
            const endFrac = windowFrac >= 1 ? 1 : pos + windowFrac / 2;

            const lowArr = wave.low;
            const midArr = wave.mid.length > 1 ? wave.mid : wave.low;
            const highArr = wave.high;
            // 1. Layered Bass -> Mid -> High smooth silhouettes (power-of-2 bucket-locked => ZERO flicker!)
            drawBandSilhouette(ctx, lowArr, startFrac, windowFrac, w, h, 0.41, bassColor);
            drawBandSilhouette(ctx, midArr, startFrac, windowFrac, w, h, 0.33, midColor);
            if (highArr.length > 1) {
              drawBandSilhouette(ctx, highArr, startFrac, windowFrac, w, h, 0.29, highColor, 0.38, 1.45);
            }

            // Soft darkened veil over already-played side (left of playhead) so upcoming beats pop
            ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
            ctx.fillRect(0, 0, w * 0.5, h);

            // Beat grid lines & colored downbeat squares anchored to detected firstBeatSec!
            if (bpm && bpm > 40 && windowSecRef.current <= 140) {
              const secPerBeat = 60 / bpm;
              const phase = wave.firstBeatSec || 0;
              const startSec = Math.max(0, startFrac * wave.durationSeconds);
              const endSec = Math.min(wave.durationSeconds, endFrac * wave.durationSeconds);
              const firstBeat = Math.floor((startSec - phase) / secPerBeat);
              const lastBeat = Math.ceil((endSec - phase) / secPerBeat);
              const showSingleBeats = windowSecRef.current <= 40;

              for (let b = firstBeat; b <= lastBeat; b++) {
                const isBar = ((b % 4) + 4) % 4 === 0;
                if (!isBar && !showSingleBeats) continue;

                const beatSec = phase + b * secPerBeat;
                if (beatSec < 0 || beatSec > wave.durationSeconds) continue;
                const beatFrac = beatSec / wave.durationSeconds;
                const x = ((beatFrac - startFrac) / windowFrac) * w;
                if (x < 0 || x > w) continue;

                ctx.fillStyle = isBar ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.08)';
                ctx.fillRect(x, 0, isBar ? 1.2 * dpr : 1 * dpr, h);

                if (isBar && windowSecRef.current <= 90) {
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

          // Playhead needle (tracks actual pos when fully zoomed out, centered when scrolling)
          const showFull =
            wave && wave.durationSeconds > 0 && windowSecRef.current >= wave.durationSeconds;
          const cx = showFull ? pos * w : w * 0.5;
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

          if (wave && wave.low.length > 0) {
            const lowArr = wave.low;
            const midArr = wave.mid.length > 1 ? wave.mid : wave.low;
            drawBandSilhouette(ctx, lowArr, 0, 1, w, h, 0.44, bassColor);
            drawBandSilhouette(ctx, midArr, 0, 1, w, h, 0.32, midColor);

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
  }, [feedbackRef, sensitivityRef, isPhoneMode, sendCC, sendNoteOff]);

  // Windows Precision Touchpad control directly on the Waveforms page (when Trackpad is Locked!):
  // - 1 finger top half  -> scrub / scratch Deck 1 waveform (with Free Spin inertia!)
  // - 1 finger bottom half -> scrub / scratch Deck 2 waveform (with Free Spin inertia!)
  // - 2-finger pinch/spread -> zoom both waveforms in / out (1.5s <-> FULL)
  useEffect(() => {
    if (isPhoneMode || !subscribeTouch || !isLockedRef) return;

    let activeDeck: 1 | 2 | null = null;
    let activeId: number | null = null;
    let lastX = 0;
    let lastTs = 0;
    let velStepsPerSec = 0;
    let accum = 0;
    let lastPinchDist: number | null = null;

    const releaseDeck = () => {
      if (activeDeck === null) return;
      const d = activeDeck;
      const relVel = velStepsPerSec;
      activeDeck = null;
      activeId = null;
      accum = 0;
      velStepsPerSec = 0;
      scrubRef.current = { deck: null, pointerId: null, lastX: 0, lastTs: 0, velStepsPerSec: 0, accum: 0 };

      if (sensitivityRef.current.freeSpin && Math.abs(relVel) >= 6) {
        coastRef.current[d] = {
          vel: Math.max(-680, Math.min(680, relVel * 1.25)),
          accum: 0,
          active: true,
        };
      } else {
        resyncAfterRef.current[d] = performance.now() + 140;
        sendNoteOff(1, d === 1 ? 10 : 20, 0);
      }
    };

    return subscribeTouch((contacts) => {
      if (!isLockedRef.current || !isActiveRef.current) {
        releaseDeck();
        lastPinchDist = null;
        return;
      }

      // 2-finger pinch-to-zoom on touchpad
      if (contacts.length === 2) {
        releaseDeck();
        const dist = Math.hypot(contacts[1].x - contacts[0].x, contacts[1].y - contacts[0].y);
        if (lastPinchDist !== null && dist > 0.03 && lastPinchDist > 0.03) {
          const deltaDist = dist - lastPinchDist;
          if (Math.abs(deltaDist) > 0.001) {
            const ratio = Math.pow(lastPinchDist / dist, 1.35);
            applyZoom(windowSecRef.current * ratio);
            lastPinchDist = dist;
          }
        } else {
          lastPinchDist = dist;
        }
        return;
      }
      lastPinchDist = null;

      if (contacts.length === 0) {
        releaseDeck();
        return;
      }

      // 1-finger scrub (top half = Deck 1, bottom half = Deck 2)
      const c = activeId !== null ? contacts.find((p) => p.contactId === activeId) ?? contacts[0] : contacts[0];
      const now = performance.now();

      if (activeDeck === null || activeId !== c.contactId) {
        releaseDeck();
        const d: 1 | 2 = c.y < 0.5 ? 1 : 2;
        activeDeck = d;
        activeId = c.contactId;
        lastX = c.x;
        lastTs = now;
        velStepsPerSec = 0;
        accum = 0;
        coastRef.current[d] = { vel: 0, accum: 0, active: false };
        scrubRef.current = { deck: d, pointerId: -999, lastX: 0, lastTs: now, velStepsPerSec: 0, accum: 0 };
        sendNoteOn(1, d === 1 ? 10 : 20, 127);
        return;
      }

      const dtSec = Math.max(0.004, (now - lastTs) / 1000);
      const dxNorm = c.x - lastX;
      lastX = c.x;
      lastTs = now;

      // Convert normalized touchpad width (0..1) into responsive vinyl steps
      const deltaStepsF = -dxNorm * 520;
      const instVel = deltaStepsF / dtSec;
      velStepsPerSec = velStepsPerSec * 0.4 + instVel * 0.6;
      accum += deltaStepsF;

      const wave = feedbackRef.current.waveforms[activeDeck];
      if (wave && wave.durationSeconds > 0) {
        const deltaSec = (deltaStepsF / 128) * 1.8;
        smoothPosRef.current[activeDeck] = Math.max(
          0,
          Math.min(1, smoothPosRef.current[activeDeck] + deltaSec / wave.durationSeconds)
        );
      }

      const whole = Math.trunc(accum);
      if (whole !== 0) {
        accum -= whole;
        const clamped = Math.max(-24, Math.min(24, whole));
        sendCC(1, activeDeck === 1 ? 10 : 20, 64 + clamped);
      }
    });
  }, [isPhoneMode, subscribeTouch, isLockedRef, feedbackRef, sensitivityRef, sendCC, sendNoteOn, sendNoteOff]);

  const pulseNote = (note: number) => {
    sendNoteOn(1, note, 127);
    window.setTimeout(() => sendNoteOff(1, note, 0), 90);
  };

  // Interactive swipe/drag on the zoomed waveform scrubs/controls the deck in VirtualDJ,
  // and 2-finger pinch or mouse wheel zooms both waveforms in/out smoothly!
  const onWaveWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const factor = e.deltaY > 0 ? 1.25 : 0.8;
    applyZoom(windowSecRef.current * factor);
  };

  const onWavePointerDown = (deck: 1 | 2, e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // If 2 fingers are down, start pinch-to-zoom instead of scrubbing
    if (activeTouchesRef.current.size === 2) {
      const pts = Array.from(activeTouchesRef.current.values());
      pinchDistRef.current = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      scrubRef.current = { deck: null, pointerId: null, lastX: 0, lastTs: 0, velStepsPerSec: 0, accum: 0 };
      sendNoteOff(1, deck === 1 ? 10 : 20, 0);
      return;
    }

    // Cancel any ongoing coast on touch
    coastRef.current[deck] = { vel: 0, accum: 0, active: false };
    scrubRef.current = {
      deck,
      pointerId: e.pointerId,
      lastX: e.clientX,
      lastTs: performance.now(),
      velStepsPerSec: 0,
      accum: 0,
    };
    sendNoteOn(1, deck === 1 ? 10 : 20, 127);
  };

  const onWavePointerMove = (deck: 1 | 2, e: React.PointerEvent<HTMLDivElement>) => {
    if (activeTouchesRef.current.has(e.pointerId)) {
      activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // Handle 2-finger pinch-to-zoom
    if (activeTouchesRef.current.size === 2 && pinchDistRef.current !== null) {
      e.stopPropagation();
      const pts = Array.from(activeTouchesRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (dist > 10 && pinchDistRef.current > 10) {
        const ratio = pinchDistRef.current / dist;
        applyZoom(windowSecRef.current * ratio);
        pinchDistRef.current = dist;
      }
      return;
    }

    const s = scrubRef.current;
    if (s.deck !== deck || s.pointerId !== e.pointerId) return;
    e.stopPropagation();

    const now = performance.now();
    const dtSec = Math.max(0.004, (now - s.lastTs) / 1000);
    const dx = e.clientX - s.lastX;
    s.lastX = e.clientX;
    s.lastTs = now;

    // Zero-latency local visual movement + fast vinyl step scaling
    const deltaStepsF = -dx * 0.85;
    const instVel = deltaStepsF / dtSec;
    s.velStepsPerSec = s.velStepsPerSec * 0.4 + instVel * 0.6;
    s.accum += deltaStepsF;

    // Move waveform pixels immediately under the finger with zero MIDI round-trip lag!
    const wave = feedbackRef.current.waveforms[deck];
    if (wave && wave.durationSeconds > 0) {
      const deltaSec = (deltaStepsF / 128) * 1.8;
      smoothPosRef.current[deck] = Math.max(
        0,
        Math.min(1, smoothPosRef.current[deck] + deltaSec / wave.durationSeconds)
      );
    }

    const wholeSteps = Math.trunc(s.accum);
    if (wholeSteps !== 0) {
      s.accum -= wholeSteps;
      const clamped = Math.max(-24, Math.min(24, wholeSteps));
      sendCC(1, deck === 1 ? 10 : 20, 64 + clamped);
    }
  };

  const onWavePointerUp = (deck: 1 | 2, e: React.PointerEvent<HTMLDivElement>) => {
    activeTouchesRef.current.delete(e.pointerId);
    if (activeTouchesRef.current.size < 2) {
      pinchDistRef.current = null;
    }

    const s = scrubRef.current;
    if (s.deck !== deck || s.pointerId !== e.pointerId) return;
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    const releaseVel = s.velStepsPerSec;
    scrubRef.current = { deck: null, pointerId: null, lastX: 0, lastTs: 0, velStepsPerSec: 0, accum: 0 };

    // If Free Spin is ON, glide effortlessly for ~4 seconds whether paused OR playing!
    if (sensitivityRef.current.freeSpin && Math.abs(releaseVel) >= 6) {
      coastRef.current[deck] = {
        vel: Math.max(-680, Math.min(680, releaseVel * 1.25)),
        accum: 0,
        active: true,
      };
    } else {
      resyncAfterRef.current[deck] = performance.now() + 140;
      sendNoteOff(1, deck === 1 ? 10 : 20, 0);
    }
  };

  // Interactive overview waveform seek (click or drag white bar anywhere -> syncs zoomed wave + VirtualDJ!)
  const seekOverview = (deck: 1 | 2, clientX: number, el: HTMLDivElement) => {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    smoothPosRef.current[deck] = frac;
    lastSyncPosRef.current[deck] = frac;
    const ccVal = Math.max(0, Math.min(127, Math.round(frac * 127)));
    if (ccVal !== overScrubRef.current.lastSentCc) {
      overScrubRef.current.lastSentCc = ccVal;
      sendCC(1, deck === 1 ? 1 : 2, ccVal);
    }
  };

  const onOverPointerDown = (deck: 1 | 2, e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    coastRef.current[deck] = { vel: 0, accum: 0, active: false };
    overScrubRef.current = { deck, pointerId: e.pointerId, lastSentCc: -1 };
    seekOverview(deck, e.clientX, e.currentTarget);
  };

  const onOverPointerMove = (deck: 1 | 2, e: React.PointerEvent<HTMLDivElement>) => {
    if (overScrubRef.current.deck !== deck || overScrubRef.current.pointerId !== e.pointerId) return;
    e.stopPropagation();
    seekOverview(deck, e.clientX, e.currentTarget);
  };

  const onOverPointerUp = (deck: 1 | 2, e: React.PointerEvent<HTMLDivElement>) => {
    if (overScrubRef.current.deck !== deck || overScrubRef.current.pointerId !== e.pointerId) return;
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    resyncAfterRef.current[deck] = performance.now() + 180;
    overScrubRef.current = { deck: null, pointerId: null, lastSentCc: -1 };
  };

  const renderDeckLane = (deck: 1 | 2) => {
    const isCyan = deck === 1;
    const playNote = isCyan ? 11 : 21;
    const cueNote = isCyan ? 12 : 22;
    const syncNote = isCyan ? 13 : 23;

    const headerRow = (
      <div className={`${deck === 1 ? 'mb-1.5' : 'mt-1.5'} flex items-center justify-between gap-3`}>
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
    );

    const overviewBar = (
      <div
        className={`${deck === 1 ? 'mb-1.5' : 'mt-1.5'} shrink-0 cursor-pointer touch-none overflow-hidden rounded-lg border border-white/[0.08] bg-black/70 transition hover:border-white/25 ${
          isPhoneMode ? 'h-7' : 'h-10'
        }`}
        onPointerDown={(e) => onOverPointerDown(deck, e)}
        onPointerMove={(e) => onOverPointerMove(deck, e)}
        onPointerUp={(e) => onOverPointerUp(deck, e)}
        onPointerCancel={(e) => onOverPointerUp(deck, e)}
        title={`Click or drag to jump anywhere in Deck ${deck}`}
      >
        <canvas
          ref={isCyan ? overCanvas1Ref : overCanvas2Ref}
          className="pointer-events-none h-full w-full"
        />
      </div>
    );

    const zoomedWave = (
      <div
        className="relative min-h-0 flex-1 cursor-grab touch-none overflow-hidden rounded-xl border border-white/[0.07] bg-[#080a0d] active:cursor-grabbing"
        onWheel={onWaveWheel}
        onPointerDown={(e) => onWavePointerDown(deck, e)}
        onPointerMove={(e) => onWavePointerMove(deck, e)}
        onPointerUp={(e) => onWavePointerUp(deck, e)}
        onPointerCancel={(e) => onWavePointerUp(deck, e)}
        title={`Drag to scrub Deck ${deck} · Scroll or pinch to zoom`}
      >
        <canvas
          ref={isCyan ? zoomCanvas1Ref : zoomCanvas2Ref}
          className="pointer-events-none h-full w-full"
        />
      </div>
    );

    return (
      <section
        className={`relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border bg-[#06070a] ${
          isCyan ? 'border-cyan-500/20' : 'border-violet-500/20'
        } ${isPhoneMode ? 'p-2' : 'p-3'}`}
      >
        {deck === 1 ? (
          <>
            {headerRow}
            {overviewBar}
            {zoomedWave}
          </>
        ) : (
          <>
            {zoomedWave}
            {overviewBar}
            {headerRow}
          </>
        )}
      </section>
    );
  };

  return (
    <div
      className={`flex h-full min-h-0 w-full flex-col ${
        isPhoneMode ? 'gap-1 px-7 py-0.5' : 'gap-1.5 px-9 py-1.5'
      }`}
    >
      {renderDeckLane(1)}
      {renderDeckLane(2)}

      {/* Bottom Zoom Control Bar (Zoom In / Out / Full Song) */}
      <div className="flex shrink-0 items-center justify-center gap-1.5 pb-1 pt-0.5">
        <button
          type="button"
          onClick={() => applyZoom(windowSec * 1.4)}
          title="Zoom out (show more of the song)"
          aria-label="Zoom out waveform"
          className="flex h-6 w-6 items-center justify-center rounded-md border border-white/10 bg-[#0b0b0e] text-zinc-300 transition hover:border-cyan-400/40 hover:text-cyan-200"
        >
          <Minus className="h-3 w-3" />
        </button>

        <input
          type="range"
          min={1.5}
          max={300}
          step={0.5}
          value={Math.min(300, windowSec)}
          onChange={(e) => applyZoom(Number(e.target.value))}
          aria-label="Waveform zoom level"
          className="h-1 w-28 cursor-pointer accent-cyan-400 sm:w-44"
        />

        <button
          type="button"
          onClick={() => applyZoom(windowSec * 0.7)}
          title="Zoom in (tighter beatmatching view)"
          aria-label="Zoom in waveform"
          className="flex h-6 w-6 items-center justify-center rounded-md border border-white/10 bg-[#0b0b0e] text-zinc-300 transition hover:border-cyan-400/40 hover:text-cyan-200"
        >
          <Plus className="h-3 w-3" />
        </button>

        <span className="min-w-[44px] text-center font-mono text-[10px] tabular-nums text-zinc-400">
          {windowSec >= 295 ? 'FULL' : `${Number.isInteger(windowSec) ? windowSec : windowSec.toFixed(1)}s`}
        </span>

        <button
          type="button"
          onClick={() => applyZoom(windowSec >= 295 ? 16 : 600)}
          className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-medium transition ${
            windowSec >= 295
              ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200'
              : 'border-white/10 bg-[#0b0b0e] text-zinc-400 hover:text-white'
          }`}
          title={windowSec >= 295 ? 'Return to zoomed beatmatch view' : 'View complete song waveform'}
        >
          {windowSec >= 295 ? 'Zoom' : 'Full'}
        </button>
      </div>
    </div>
  );
}
