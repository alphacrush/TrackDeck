import { Lock, Play, RefreshCw, SkipBack } from 'lucide-react';
import type {
  MutableRefObject,
  PointerEvent as ReactPointerEvent,
  TouchEvent as ReactTouchEvent,
} from 'react';
import { useEffect, useRef } from 'react';
import {
  CONTROL_BY_ID,
  DECK_CONTROLS,
  INITIAL_CONTROL_VALUES,
  MIXER_MODE_BTNS,
  PAD_BANKS,
  PAD_HIT_DEFS,
  TOUCHPAD_ASPECT,
  hitTestControl,
  hitTestMixerMode,
  hitTestPad,
  resolveKnobTarget,
  type DeckControlDef,
} from '../config/deckLayout';
import type {
  CrossfaderCurve,
  DeckFeedbackState,
  MixerMode,
  PadBank,
  SensitivitySettings,
  TouchContact,
} from '../types/trackdeck';

interface GlassdeckControllerProps {
  contactsRef: MutableRefObject<TouchContact[]>;
  isLockedRef: MutableRefObject<boolean>;
  feedbackRef: MutableRefObject<DeckFeedbackState>;
  subscribeTouch: (listener: (contacts: TouchContact[]) => void) => () => void;
  sensitivityRef: MutableRefObject<SensitivitySettings>;
  isLocked: boolean;
  isHosted: boolean;
  isPhoneMode?: boolean;
  isHidden?: boolean;
  sendNoteOn: (channel: number, note: number, velocity?: number) => boolean;
  sendNoteOff: (channel: number, note: number, velocity?: number) => boolean;
  sendCC: (channel: number, controller: number, value: number) => boolean;
}

interface LockedFinger {
  contactId: number;
  controlId: string;
  logicalId?: string;
  targetCc?: number;
  triggered?: boolean;
  startX: number;
  startY: number;
  startValue: number;
  startTime: number;
  lastAngle: number;
  lastMoveTime: number;
  dragVelRadSec: number;
  tickAccumulator: number;
  maxMove: number;
  padNote?: number;
  padDeck?: 1 | 2;
  padBank?: PadBank;
  padShiftClear?: boolean;
}

interface JogInertiaState {
  active: boolean;
  velRadSec: number;
  tickAcc: number;
  lastTxAt: number;
}

interface TapRecord {
  time: number;
  x: number;
  y: number;
}

const FINGER_COLORS = ['#67e8f9', '#c4b5fd', '#6ee7b7', '#fcd34d', '#fda4af'];
const MAX_CURSORS = 10;
const BASE_JOG_TICKS_PER_REV = 128;
const BASE_KNOB_SWEEP_HEIGHT = 0.26;
const DOUBLE_TAP_MS = 550;
const DOUBLE_TAP_DIST = 0.04;
const FADER_PAD_RATIO = 0.08;

const KNOB_START_DEG = -135;
const KNOB_END_DEG = 135;
const KNOB_RADIUS = 26;
const KNOB_CX = 36;
const KNOB_CY = 36;

const ACCENT_HEX: Record<DeckControlDef['accent'], string> = {
  cyan: '#22d3ee',
  violet: '#a78bfa',
  emerald: '#34d399',
  amber: '#fbbf24',
  rose: '#fb7185',
  white: '#e4e4e7',
};

function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(127, Math.round(n)));
}

function mapVerticalFader(y: number, ctrl: DeckControlDef): number {
  const pad = ctrl.rect.h * FADER_PAD_RATIO;
  const top = ctrl.rect.y + pad;
  const bottom = ctrl.rect.y + ctrl.rect.h - pad;
  return clampByte((1 - (y - top) / (bottom - top)) * 127);
}

function mapHorizontalFader(x: number, ctrl: DeckControlDef, curve: CrossfaderCurve): number {
  const pad = ctrl.rect.w * FADER_PAD_RATIO;
  const left = ctrl.rect.x + pad;
  const right = ctrl.rect.x + ctrl.rect.w - pad;
  const ratio = Math.max(0, Math.min(1, (x - left) / (right - left)));

  if (curve === 'sharp') {
    // Battle/scratch cut curve: fast cut near outer edges, wide open center zone
    if (ratio <= 0.15) return clampByte((ratio / 0.15) * 64);
    if (ratio >= 0.85) return clampByte(64 + ((ratio - 0.85) / 0.15) * 63);
    return 64;
  }

  return clampByte(ratio * 127);
}

function jogPolar(x: number, y: number, ctrl: DeckControlDef, aspect: number) {
  const cx = ctrl.rect.x + ctrl.rect.w / 2;
  const cy = ctrl.rect.y + ctrl.rect.h / 2;
  const dx = (x - cx) * aspect;
  const dy = y - cy;
  return { angle: Math.atan2(dy, dx), radius: Math.hypot(dx, dy) };
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const minA = Math.min(startAngle, endAngle);
  const maxA = Math.max(startAngle, endAngle);
  if (maxA - minA < 0.5) return '';
  const start = polarToCartesian(cx, cy, r, maxA);
  const end = polarToCartesian(cx, cy, r, minA);
  const largeArcFlag = maxA - minA <= 180 ? '0' : '1';
  return `M ${start.x} ${start.y} A ${r} ${r} 0 ${largeArcFlag} 0 ${end.x} ${end.y}`;
}

export function GlassdeckController({
  contactsRef,
  isLockedRef,
  feedbackRef,
  subscribeTouch,
  sensitivityRef,
  isLocked,
  isHosted,
  isPhoneMode = false,
  isHidden = false,
  sendNoteOn,
  sendNoteOff,
  sendCC,
}: GlassdeckControllerProps) {
  const surfaceRef = useRef<HTMLDivElement>(null);

  // Hot-path DOM element refs (updated inside requestAnimationFrame with ZERO React re-renders)
  const jogSvgRefs = useRef<Record<1 | 2, SVGSVGElement | null>>({ 1: null, 2: null });
  const jogWrapRefs = useRef<Record<1 | 2, HTMLDivElement | null>>({ 1: null, 2: null });
  const jogGlowRefs = useRef<Record<1 | 2, HTMLDivElement | null>>({ 1: null, 2: null });
  const jogHihatGlowRefs = useRef<Record<1 | 2, HTMLDivElement | null>>({ 1: null, 2: null });
  const jogInstruGlowRefs = useRef<Record<1 | 2, HTMLDivElement | null>>({ 1: null, 2: null });
  const jogBpmRefs = useRef<Record<1 | 2, HTMLSpanElement | null>>({ 1: null, 2: null });
  const jogDotRefs = useRef<Record<1 | 2, HTMLSpanElement | null>>({ 1: null, 2: null });
  const jogStatusRefs = useRef<Record<1 | 2, HTMLSpanElement | null>>({ 1: null, 2: null });
  const jogHintRefs = useRef<Record<1 | 2, HTMLDivElement | null>>({ 1: null, 2: null });

  const knobWrapRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const knobLabelRefs = useRef<Record<string, HTMLSpanElement | null>>({});
  const knobArcRefs = useRef<Record<string, SVGPathElement | null>>({});
  const knobNeedleRefs = useRef<Record<string, SVGLineElement | null>>({});
  const knobCircleRefs = useRef<Record<string, SVGCircleElement | null>>({});
  const knobTextRefs = useRef<Record<string, HTMLSpanElement | null>>({});
  const mixerModeBtnRefs = useRef<Record<MixerMode, HTMLButtonElement | null>>({ eq: null, stems: null });

  const faderWrapRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const faderFillRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const faderCapRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const faderLineRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const faderTextRefs = useRef<Record<string, HTMLSpanElement | null>>({});

  const btnWrapRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const btnIconWrapRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const btnLabelRefs = useRef<Record<string, HTMLSpanElement | null>>({});

  const padTabRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const padWrapRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const padLabelRefs = useRef<Record<string, HTMLSpanElement | null>>({});
  const padSubRefs = useRef<Record<string, HTMLSpanElement | null>>({});

  const cursorPoolRefs = useRef<(HTMLDivElement | null)[]>([]);
  const cursorBloomRefs = useRef<(HTMLDivElement | null)[]>([]);
  const cursorRingRefs = useRef<(HTMLDivElement | null)[]>([]);
  const cursorIdRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const cursorTagRefs = useRef<(HTMLDivElement | null)[]>([]);
  const previewTipRef = useRef<HTMLDivElement | null>(null);

  // Hot-path engine state refs
  const valuesRef = useRef<Record<string, number>>({ ...INITIAL_CONTROL_VALUES });
  const locksRef = useRef<Map<number, LockedFinger>>(new Map());
  const lastTapRef = useRef<Record<string, TapRecord>>({});
  const armedUntilRef = useRef<Record<string, number>>({});
  const resetFlashUntilRef = useRef<Record<string, number>>({});
  const jogAnglesRef = useRef<{ 1: number; 2: number }>({ 1: 0, 2: 0 });
  const jogVelocityRef = useRef<{ 1: number; 2: number }>({ 1: 0, 2: 0 });
  const jogInertiaRef = useRef<Record<1 | 2, JogInertiaState>>({
    1: { active: false, velRadSec: 0, tickAcc: 0, lastTxAt: 0 },
    2: { active: false, velRadSec: 0, tickAcc: 0, lastTxAt: 0 },
  });
  const lastAppliedRotRef = useRef<{ 1: number | null; 2: number | null }>({ 1: null, 2: null });
  const lastAppliedRotAtRef = useRef<{ 1: number; 2: number }>({ 1: 0, 2: 0 });
  const lastLocalTouchAtRef = useRef<Record<string, number>>({});
  const renderCacheRef = useRef<Record<string, string>>({});
  const localPlayingRef = useRef<{ 1: boolean; 2: boolean }>({ 1: false, 2: false });
  const beatGlowRef = useRef<{ 1: number; 2: number }>({ 1: 0, 2: 0 });
  const hihatGlowRef = useRef<{ 1: number; 2: number }>({ 1: 0, 2: 0 });
  const instruGlowRef = useRef<{ 1: number; 2: number }>({ 1: 0, 2: 0 });
  const wavePosRef = useRef<{ 1: number; 2: number }>({ 1: 0, 2: 0 });
  const waveLastRawPosRef = useRef<{ 1: number; 2: number }>({ 1: 0, 2: 0 });
  const waveLastIdxRef = useRef<{ 1: number; 2: number }>({ 1: -1, 2: -1 });
  const waveUpdatedAtRef = useRef<{ 1: number; 2: number }>({ 1: 0, 2: 0 });
  const lastSyncSeenAtRef = useRef<{ 1: number; 2: number }>({ 1: 0, 2: 0 });
  const padBankRef = useRef<{ 1: PadBank; 2: PadBank }>({ 1: 'cues', 2: 'cues' });
  const localPadsRef = useRef<Record<number, boolean>>({});
  const padClearFlashUntilRef = useRef<Record<number, number>>({});
  const delayedNoteOffTimersRef = useRef<number[]>([]);
  const shiftHeldRef = useRef(false);
  const previewContactsRef = useRef<TouchContact[]>([]);
  const activeContactsRef = useRef<TouchContact[]>([]);
  const surfaceAspectRef = useRef<number>(TOUCHPAD_ASPECT);
  const lastSyncVersionRef = useRef(0);

  // Keep actual rendered aspect ratio updated so edge-to-edge phone screens have exact circular jog math
  useEffect(() => {
    const updateAspect = () => {
      const el = surfaceRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        surfaceAspectRef.current = rect.width / rect.height;
      }
    };
    updateAspect();
    window.addEventListener('resize', updateAspect);
    return () => window.removeEventListener('resize', updateAspect);
  }, [isPhoneMode]);

  const sendNoteOnRef = useRef(sendNoteOn);
  const sendNoteOffRef = useRef(sendNoteOff);
  const sendCCRef = useRef(sendCC);
  sendNoteOnRef.current = sendNoteOn;
  sendNoteOffRef.current = sendNoteOff;
  sendCCRef.current = sendCC;

  const releaseAllLockedNotes = () => {
    for (const timerId of delayedNoteOffTimersRef.current) {
      window.clearTimeout(timerId);
    }
    delayedNoteOffTimersRef.current = [];

    for (const lock of locksRef.current.values()) {
      if (lock.padNote !== undefined) {
        sendNoteOffRef.current(1, lock.padNote, 0);
        continue;
      }
      const ctrl = CONTROL_BY_ID[lock.controlId];
      if (ctrl && (ctrl.kind === 'button' || ctrl.kind === 'jog') && ctrl.note !== undefined) {
        sendNoteOffRef.current(ctrl.channel, ctrl.note, 0);
      }
    }
    locksRef.current.clear();

    // Stop any free-spinning inertia wheels cleanly and release touchwheel_touch
    for (const deckNum of [1, 2] as const) {
      const inertia = jogInertiaRef.current[deckNum];
      if (inertia.active) {
        inertia.active = false;
        inertia.velRadSec = 0;
        inertia.tickAcc = 0;
        sendNoteOffRef.current(1, deckNum === 1 ? 10 : 20, 0);
      }
    }
  };

  const ARM_DURATION_MS = 3000;
  const BTN_DOUBLE_TAP_MIN_MS = 55;
  const BTN_DOUBLE_TAP_MS = 1000;

  const checkButtonDoubleTap = (key: string, x: number, y: number, now: number): boolean => {
    if (!sensitivityRef.current.safeTouch) return true;
    const prev = lastTapRef.current[key];
    if (prev) {
      const dt = now - prev.time;
      // Ignore <55ms single-touch contact bounce on Windows Precision Touchpads
      if (dt < BTN_DOUBLE_TAP_MIN_MS) {
        return false;
      }
      // Accept second tap anywhere inside the same button hitbox within 1000ms
      if (dt <= BTN_DOUBLE_TAP_MS) {
        delete lastTapRef.current[key];
        delete armedUntilRef.current[key];
        return true;
      }
    }
    lastTapRef.current[key] = { time: now, x, y };
    armedUntilRef.current[key] = now + BTN_DOUBLE_TAP_MS;
    return false;
  };

  const isContinuousControl = (kind: DeckControlDef['kind']) =>
    kind === 'knob' || kind === 'fader-v' || kind === 'fader-h';

  const isSafeTouchBlocked = (logicalId: string, kind: DeckControlDef['kind'], now: number) =>
    Boolean(sensitivityRef.current.safeTouch) &&
    isContinuousControl(kind) &&
    (armedUntilRef.current[logicalId] ?? 0) <= now;

  const triggerMixerMode = (nextMode: MixerMode) => {
    feedbackRef.current.mixerMode = nextMode;
    const note = nextMode === 'stems' ? 71 : 70;
    sendNoteOnRef.current(1, note, 127);
    const timerId = window.setTimeout(() => {
      sendNoteOffRef.current(1, note, 0);
    }, 60);
    delayedNoteOffTimersRef.current.push(timerId);
  };

  // Synchronous touch -> finger-lock -> MIDI TX processor (runs instantly on HID frame)
  const isHiddenRef = useRef(isHidden);
  isHiddenRef.current = isHidden;

  const processContacts = (incoming: TouchContact[]) => {
    // Pause touchpad handling while the user is on the Waveforms page
    if (isHiddenRef.current) {
      activeContactsRef.current = [];
      if (locksRef.current.size > 0) releaseAllLockedNotes();
      return;
    }

    // In hosted mode, ONLY drive DJ MIDI controls while Trackpad Lock is ON.
    // When unlocked (normal mouse mode in VirtualDJ), moving the cursor must never trigger decks/faders.
    if (isHosted && !isLockedRef.current) {
      activeContactsRef.current = [];
      if (locksRef.current.size > 0) releaseAllLockedNotes();
      return;
    }

    activeContactsRef.current = incoming;

    const now = performance.now();
    const downMap = new Map<number, TouchContact>();
    for (let i = 0; i < incoming.length; i++) {
      const c = incoming[i];
      if (c.isDown) downMap.set(c.contactId, c);
    }

    const locks = locksRef.current;
    const sens = sensitivityRef.current;
    const radiansPerTick = (Math.PI * 2) / (BASE_JOG_TICKS_PER_REV * sens.jogSpeed);
    const knobSweep = BASE_KNOB_SWEEP_HEIGHT / sens.knobSensitivity;

    // 1. Release lifted fingers
    for (const [contactId, lock] of Array.from(locks.entries())) {
      if (downMap.has(contactId)) continue;

      if (lock.padNote !== undefined) {
        if (!lock.padShiftClear) {
          if (lock.padBank === 'cues' && now - lock.startTime >= 650) {
            localPadsRef.current[lock.padNote] = false;
            padClearFlashUntilRef.current[lock.padNote] = now + 450;
          }
          sendNoteOffRef.current(1, lock.padNote, 0);
        }
        locks.delete(contactId);
        continue;
      }

      const ctrl = CONTROL_BY_ID[lock.controlId];
      if (ctrl) {
        const effId = lock.logicalId ?? ctrl.id;
        if (ctrl.kind === 'jog' && ctrl.note !== undefined) {
          const deckNum: 1 | 2 = ctrl.deck === 1 ? 1 : 2;
          const idleMs = now - lock.lastMoveTime;
          // Separate Free Spin toggle: only launch momentum when enabled on the status bar!
          if (sensitivityRef.current.freeSpin && idleMs < 110 && Math.abs(lock.dragVelRadSec) > 1.35) {
            const launchVel = Math.max(
              -34,
              Math.min(34, lock.dragVelRadSec * sens.jogSpeed * 1.45)
            );
            jogInertiaRef.current[deckNum] = {
              active: true,
              velRadSec: launchVel,
              tickAcc: 0,
              lastTxAt: now,
            };
          } else {
            jogInertiaRef.current[deckNum].active = false;
            jogInertiaRef.current[deckNum].velRadSec = 0;
            jogInertiaRef.current[deckNum].tickAcc = 0;
            sendNoteOffRef.current(ctrl.channel, ctrl.note, 0);
          }
        } else if (
          ctrl.note !== undefined &&
          ctrl.kind === 'button' &&
          lock.triggered !== false
        ) {
          sendNoteOffRef.current(ctrl.channel, ctrl.note, 0);
        }
        if (
          isContinuousControl(ctrl.kind) &&
          now - lock.startTime < 340 &&
          lock.maxMove < DOUBLE_TAP_DIST
        ) {
          lastTapRef.current[effId] = { time: now, x: lock.startX, y: lock.startY };
        }
        // Keep armed for 3s after lifting finger so fine follow-up adjustments feel effortless
        if (
          isContinuousControl(ctrl.kind) &&
          (armedUntilRef.current[effId] ?? 0) > now
        ) {
          armedUntilRef.current[effId] = now + ARM_DURATION_MS;
        }
      }

      locks.delete(contactId);
    }

    // 2. Acquire new locks & update continuing locked fingers
    for (const contact of downMap.values()) {
      let lock = locks.get(contact.contactId);

      if (!lock) {
        // Check EQ / STEMS Mixer Mode switch first (requires double-tap when Safe Touch is ON)
        const modeHit = hitTestMixerMode(contact.x, contact.y);
        if (modeHit) {
          const fired = checkButtonDoubleTap(modeHit.id, contact.x, contact.y, now);
          if (fired) triggerMixerMode(modeHit.mode);
          locks.set(contact.contactId, {
            contactId: contact.contactId,
            controlId: modeHit.id,
            triggered: fired,
            startX: contact.x,
            startY: contact.y,
            startValue: 0,
            startTime: now,
            lastAngle: 0,
            lastMoveTime: now,
            dragVelRadSec: 0,
            tickAccumulator: 0,
            maxMove: 0,
          });
          continue;
        }

        // Check Performance Pads & bank tabs next
        const padHit = hitTestPad(contact.x, contact.y);
        if (padHit) {
          if (padHit.kind === 'pad-tab' && padHit.bank) {
            const fired = checkButtonDoubleTap(padHit.id, contact.x, contact.y, now);
            if (fired) padBankRef.current[padHit.deck] = padHit.bank;
            locks.set(contact.contactId, {
              contactId: contact.contactId,
              controlId: padHit.id,
              triggered: fired,
              startX: contact.x,
              startY: contact.y,
              startValue: 0,
              startTime: now,
              lastAngle: 0,
              lastMoveTime: now,
              dragVelRadSec: 0,
              tickAccumulator: 0,
              maxMove: 0,
            });
            continue;
          }

          if (padHit.kind === 'pad' && padHit.slot !== undefined) {
            const bank = padBankRef.current[padHit.deck];
            const padDef = PAD_BANKS[padHit.deck][bank][padHit.slot];
            const fired = checkButtonDoubleTap(padHit.id, contact.x, contact.y, now);
            if (!fired) {
              locks.set(contact.contactId, {
                contactId: contact.contactId,
                controlId: padHit.id,
                triggered: false,
                startX: contact.x,
                startY: contact.y,
                startValue: 0,
                startTime: now,
                lastAngle: 0,
                lastMoveTime: now,
                dragVelRadSec: 0,
                tickAccumulator: 0,
                maxMove: 0,
              });
              continue;
            }

            const shiftClear = bank === 'cues' && shiftHeldRef.current;

            sendNoteOnRef.current(1, padDef.note, 127);

            if (shiftClear) {
              localPadsRef.current[padDef.note] = false;
              padClearFlashUntilRef.current[padDef.note] = now + 700;
              // Hold the note past 650ms so VirtualDJ's "holding 650ms ? delete_cue" triggers cleanly
              const noteToRelease = padDef.note;
              const timerId = window.setTimeout(() => {
                sendNoteOffRef.current(1, noteToRelease, 0);
              }, 690);
              delayedNoteOffTimersRef.current.push(timerId);
            } else if (bank === 'cues') {
              localPadsRef.current[padDef.note] = true;
            } else {
              localPadsRef.current[padDef.note] = !localPadsRef.current[padDef.note];
            }

            locks.set(contact.contactId, {
              contactId: contact.contactId,
              controlId: padHit.id,
              triggered: true,
              startX: contact.x,
              startY: contact.y,
              startValue: 0,
              startTime: now,
              lastAngle: 0,
              lastMoveTime: now,
              dragVelRadSec: 0,
              tickAccumulator: 0,
              maxMove: 0,
              padNote: padDef.note,
              padDeck: padHit.deck,
              padBank: bank,
              padShiftClear: shiftClear,
            });
            continue;
          }
        }

        const hit = hitTestControl(contact.x, contact.y, surfaceAspectRef.current);
        if (!hit) continue;

        const knobMeta =
          hit.kind === 'knob' ? resolveKnobTarget(hit.id, feedbackRef.current.mixerMode) : null;
        const effId = knobMeta?.controlId ?? hit.id;
        const effCc = knobMeta?.cc ?? hit.cc;

        const polar =
          hit.kind === 'jog'
            ? jogPolar(contact.x, contact.y, hit, surfaceAspectRef.current)
            : { angle: 0, radius: 0 };
        lock = {
          contactId: contact.contactId,
          controlId: hit.id,
          logicalId: effId,
          targetCc: effCc,
          startX: contact.x,
          startY: contact.y,
          startValue: valuesRef.current[effId] ?? hit.defaultValue,
          startTime: now,
          lastAngle: polar.angle,
          lastMoveTime: now,
          dragVelRadSec: 0,
          tickAccumulator: 0,
          maxMove: 0,
        };
        locks.set(contact.contactId, lock);

        if (hit.kind === 'button' && hit.note !== undefined) {
          const fired = checkButtonDoubleTap(hit.id, contact.x, contact.y, now);
          lock.triggered = fired;
          if (fired) {
            sendNoteOnRef.current(hit.channel, hit.note, 127);
            if (hit.id === 'd1-play') localPlayingRef.current[1] = !localPlayingRef.current[1];
            if (hit.id === 'd2-play') localPlayingRef.current[2] = !localPlayingRef.current[2];
            if (hit.id === 'd1-sync') lastSyncSeenAtRef.current[1] = 0;
            if (hit.id === 'd2-sync') lastSyncSeenAtRef.current[2] = 0;
          }
        } else if (hit.kind === 'jog' && hit.note !== undefined) {
          const deckNum: 1 | 2 = hit.deck === 1 ? 1 : 2;
          const wasCoasting = jogInertiaRef.current[deckNum].active;
          // Catch/stop any active free-spin immediately when grabbing the platter
          jogInertiaRef.current[deckNum].active = false;
          jogInertiaRef.current[deckNum].velRadSec = 0;
          jogInertiaRef.current[deckNum].tickAcc = 0;
          if (!wasCoasting) {
            sendNoteOnRef.current(hit.channel, hit.note, 127);
          }
        } else if (hit.kind === 'knob' && effCc !== undefined) {
          const prevTap = lastTapRef.current[effId];
          const isDoubleTap =
            prevTap &&
            now - prevTap.time <= DOUBLE_TAP_MS + 100 &&
            Math.hypot(contact.x - prevTap.x, contact.y - prevTap.y) < DOUBLE_TAP_DIST * 2.0;
          const currentlyArmed = (armedUntilRef.current[effId] ?? 0) > now;

          if (sensitivityRef.current.safeTouch && !currentlyArmed) {
            if (isDoubleTap) {
              // Double-tap arms the knob for dragging!
              delete lastTapRef.current[effId];
              armedUntilRef.current[effId] = now + ARM_DURATION_MS;
            }
            continue;
          }

          if (isDoubleTap) {
            delete lastTapRef.current[effId];
            valuesRef.current[effId] = 64;
            lock.startValue = 64;
            lastLocalTouchAtRef.current[effId] = now;
            resetFlashUntilRef.current[effId] = now + 380;
            if (sensitivityRef.current.safeTouch) armedUntilRef.current[effId] = now + ARM_DURATION_MS;
            sendCCRef.current(hit.channel, effCc, 64);
          } else if (sensitivityRef.current.safeTouch) {
            armedUntilRef.current[effId] = now + ARM_DURATION_MS;
          }
        } else if ((hit.kind === 'fader-v' || hit.kind === 'fader-h') && hit.cc !== undefined) {
          const prevTap = lastTapRef.current[hit.id];
          const isDoubleTap =
            prevTap &&
            now - prevTap.time <= DOUBLE_TAP_MS + 100 &&
            Math.hypot(contact.x - prevTap.x, contact.y - prevTap.y) < DOUBLE_TAP_DIST * 2.0;
          const currentlyArmed = (armedUntilRef.current[hit.id] ?? 0) > now;

          if (sensitivityRef.current.safeTouch && !currentlyArmed) {
            if (isDoubleTap) {
              // Double-tap arms the fader for dragging!
              delete lastTapRef.current[hit.id];
              armedUntilRef.current[hit.id] = now + ARM_DURATION_MS;
            }
            continue;
          }

          if (hit.centerDetent && isDoubleTap) {
            delete lastTapRef.current[hit.id];
            valuesRef.current[hit.id] = 64;
            lastLocalTouchAtRef.current[hit.id] = now;
            resetFlashUntilRef.current[hit.id] = now + 380;
            if (sensitivityRef.current.safeTouch) armedUntilRef.current[hit.id] = now + ARM_DURATION_MS;
            sendCCRef.current(hit.channel, hit.cc, 64);
          } else {
            if (sensitivityRef.current.safeTouch) armedUntilRef.current[hit.id] = now + ARM_DURATION_MS;
            const val =
              hit.kind === 'fader-v'
                ? mapVerticalFader(contact.y, hit)
                : mapHorizontalFader(contact.x, hit, sens.crossfaderCurve);
            if (val !== valuesRef.current[hit.id]) {
              valuesRef.current[hit.id] = val;
              lastLocalTouchAtRef.current[hit.id] = now;
              sendCCRef.current(hit.channel, hit.cc, val);
            }
          }
        }
        continue;
      }

      const moveFromStart = Math.hypot(contact.x - lock.startX, contact.y - lock.startY);
      if (moveFromStart > lock.maxMove) lock.maxMove = moveFromStart;

      const ctrl = CONTROL_BY_ID[lock.controlId];
      if (!ctrl) continue;

      if (ctrl.kind === 'jog' && ctrl.cc !== undefined) {
        const { angle, radius } = jogPolar(contact.x, contact.y, ctrl, surfaceAspectRef.current);
        if (radius < 0.025) {
          lock.lastAngle = angle;
          continue;
        }
        const dAngle = normalizeAngle(angle - lock.lastAngle);
        const dtMoveSec = Math.max(0.006, (now - lock.lastMoveTime) / 1000);
        if (Math.abs(dAngle) > 0.002) {
          const instVel = Math.max(-28, Math.min(28, dAngle / dtMoveSec));
          lock.dragVelRadSec = lock.dragVelRadSec * 0.45 + instVel * 0.55;
          lock.lastMoveTime = now;
        }
        lock.lastAngle = angle;

        const deckNum = ctrl.deck === 1 ? 1 : 2;
        const fbNow = feedbackRef.current;
        const hasVdjRot =
          fbNow.deckLoaded[deckNum] !== false &&
          fbNow.rotationDeg[deckNum] !== null &&
          now - fbNow.lastRotationAt[deckNum] < 500;
        // On loaded decks with live VirtualDJ rotation, let CC 60/61 drive the needle so it
        // NEVER disagrees or teleports when you let go. On empty decks, spin locally.
        if (!hasVdjRot) {
          const scaledAngle = dAngle * sens.jogSpeed;
          jogAnglesRef.current[deckNum] =
            (jogAnglesRef.current[deckNum] + (scaledAngle * 180) / Math.PI + 360) % 360;
        }

        lock.tickAccumulator += dAngle / radiansPerTick;
        if (Math.abs(lock.tickAccumulator) >= 1) {
          const rawSteps = Math.trunc(lock.tickAccumulator);
          lock.tickAccumulator -= rawSteps;
          const clampedSteps = Math.max(-63, Math.min(63, rawSteps));
          if (clampedSteps !== 0) {
            sendCCRef.current(ctrl.channel, ctrl.cc, 64 + clampedSteps);
          }
        }
      } else if (ctrl.kind === 'knob') {
        const effId = lock.logicalId ?? ctrl.id;
        const effCc = lock.targetCc ?? ctrl.cc;
        if (effCc === undefined || isSafeTouchBlocked(effId, ctrl.kind, now)) continue;
        if (sensitivityRef.current.safeTouch) armedUntilRef.current[effId] = now + ARM_DURATION_MS;
        const delta = ((lock.startY - contact.y) / knobSweep) * 127;
        const val = clampByte(lock.startValue + delta);
        if (val !== valuesRef.current[effId]) {
          valuesRef.current[effId] = val;
          lastLocalTouchAtRef.current[effId] = now;
          sendCCRef.current(ctrl.channel, effCc, val);
        }
      } else if ((ctrl.kind === 'fader-v' || ctrl.kind === 'fader-h') && ctrl.cc !== undefined) {
        if (isSafeTouchBlocked(ctrl.id, ctrl.kind, now)) continue;
        if (sensitivityRef.current.safeTouch) armedUntilRef.current[ctrl.id] = now + ARM_DURATION_MS;
        const val =
          ctrl.kind === 'fader-v'
            ? mapVerticalFader(contact.y, ctrl)
            : mapHorizontalFader(contact.x, ctrl, sens.crossfaderCurve);
        if (val !== valuesRef.current[ctrl.id]) {
          valuesRef.current[ctrl.id] = val;
          lastLocalTouchAtRef.current[ctrl.id] = now;
          sendCCRef.current(ctrl.channel, ctrl.cc, val);
        }
      }
    }
  };

  // Track Shift key for Shift+tap Hot Cue clear
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift') shiftHeldRef.current = true;
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') shiftHeldRef.current = false;
    };
    const onBlur = () => {
      shiftHeldRef.current = false;
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  // Release any held MIDI notes immediately whenever Trackpad Lock turns OFF
  useEffect(() => {
    if (isHosted && !isLocked) {
      releaseAllLockedNotes();
      activeContactsRef.current = [];
    }
  }, [isHosted, isLocked]);

  // Subscribe to raw HID touch packets (zero React re-renders)
  useEffect(() => {
    const unsubscribe = subscribeTouch(processContacts);
    if (isHosted && isLockedRef.current && contactsRef.current.length > 0) {
      processContacts(contactsRef.current);
    }
    return () => {
      unsubscribe();
      releaseAllLockedNotes();
    };
  }, [isHosted, subscribeTouch]);

  // Single 60/120fps requestAnimationFrame render loop driving all DOM visuals from refs
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const fb = feedbackRef.current;
      const locks = locksRef.current;

      // Count active locks per control (both visual slot ID and logical ID)
      const lockedSet = new Set<string>();
      const lockedLogicalSet = new Set<string>();
      for (const lock of locks.values()) {
        lockedSet.add(lock.controlId);
        lockedLogicalSet.add(lock.logicalId ?? lock.controlId);
      }

      const activeMixerMode: MixerMode = fb.mixerMode === 'stems' ? 'stems' : 'eq';
      const eqPrimed = Boolean(sensitivityRef.current.safeTouch) && (armedUntilRef.current['mixer-mode-eq'] ?? 0) > now;
      const stPrimed = Boolean(sensitivityRef.current.safeTouch) && (armedUntilRef.current['mixer-mode-stems'] ?? 0) > now;
      const modeRenderKey = `${activeMixerMode}-${eqPrimed ? 1 : 0}-${stPrimed ? 1 : 0}`;

      // Update EQ / STEMS toggle pill styling only when mode or double-tap prime state changes
      if (renderCacheRef.current['mixerMode'] !== modeRenderKey) {
        renderCacheRef.current['mixerMode'] = modeRenderKey;
        const eqBtn = mixerModeBtnRefs.current.eq;
        const stBtn = mixerModeBtnRefs.current.stems;
        if (eqBtn) {
          const on = activeMixerMode === 'eq';
          eqBtn.style.borderColor = eqPrimed ? 'rgba(251,191,36,0.8)' : on ? 'rgba(34,211,238,0.65)' : 'rgba(255,255,255,0.10)';
          eqBtn.style.backgroundColor = eqPrimed ? 'rgba(245,158,11,0.20)' : on ? 'rgba(6,182,212,0.22)' : 'rgba(255,255,255,0.025)';
          eqBtn.style.color = eqPrimed ? '#fde68a' : on ? '#67e8f9' : '#71717a';
          eqBtn.style.boxShadow = eqPrimed ? '0 0 14px -4px rgba(251,191,36,0.60)' : on ? '0 0 14px -4px rgba(34,211,238,0.55)' : 'none';
        }
        if (stBtn) {
          const on = activeMixerMode === 'stems';
          stBtn.style.borderColor = stPrimed ? 'rgba(251,191,36,0.8)' : on ? 'rgba(52,211,153,0.65)' : 'rgba(255,255,255,0.10)';
          stBtn.style.backgroundColor = stPrimed ? 'rgba(245,158,11,0.20)' : on ? 'rgba(16,185,129,0.22)' : 'rgba(255,255,255,0.025)';
          stBtn.style.color = stPrimed ? '#fde68a' : on ? '#6ee7b7' : '#71717a';
          stBtn.style.boxShadow = stPrimed ? '0 0 14px -4px rgba(251,191,36,0.60)' : on ? '0 0 14px -4px rgba(52,211,153,0.55)' : 'none';
        }
      }

      // 0. Pull incoming complete-sync positions from VirtualDJ / peer Phone/Desktop.
      //    Skip controls actively touched OR within 350ms of release so delayed echoes never snap faders backwards.
      if (fb.controlValuesVersion !== lastSyncVersionRef.current) {
        lastSyncVersionRef.current = fb.controlValuesVersion;
        for (const [ctrlId, syncedVal] of Object.entries(fb.controlValues)) {
          const recentlyTouched = now - (lastLocalTouchAtRef.current[ctrlId] ?? 0) < 350;
          if (!lockedLogicalSet.has(ctrlId) && !recentlyTouched) {
            valuesRef.current[ctrlId] = syncedVal;
          }
        }
      }

      // 1. Update Jog Platters (rotation from VDJ CC 60/61 OR touch/ambient spin + beat pulse)
      for (const deckNum of [1, 2] as const) {
        const jogId = deckNum === 1 ? 'd1-jog' : 'd2-jog';
        const jogNote = deckNum === 1 ? 10 : 20;
        const pitchId = deckNum === 1 ? 'd1-pitch' : 'd2-pitch';
        const isPlaying = fb.hasLedFeedback[deckNum]
          ? fb.play[deckNum]
          : localPlayingRef.current[deckNum];

        const loadedState = fb.deckLoaded[deckNum];
        const isDeckEmpty = loadedState === false;
        const liveTrack = isDeckEmpty ? null : fb.track[deckNum];
        const liveBpm = isDeckEmpty ? null : (liveTrack?.bpm ?? fb.bpm[deckNum]);
        const pitchVal = valuesRef.current[pitchId] ?? 64;
        // Treat both 63 and 64 as exact 0.0% center (VirtualDJ 0.5 * 127 = 63.5 -> 63)
        const centeredPitch = Math.abs(pitchVal - 64) <= 1 ? 64 : pitchVal;
        const pitchPct =
          ((64 - centeredPitch) / (centeredPitch <= 64 ? 64 : 63)) * (fb.pitchRange || 50);
        const effectiveBpm =
          liveBpm !== null ? liveBpm * (1 + pitchPct / 100) : null;
        const playbackDegPerSec = 200 * (1 + pitchPct / 100);
        const playbackRadPerSec = (playbackDegPerSec * Math.PI) / 180;

        // Stop immediately if user toggles Free Spin OFF mid-spin
        if (jogInertiaRef.current[deckNum].active && !sensitivityRef.current.freeSpin) {
          jogInertiaRef.current[deckNum].active = false;
          jogInertiaRef.current[deckNum].velRadSec = 0;
          jogInertiaRef.current[deckNum].tickAcc = 0;
          lastAppliedRotRef.current[deckNum] = jogAnglesRef.current[deckNum];
          lastAppliedRotAtRef.current[deckNum] = now;
          jogVelocityRef.current[deckNum] = isPlaying ? playbackDegPerSec : 0;
          sendNoteOffRef.current(1, deckNum === 1 ? 10 : 20, 0);
        }

        const isCoasting = jogInertiaRef.current[deckNum].active && !lockedSet.has(jogId);
        const isTouched = lockedSet.has(jogId) || isCoasting || Boolean(fb.peerPressed[jogNote]);

        const targetDeg = fb.rotationDeg[deckNum];
        const targetAt = fb.lastRotationAt[deckNum];
        const vdjRotAvailable =
          targetDeg !== null &&
          fb.deckLoaded[deckNum] !== false &&
          now - targetAt < 450;

        // Free Spin inertia synced 1:1 with VirtualDJ:
        // Emits smooth CC 10/20 ticks until velocity meets playback speed (forward) or
        // drops below 0.95 rad/s (backspin/paused). On loaded decks, TrackDeck's needle
        // follows VirtualDJ's REAL live CC 60/61 angle directly so there is ZERO teleport
        // or position jump when the spin finishes and the song continues!
        if (isCoasting) {
          const inertia = jogInertiaRef.current[deckNum];
          const dAngle = inertia.velRadSec * dt;
          const radPerTickExact = (Math.PI * 2) / BASE_JOG_TICKS_PER_REV;

          if (!vdjRotAvailable) {
            jogAnglesRef.current[deckNum] =
              (jogAnglesRef.current[deckNum] + (dAngle * 180) / Math.PI + 360) % 360;
          }

          inertia.tickAcc += dAngle / radPerTickExact;

          if (Math.abs(inertia.tickAcc) >= 1 && now - inertia.lastTxAt >= 16) {
            const rawSteps = Math.trunc(inertia.tickAcc);
            inertia.tickAcc -= rawSteps;
            const clamped = Math.max(-63, Math.min(63, rawSteps));
            if (clamped !== 0) {
              inertia.lastTxAt = now;
              sendCCRef.current(1, deckNum === 1 ? 10 : 20, 64 + clamped);
            }
          }

          // Smooth, free slipmat friction
          inertia.velRadSec *= Math.exp(-0.82 * dt);

          const reachedPlaybackSpeed =
            isPlaying && inertia.velRadSec > 0 && inertia.velRadSec <= playbackRadPerSec;
          const reachedStopFloor = Math.abs(inertia.velRadSec) < 1.15;

          if (reachedPlaybackSpeed || reachedStopFloor) {
            const finalSteps = Math.round(inertia.tickAcc);
            if (finalSteps !== 0) {
              sendCCRef.current(1, deckNum === 1 ? 10 : 20, 64 + Math.max(-63, Math.min(63, finalSteps)));
            }
            inertia.active = false;
            inertia.velRadSec = 0;
            inertia.tickAcc = 0;
            // Hand straight off from VirtualDJ's live angle & speed — zero jump!
            lastAppliedRotRef.current[deckNum] = targetDeg ?? jogAnglesRef.current[deckNum];
            lastAppliedRotAtRef.current[deckNum] = targetAt || now;
            jogVelocityRef.current[deckNum] = isPlaying ? playbackDegPerSec : 0;
            sendNoteOffRef.current(1, deckNum === 1 ? 10 : 20, 0);
          }
        }

        // Single-source-of-truth needle tracking:
        // - During Free Spin on a loaded deck: glide continuously at 60/120fps using real
        //   inertia velocity and gently phase-lock to VirtualDJ's CC 60/61 so the slow-down
        //   tail is liquid smooth with ZERO staircase steps AND ZERO jump on release!
        // - While finger-dragging on a loaded deck: follow VirtualDJ's CC 60/61 smoothly.
        // - During normal playback/idle: silky PLL eliminates quantized MIDI step wobble.
        if (isCoasting && vdjRotAvailable && targetDeg !== null) {
          const inertia = jogInertiaRef.current[deckNum];
          const predicted =
            (jogAnglesRef.current[deckNum] + (inertia.velRadSec * 180) / Math.PI * dt + 360) % 360;
          let err = (targetDeg - predicted) % 360;
          if (err > 180) err -= 360;
          if (err < -180) err += 360;
          const pull = Math.abs(err) > 26 ? 18 : 6;
          jogAnglesRef.current[deckNum] = (predicted + err * Math.min(1, dt * pull) + 360) % 360;
          lastAppliedRotRef.current[deckNum] = targetDeg;
          lastAppliedRotAtRef.current[deckNum] = targetAt;
        } else if (isTouched && vdjRotAvailable && targetDeg !== null) {
          let err = (targetDeg - jogAnglesRef.current[deckNum]) % 360;
          if (err > 180) err -= 360;
          if (err < -180) err += 360;
          jogAnglesRef.current[deckNum] =
            Math.abs(err) < 0.25
              ? targetDeg
              : (jogAnglesRef.current[deckNum] + err * Math.min(1, dt * 24) + 360) % 360;
          lastAppliedRotRef.current[deckNum] = targetDeg;
          lastAppliedRotAtRef.current[deckNum] = targetAt;
        } else if (!isTouched && targetDeg !== null) {
          if (targetAt !== lastAppliedRotAtRef.current[deckNum]) {
            const prevTarget = lastAppliedRotRef.current[deckNum];
            const prevAt = lastAppliedRotAtRef.current[deckNum];
            let acceptSample = true;

            if (prevTarget !== null && prevAt > 0) {
              let deltaDeg = (targetDeg - prevTarget) % 360;
              if (deltaDeg > 180) deltaDeg -= 360;
              if (deltaDeg < -180) deltaDeg += 360;
              const dtSec = (targetAt - prevAt) / 1000;

              // Ignore 1-3 step backward MIDI glitches from VirtualDJ during normal forward playback
              // (e.g. live Deck 2 trace: 69 -> 72 -> 71 -> 76 in 1ms!)
              if (isPlaying && deltaDeg > -10 && deltaDeg < 0) {
                acceptSample = false;
              } else if (Math.abs(deltaDeg) > 45 || dtSec > 0.7) {
                // Seek, scratch jump, or resume after pause: snap cleanly with no velocity spike
                jogAnglesRef.current[deckNum] = targetDeg;
                jogVelocityRef.current[deckNum] = isPlaying ? playbackDegPerSec : 0;
              } else if (dtSec >= 0.020 && Math.abs(deltaDeg) >= 2) {
                const rawVel = deltaDeg / dtSec;
                if (Math.abs(rawVel) < 480) {
                  const prevVel = jogVelocityRef.current[deckNum];
                  // Heavy smoothing filters out MIDI integer quantization & 23-69ms arrival jitter
                  jogVelocityRef.current[deckNum] =
                    Math.abs(prevVel) < 10 ? rawVel : prevVel * 0.94 + rawVel * 0.06;
                }
              }
            } else {
              jogAnglesRef.current[deckNum] = targetDeg;
            }

            if (acceptSample) {
              lastAppliedRotRef.current[deckNum] = targetDeg;
              lastAppliedRotAtRef.current[deckNum] = targetAt;
            }
          }

          const ageMs = now - lastAppliedRotAtRef.current[deckNum];
          const rotIsLive = (isPlaying || ageMs < 240) && ageMs < 600 && Math.abs(jogVelocityRef.current[deckNum]) > 5;

          if (rotIsLive) {
            const velUse = isPlaying ? jogVelocityRef.current[deckNum] : jogVelocityRef.current[deckNum];
            const predicted = (jogAnglesRef.current[deckNum] + velUse * dt + 360) % 360;
            const anchorDeg = lastAppliedRotRef.current[deckNum] ?? targetDeg;
            let err = (anchorDeg - predicted) % 360;
            if (err > 180) err -= 360;
            if (err < -180) err += 360;

            if (Math.abs(err) > 40) {
              // Large jump (seek/cue) — follow right away
              jogAnglesRef.current[deckNum] = anchorDeg;
            } else {
              // Gentle phase-lock pull absorbs 23-69ms jitter with ZERO stutter or glitch
              jogAnglesRef.current[deckNum] = (predicted + err * Math.min(1, dt * 2.0) + 360) % 360;
            }
          } else {
            jogVelocityRef.current[deckNum] = 0;
            if (ageMs > 900) {
              lastAppliedRotRef.current[deckNum] = targetDeg;
            }
            const anchorDeg = lastAppliedRotRef.current[deckNum] ?? targetDeg;
            let err = (anchorDeg - jogAnglesRef.current[deckNum]) % 360;
            if (err > 180) err -= 360;
            if (err < -180) err += 360;
            jogAnglesRef.current[deckNum] =
              Math.abs(err) < 0.2
                ? anchorDeg
                : (jogAnglesRef.current[deckNum] + err * Math.min(1, dt * 20) + 360) % 360;
          }
        }

        const vdjRotFresh = targetDeg !== null && now - targetAt < 350 && isPlaying;

        // Mirror relative jog spin from peer (Phone <-> Laptop) even when a deck is empty
        const pendingPeerJog = fb.peerJogDelta[deckNum];
        if (pendingPeerJog !== 0) {
          fb.peerJogDelta[deckNum] = 0;
          if (!lockedSet.has(jogId) && !vdjRotFresh) {
            jogAnglesRef.current[deckNum] =
              (jogAnglesRef.current[deckNum] + (pendingPeerJog / BASE_JOG_TICKS_PER_REV) * 360 + 360) % 360;
          }
        }

        const svgEl = jogSvgRefs.current[deckNum];
        if (svgEl) {
          svgEl.style.transform = `rotate(${jogAnglesRef.current[deckNum].toFixed(2)}deg) translateZ(0)`;
        }

        // Volume- & Crossfader-scaled 3-Stem Audio-Reactive Platter Rings (GPU opacity only):
        // - Scaled strictly by the live channel volume fader (0..1) AND crossfader curve so
        //   max volume = full effect, low volume = low effect, volume 0 = completely OFF.
        // - Separate concentric rings driven by real VirtualDJ stems:
        //     * Outer rim  : Drums / Rhythm (`get_level 'Rhythm'`, CC 36/46) w/ overall mix fallback
        //     * Mid ring   : Hi-Hat         (`get_level 'HiHat'`,  CC 37/47)
        //     * Inner ring : Instruments    (`get_level 'Melody'`, CC 38/48)
        const syncNow = fb.sync[deckNum];
        if (syncNow) {
          lastSyncSeenAtRef.current[deckNum] = now;
        }

        const volId = deckNum === 1 ? 'd1-vol' : 'd2-vol';
        const volFactor = Math.max(0, Math.min(1, (valuesRef.current[volId] ?? 127) / 127));
        const xfVal = valuesRef.current['crossfader'] ?? 64;
        const xfFactor =
          deckNum === 1
            ? xfVal <= 64
              ? 1
              : Math.max(0, 1 - (xfVal - 64) / 63)
            : xfVal >= 64
              ? 1
              : Math.max(0, xfVal / 64);
        const outputGain = volFactor * xfFactor;

        const wave = fb.waveforms[deckNum];
        const hasWave = Boolean(wave && wave.low.length > 0 && wave.durationSeconds > 0);

        // Keep frame-accurate waveform playhead synced to VirtualDJ (same zero-jitter math as WaveformView)
        if (hasWave && wave) {
          const rawPos = fb.position[deckNum] ?? 0;

          // Immediately reset sync state whenever a new song waveform loads
          if (wave.updatedAt !== waveUpdatedAtRef.current[deckNum]) {
            waveUpdatedAtRef.current[deckNum] = wave.updatedAt;
            wavePosRef.current[deckNum] = rawPos;
            waveLastRawPosRef.current[deckNum] = rawPos;
            waveLastIdxRef.current[deckNum] = -1;
          }

          if (isPlaying) {
            const baseBpm = fb.track[deckNum]?.bpm;
            const liveBpm = fb.bpm[deckNum];
            let rate = 1;
            if (baseBpm && liveBpm && baseBpm > 40 && liveBpm > 40) {
              rate = Math.max(0.1, Math.min(2.5, liveBpm / baseBpm));
            } else {
              const pVal = valuesRef.current[deckNum === 1 ? 'd1-pitch' : 'd2-pitch'] ?? 64;
              const pPct = ((pVal - 64) / 63) * (fb.pitchRange || 50);
              rate = Math.max(0.1, Math.min(2.5, 1 + pPct / 100));
            }
            wavePosRef.current[deckNum] = Math.min(
              1,
              wavePosRef.current[deckNum] + (dt * rate) / wave.durationSeconds
            );
          }
          if (Math.abs(rawPos - waveLastRawPosRef.current[deckNum]) > 0.0001) {
            const isStepFwd =
              rawPos > waveLastRawPosRef.current[deckNum] &&
              rawPos - waveLastRawPosRef.current[deckNum] < 0.02;
            const vdjTruePos = isStepFwd ? Math.max(0, rawPos - 0.5 / 127) : rawPos;
            const err = vdjTruePos - wavePosRef.current[deckNum];
            if (Math.abs(err) > 0.045 || waveLastRawPosRef.current[deckNum] === 0) {
              wavePosRef.current[deckNum] = vdjTruePos;
              waveLastIdxRef.current[deckNum] = -1;
            } else if (err > 0) {
              wavePosRef.current[deckNum] += err * 0.12;
            } else if (!isPlaying) {
              wavePosRef.current[deckNum] += err * 0.18;
            }
            waveLastRawPosRef.current[deckNum] = rawPos;
          }
        }

        const stemFresh = isPlaying && now - fb.lastStemLevelAt[deckNum] < 650;

        // Prefer ultra-accurate 10,000-bucket real waveform bands (zero MIDI lag!) when loaded;
        // automatically fall back to live VirtualDJ MIDI stem meters otherwise (e.g. streaming tracks).
        let kickTarget = 0;
        let hatTarget = 0;
        let melTarget = 0;

        const stemPadOn = (note: number) =>
          fb.hasPadFeedback[deckNum] ? fb.pads[note] !== false : localPadsRef.current[note] !== false;
        const drumsPadNote = deckNum === 1 ? 39 : 59;
        const instPadNote = deckNum === 1 ? 40 : 60;
        const bassPadNote = deckNum === 1 ? 41 : 61;

        const drumsOn = stemPadOn(drumsPadNote);
        const instOn = stemPadOn(instPadNote);
        const bassOn = stemPadOn(bassPadNote);

        // Stem EQ knob scaling (0 = muted, 64 = neutral 1.0x, 127 = gentle boost 1.2x)
        const knobGain = (id: string) => {
          const v = valuesRef.current[id] ?? 64;
          if (v <= 2) return 0;
          return Math.min(1.2, v / 64);
        };
        const pfx = deckNum === 1 ? 'd1' : 'd2';
        const kickGate = drumsOn ? knobGain(`${pfx}-stem-kick`) : 0;
        const hatGate = drumsOn ? knobGain(`${pfx}-stem-hihat`) : 0;
        const instGate = instOn ? knobGain(`${pfx}-stem-instru`) : 0;
        const bassGate = bassOn ? knobGain(`${pfx}-stem-bass`) : 0;
        const anyAudibleStem = kickGate > 0 || hatGate > 0 || instGate > 0 || bassGate > 0;

        if (isPlaying && hasWave && wave) {
          const n = wave.low.length;
          const idx = Math.max(0, Math.min(n - 1, Math.floor(wavePosRef.current[deckNum] * (n - 1))));
          const prevIdx = waveLastIdxRef.current[deckNum];
          waveLastIdxRef.current[deckNum] = idx;

          // Max-pool every bucket crossed since the previous frame so NO kick, clap, or hi-hat peak is ever skipped!
          const startIdx = prevIdx >= 0 && prevIdx <= idx && idx - prevIdx <= 24 ? prevIdx : idx;
          let peakLow = 0;
          let peakMid = 0;
          let peakHigh = 0;
          for (let k = startIdx; k <= idx; k++) {
            const l = wave.low[k];
            if (l > peakLow) peakLow = l;
            if (wave.mid.length > k) {
              const m = wave.mid[k];
              if (m > peakMid) peakMid = m;
            }
            if (wave.high.length > k) {
              const h = wave.high[k];
              if (h > peakHigh) peakHigh = h;
            }
          }
          const wLow = peakLow * (1 / 255);
          const wMid = (wave.mid.length > idx ? peakMid : peakLow) * (1 / 255);
          const wHigh = peakHigh * (1 / 255);

          // 1. Middle crisp WHITE ring (Low/Kick punch from exact real waveform — punchy & sensitive!)
          if (kickGate > 0 && wLow > 0.22) {
            const normK = (wLow - 0.22) / 0.78;
            kickTarget = Math.min(1, Math.pow(normK, 1.15) * 1.15) * Math.min(1, kickGate) * outputGain;
          }

          // 2. Inner Sky/Rose ring (crisp High transients: hi-hats, claps, snares)
          if (hatGate > 0 && wHigh > 0.18) {
            const normH = (wHigh - 0.18) / 0.82;
            hatTarget = Math.min(1, Math.pow(normH, 0.85) * 1.2) * Math.min(1, hatGate) * outputGain;
          }

          // 3. Outer Cyan/Violet bezel (Mid/Bass body)
          const melGate = Math.max(instGate, bassGate * 0.85);
          if (melGate > 0 && wMid > 0.08) {
            const normM = (wMid - 0.08) / 0.92;
            melTarget = Math.min(1, Math.pow(normM, 0.80) * 1.1) * Math.min(1, melGate) * outputGain;
          }
        } else {
          // Pure isolated VirtualDJ Stems 2.0 MIDI fallback
          const kickRaw = stemFresh ? fb.stemLevels[deckNum].kick : 0;
          const hihatRaw = stemFresh ? fb.stemLevels[deckNum].hihat : 0;
          const instruRaw = stemFresh ? fb.stemLevels[deckNum].instru : 0;
          const bassRaw = stemFresh ? fb.stemLevels[deckNum].bass : 0;

          if (isPlaying && kickGate > 0 && kickRaw >= 0.025) {
            const normKick = Math.max(0, Math.min(1, (kickRaw - 0.025) / 0.36));
            kickTarget = Math.pow(normKick, 1.55) * Math.min(1, kickGate) * outputGain;
          }

          if (isPlaying && hatGate > 0 && hihatRaw >= 0.005) {
            hatTarget =
              Math.min(1, Math.pow(hihatRaw / 0.024, 0.65)) *
              Math.min(1, hatGate) *
              outputGain;
          }

          const instLevel = instGate > 0 && instruRaw >= 0.025
            ? Math.max(0, Math.min(1, (instruRaw - 0.025) / 0.36)) * Math.min(1, instGate)
            : 0;
          const bassLevel = bassGate > 0 && bassRaw >= 0.025
            ? Math.max(0, Math.min(1, (bassRaw - 0.025) / 0.36)) * Math.min(1, bassGate)
            : 0;
          melTarget =
            isPlaying && (instLevel > 0 || bassLevel > 0)
              ? Math.min(1, Math.max(instLevel, bassLevel * 0.88)) * outputGain * 0.88
              : 0;
        }

        // Crisp attack on real drum/hi-hat hits, smooth natural decay
        const smoothRing = (cur: number, target: number, attack: number, decay: number) =>
          target > cur
            ? cur + (target - cur) * Math.min(1, dt * attack)
            : Math.max(target, cur - dt * decay);

        beatGlowRef.current[deckNum] =
          instGate <= 0 && bassGate <= 0
            ? 0
            : smoothRing(beatGlowRef.current[deckNum], melTarget, 24, 4.8);
        hihatGlowRef.current[deckNum] =
          kickGate <= 0 ? 0 : smoothRing(hihatGlowRef.current[deckNum], kickTarget, 52, 8.2);
        instruGlowRef.current[deckNum] =
          hatGate <= 0 ? 0 : smoothRing(instruGlowRef.current[deckNum], hatTarget, 65, 7.5);

        // Zero instantly when volume/crossfader/stems are off
        if (outputGain <= 0.005 || !anyAudibleStem || !isPlaying) {
          beatGlowRef.current[deckNum] = 0;
          hihatGlowRef.current[deckNum] = 0;
          instruGlowRef.current[deckNum] = 0;
        }

        const touchBase = isTouched ? 0.22 : 0;
        const glowEl = jogGlowRefs.current[deckNum];
        if (glowEl) {
          const next = Math.min(1, touchBase + beatGlowRef.current[deckNum]).toFixed(2);
          const ck = `gl-d-${deckNum}`;
          if (renderCacheRef.current[ck] !== next) {
            renderCacheRef.current[ck] = next;
            glowEl.style.opacity = next;
          }
        }
        const hihatEl = jogHihatGlowRefs.current[deckNum];
        if (hihatEl) {
          const next = Math.min(1, hihatGlowRef.current[deckNum]).toFixed(2);
          const ck = `gl-h-${deckNum}`;
          if (renderCacheRef.current[ck] !== next) {
            renderCacheRef.current[ck] = next;
            hihatEl.style.opacity = next;
          }
        }
        const instruEl = jogInstruGlowRefs.current[deckNum];
        if (instruEl) {
          const next = Math.min(0.95, instruGlowRef.current[deckNum]).toFixed(2);
          const ck = `gl-i-${deckNum}`;
          if (renderCacheRef.current[ck] !== next) {
            renderCacheRef.current[ck] = next;
            instruEl.style.opacity = next;
          }
        }

        // Update platter border only when state flips (no boxShadow repaint every frame)
        const jogStateKey = `${isTouched ? 1 : 0}-${isPlaying ? 1 : 0}`;
        const jogCacheKey = `jogWrap-${deckNum}`;
        if (renderCacheRef.current[jogCacheKey] !== jogStateKey) {
          renderCacheRef.current[jogCacheKey] = jogStateKey;
          const wrapEl = jogWrapRefs.current[deckNum];
          if (wrapEl) {
            const isCyan = deckNum === 1;
            const hex = isCyan ? '#22d3ee' : '#a78bfa';

            if (isTouched) {
              wrapEl.style.borderColor = hex;
            } else if (isPlaying) {
              wrapEl.style.borderColor = isCyan ? 'rgba(34,211,238,0.58)' : 'rgba(167,139,250,0.58)';
            } else {
              wrapEl.style.borderColor = 'rgba(255, 255, 255, 0.11)';
            }
          }
        }

        const bpmStr = effectiveBpm !== null ? effectiveBpm.toFixed(2) : '--.--';
        const bpmCacheKey = `bpm-${deckNum}`;
        if (renderCacheRef.current[bpmCacheKey] !== bpmStr) {
          renderCacheRef.current[bpmCacheKey] = bpmStr;
          const bpmEl = jogBpmRefs.current[deckNum];
          if (bpmEl) bpmEl.textContent = bpmStr;
        }

        const dotStateKey = `${isTouched ? 't' : isPlaying ? 'p' : 'i'}`;
        const dotCacheKey = `dot-${deckNum}`;
        if (renderCacheRef.current[dotCacheKey] !== dotStateKey) {
          renderCacheRef.current[dotCacheKey] = dotStateKey;
          const dotEl = jogDotRefs.current[deckNum];
          if (dotEl) {
            const hex = deckNum === 1 ? '#22d3ee' : '#a78bfa';
            dotEl.style.backgroundColor = isTouched ? hex : isPlaying ? '#34d399' : '#52525b';
            dotEl.style.boxShadow = isTouched ? `0 0 8px ${hex}` : isPlaying ? '0 0 8px #34d399' : 'none';
          }
        }

        const statusStr = isTouched
          ? 'Touch'
          : vdjRotFresh
            ? 'Live'
            : isPlaying
              ? 'Playing'
              : 'Ready';
        const statusCacheKey = `status-${deckNum}`;
        if (renderCacheRef.current[statusCacheKey] !== statusStr) {
          renderCacheRef.current[statusCacheKey] = statusStr;
          const statusEl = jogStatusRefs.current[deckNum];
          if (statusEl) statusEl.textContent = statusStr;
        }

        const hintStr = isDeckEmpty
          ? 'NO TRACK'
          : liveTrack?.title || (isPlaying ? 'PLAYING' : 'PAUSED');
        const hintCacheKey = `hint-${deckNum}`;
        if (renderCacheRef.current[hintCacheKey] !== hintStr) {
          renderCacheRef.current[hintCacheKey] = hintStr;
          const hintEl = jogHintRefs.current[deckNum];
          if (hintEl) hintEl.textContent = hintStr;
        }
      }

      // 1b. Update Performance Pad Bank Tabs & 4 Pads per Deck
      for (const item of PAD_HIT_DEFS) {
        const activeBank = padBankRef.current[item.deck];

        if (item.kind === 'pad-tab' && item.bank) {
          const el = padTabRefs.current[item.id];
          if (!el) continue;
          const selected = activeBank === item.bank;
          const primed = Boolean(sensitivityRef.current.safeTouch) && (armedUntilRef.current[item.id] ?? 0) > now;
          const bankColor =
            item.bank === 'cues' ? '#22d3ee' : item.bank === 'loops' ? '#34d399' : '#fb923c';
          el.style.borderColor = primed
            ? 'rgba(251,191,36,0.8)'
            : selected
              ? `${bankColor}88`
              : 'rgba(255,255,255,0.08)';
          el.style.backgroundColor = primed
            ? 'rgba(245,158,11,0.18)'
            : selected
              ? `${bankColor}22`
              : 'rgba(255,255,255,0.02)';
          el.style.color = primed ? '#fde68a' : selected ? '#ffffff' : '#71717a';
          continue;
        }

        if (item.kind === 'pad' && item.slot !== undefined) {
          const def = PAD_BANKS[item.deck][activeBank][item.slot];
          const isPressed = lockedSet.has(item.id) || Boolean(fb.peerPressed[def.note]);
          const isPrimed = Boolean(sensitivityRef.current.safeTouch) && (armedUntilRef.current[item.id] ?? 0) > now;
          const isLedOn = fb.hasPadFeedback[item.deck]
            ? Boolean(fb.pads[def.note])
            : Boolean(localPadsRef.current[def.note]);
          const isClearFlash = (padClearFlashUntilRef.current[def.note] ?? 0) > now;
          const lit = (isPressed && !isPrimed) || isLedOn || isClearFlash;
          const isPadOff = !lit;

          const wrap = padWrapRefs.current[item.id];
          if (wrap) {
            wrap.style.borderColor = isClearFlash || isPrimed
              ? 'rgba(251,191,36,0.78)'
              : lit
                ? `${def.color}aa`
                : 'rgba(255,255,255,0.08)';
            wrap.style.background = isClearFlash || isPrimed
              ? 'rgba(245,158,11,0.20)'
              : lit
                ? def.bg
                : 'rgba(255,255,255,0.015)';
            wrap.style.boxShadow = isClearFlash || isPrimed
              ? '0 0 22px -6px rgba(251,191,36,0.60)'
              : lit
                ? `0 0 22px -8px ${def.glow}, inset 0 1px 0 rgba(255,255,255,0.16)`
                : 'inset 0 1px 0 rgba(255,255,255,0.04)';
            wrap.style.transform = isPressed ? 'scale(0.95)' : 'scale(1)';
          }
          const lbl = padLabelRefs.current[item.id];
          if (lbl) {
            lbl.textContent = isClearFlash ? 'CLEAR' : def.label;
            lbl.style.color = isClearFlash || isPrimed ? '#fde68a' : lit ? '#ffffff' : isPadOff ? '#52525b' : '#d4d4d8';
          }
          const sub = padSubRefs.current[item.id];
          if (sub) {
            if (isPrimed) {
              sub.textContent = 'TAP 2×';
              sub.style.color = '#fbbf24';
            } else if (isPhoneMode) {
              sub.textContent = activeBank === 'cues' && isLedOn ? 'HOLD CLR' : '';
              sub.style.color = lit ? def.color : '#71717a';
            } else {
              sub.textContent = activeBank === 'cues' && isLedOn ? 'HOLD CLR' : def.sublabel;
              sub.style.color = lit ? def.color : '#71717a';
            }
          }
        }
      }

      // 2. Update Knobs, Faders, and Transport Buttons directly
      for (let i = 0; i < DECK_CONTROLS.length; i++) {
        const ctrl = DECK_CONTROLS[i];
        if (ctrl.kind === 'jog') continue;

        const val = valuesRef.current[ctrl.id] ?? ctrl.defaultValue;
        const isCtrlLocked = lockedSet.has(ctrl.id);
        const isArmed = Boolean(sensitivityRef.current.safeTouch) && (armedUntilRef.current[ctrl.id] ?? 0) > now;
        const isFlash = (resetFlashUntilRef.current[ctrl.id] ?? 0) > now;
        const color = ACCENT_HEX[ctrl.accent];

        if (ctrl.kind === 'knob') {
          const meta = resolveKnobTarget(ctrl.id, activeMixerMode);
          const effId = meta?.controlId ?? ctrl.id;
          const effLabel = meta?.label ?? ctrl.label;
          const effColor = meta?.color ?? color;
          const knobVal = valuesRef.current[effId] ?? ctrl.defaultValue;
          const isKnobArmed =
            Boolean(sensitivityRef.current.safeTouch) && (armedUntilRef.current[effId] ?? 0) > now;
          const isKnobFlash = (resetFlashUntilRef.current[effId] ?? 0) > now;

          const labelEl = knobLabelRefs.current[ctrl.id];
          if (labelEl && renderCacheRef.current[`klbl-${ctrl.id}`] !== `${effLabel}-${activeMixerMode}`) {
            renderCacheRef.current[`klbl-${ctrl.id}`] = `${effLabel}-${activeMixerMode}`;
            labelEl.textContent = effLabel;
            labelEl.style.color = activeMixerMode === 'stems' ? effColor : '#a1a1aa';
          }

          const angle = KNOB_START_DEG + (knobVal / 127) * (KNOB_END_DEG - KNOB_START_DEG);
          const arcEl = knobArcRefs.current[ctrl.id];
          if (arcEl) {
            const path = ctrl.centerDetent
              ? describeArc(KNOB_CX, KNOB_CY, KNOB_RADIUS, 0, angle)
              : describeArc(KNOB_CX, KNOB_CY, KNOB_RADIUS, KNOB_START_DEG, angle);
            arcEl.setAttribute('d', path);
            arcEl.setAttribute('stroke', effColor);
            arcEl.style.filter = isCtrlLocked || isKnobArmed ? `drop-shadow(0 0 5px ${effColor})` : 'none';
          }
          const needleEl = knobNeedleRefs.current[ctrl.id];
          if (needleEl) {
            const end = polarToCartesian(KNOB_CX, KNOB_CY, 15, angle);
            needleEl.setAttribute('x2', end.x.toFixed(2));
            needleEl.setAttribute('y2', end.y.toFixed(2));
            const centered = ctrl.centerDetent && Math.abs(knobVal - 64) <= 1;
            needleEl.setAttribute('stroke', centered ? '#a1a1aa' : effColor);
          }
          const circleEl = knobCircleRefs.current[ctrl.id];
          if (circleEl) {
            circleEl.setAttribute('stroke', isCtrlLocked || isKnobArmed ? effColor : 'rgba(255,255,255,0.14)');
            circleEl.setAttribute('stroke-width', isCtrlLocked || isKnobArmed ? '1.6' : '1.1');
          }
          const wrapEl = knobWrapRefs.current[ctrl.id];
          if (wrapEl) {
            wrapEl.style.borderColor = isKnobArmed
              ? `${effColor}aa`
              : isCtrlLocked
                ? 'rgba(255,255,255,0.28)'
                : isKnobFlash
                  ? 'rgba(34,211,238,0.45)'
                  : 'rgba(255,255,255,0.06)';
            wrapEl.style.backgroundColor = isKnobArmed
              ? 'rgba(255,255,255,0.08)'
              : isCtrlLocked
                ? 'rgba(255,255,255,0.045)'
                : isKnobFlash
                  ? 'rgba(6,182,212,0.10)'
                  : 'rgba(255,255,255,0.018)';
            wrapEl.style.boxShadow = isKnobArmed || isCtrlLocked ? `0 0 22px -8px ${effColor}` : 'none';
          }
          const textEl = knobTextRefs.current[ctrl.id];
          if (textEl) {
            textEl.textContent = isKnobFlash
              ? '64'
              : isKnobArmed
                ? `Hold ${knobVal}`
                : `${knobVal}`;
          }
          continue;
        }

        if (ctrl.kind === 'fader-v' || ctrl.kind === 'fader-h') {
          const pct = (val / 127) * 100;
          const wrapEl = faderWrapRefs.current[ctrl.id];
          if (wrapEl) {
            wrapEl.style.borderColor = isArmed
              ? `${color}aa`
              : isCtrlLocked
                ? 'rgba(255,255,255,0.28)'
                : isFlash
                  ? 'rgba(34,211,238,0.45)'
                  : 'rgba(255,255,255,0.07)';
            wrapEl.style.backgroundColor = isArmed
              ? 'rgba(255,255,255,0.07)'
              : isCtrlLocked
                ? 'rgba(255,255,255,0.045)'
                : isFlash
                  ? 'rgba(6,182,212,0.10)'
                  : 'rgba(255,255,255,0.02)';
            wrapEl.style.boxShadow = isArmed || isCtrlLocked ? `0 0 24px -10px ${color}` : 'none';
          }
          const capEl = faderCapRefs.current[ctrl.id];
          const fillEl = faderFillRefs.current[ctrl.id];
          const lineEl = faderLineRefs.current[ctrl.id];
          if (ctrl.kind === 'fader-h') {
            if (capEl) {
              capEl.style.left = `${pct.toFixed(2)}%`;
              capEl.style.borderColor = isCtrlLocked ? '#ffffff' : 'rgba(255,255,255,0.28)';
            }
            if (fillEl) {
              fillEl.style.left = `${Math.min(50, pct).toFixed(2)}%`;
              fillEl.style.width = `${Math.abs(pct - 50).toFixed(2)}%`;
              fillEl.style.background =
                pct < 50
                  ? 'linear-gradient(90deg, rgba(34,211,238,0.85), rgba(34,211,238,0.25))'
                  : 'linear-gradient(90deg, rgba(167,139,250,0.25), rgba(167,139,250,0.85))';
            }
          } else {
            if (capEl) {
              capEl.style.bottom = `${pct.toFixed(2)}%`;
              capEl.style.borderColor = isCtrlLocked ? color : 'rgba(255,255,255,0.28)';
            }
            if (lineEl) {
              lineEl.style.backgroundColor = isCtrlLocked ? '#ffffff' : color;
            }
            if (fillEl) {
              if (ctrl.centerDetent) {
                fillEl.style.bottom = `${Math.min(50, pct).toFixed(2)}%`;
                fillEl.style.height = `${Math.abs(pct - 50).toFixed(2)}%`;
              } else {
                fillEl.style.bottom = '0%';
                fillEl.style.height = `${pct.toFixed(2)}%`;
              }
            }
          }
          const textEl = faderTextRefs.current[ctrl.id];
          if (textEl) {
            textEl.textContent =
              ctrl.kind === 'fader-h'
                ? isFlash
                  ? 'Center'
                  : `${val}`
                : isFlash
                  ? '64'
                  : `${val}`;
          }
          continue;
        }

        // Transport buttons (keep Sync STEADY instead of strobing on every beat — the jog halo pulses!)
        const deckNum = ctrl.deck === 1 ? 1 : 2;
        const syncSteady = fb.sync[deckNum] || now - lastSyncSeenAtRef.current[deckNum] < 1300;
        const ledActive =
          ctrl.label === 'PLAY'
            ? fb.hasLedFeedback[deckNum]
              ? fb.play[deckNum]
              : localPlayingRef.current[deckNum]
            : ctrl.label === 'CUE'
              ? fb.cue[deckNum]
              : syncSteady;

        const isPeerBtnPressed = ctrl.note !== undefined && Boolean(fb.peerPressed[ctrl.note]);
        const lit = (isCtrlLocked && !isArmed) || isPeerBtnPressed || ledActive;
        const wrapEl = btnWrapRefs.current[ctrl.id];
        if (wrapEl) {
          const glow =
            ctrl.accent === 'emerald'
              ? 'rgba(52,211,153,0.55)'
              : ctrl.accent === 'amber'
                ? 'rgba(251,191,36,0.55)'
                : ctrl.accent === 'violet'
                  ? 'rgba(167,139,250,0.55)'
                  : 'rgba(34,211,238,0.55)';
          const bg =
            ctrl.accent === 'emerald'
              ? 'rgba(16,185,129,0.20)'
              : ctrl.accent === 'amber'
                ? 'rgba(245,158,11,0.20)'
                : ctrl.accent === 'violet'
                  ? 'rgba(139,92,246,0.20)'
                  : 'rgba(6,182,212,0.20)';
          wrapEl.style.borderColor = isArmed
            ? 'rgba(251,191,36,0.8)'
            : lit
              ? `${color}99`
              : 'rgba(255,255,255,0.09)';
          wrapEl.style.background = isArmed
            ? 'rgba(245,158,11,0.16)'
            : lit
              ? bg
              : 'linear-gradient(180deg, rgba(255,255,255,0.045) 0%, rgba(255,255,255,0.015) 100%)';
          wrapEl.style.boxShadow = isArmed
            ? '0 0 22px -6px rgba(251,191,36,0.55)'
            : lit
              ? `0 0 28px -8px ${glow}, inset 0 1px 0 rgba(255,255,255,0.18)`
              : 'inset 0 1px 0 rgba(255,255,255,0.06)';
          wrapEl.style.transform = isCtrlLocked ? 'scale(0.97)' : 'scale(1)';
        }
        const iconWrap = btnIconWrapRefs.current[ctrl.id];
        if (iconWrap) iconWrap.style.color = isArmed ? '#fbbf24' : lit ? color : '#a1a1aa';
        const labelEl = btnLabelRefs.current[ctrl.id];
        if (labelEl) {
          const niceLabel = ctrl.label === 'PLAY' ? 'Play' : ctrl.label === 'CUE' ? 'Cue' : 'Sync';
          labelEl.textContent = isArmed ? 'Tap 2×' : niceLabel;
          labelEl.style.color = isArmed ? '#fde68a' : lit ? '#ffffff' : '#d4d4d8';
        }
      }

      // 3. Update pooled glowing finger cursors
      const contacts = activeContactsRef.current;
      let visibleCount = 0;
      for (let i = 0; i < MAX_CURSORS; i++) {
        const node = cursorPoolRefs.current[i];
        if (!node) continue;

        const c = contacts[i];
        if (!c || !c.isDown) {
          node.style.display = 'none';
          continue;
        }

        visibleCount++;
        const color = FINGER_COLORS[Math.abs(c.contactId) % FINGER_COLORS.length];
        const lockedId = locks.get(c.contactId)?.controlId ?? null;

        node.style.display = 'block';
        node.style.left = `${(c.x * 100).toFixed(2)}%`;
        node.style.top = `${(c.y * 100).toFixed(2)}%`;

        const bloom = cursorBloomRefs.current[i];
        if (bloom) {
          const size = lockedId ? 64 : 46;
          bloom.style.width = `${size}px`;
          bloom.style.height = `${size}px`;
          bloom.style.background = `radial-gradient(circle, ${color}55 0%, transparent 70%)`;
        }
        const ring = cursorRingRefs.current[i];
        if (ring) {
          ring.style.borderColor = color;
          ring.style.boxShadow = `0 0 18px ${color}aa, inset 0 0 8px ${color}66`;
        }
        const idEl = cursorIdRefs.current[i];
        if (idEl) {
          idEl.textContent = String(c.contactId);
          idEl.style.color = color;
        }
        const tag = cursorTagRefs.current[i];
        if (tag) {
          if (lockedId) {
            tag.style.display = 'block';
            tag.textContent = lockedId;
            tag.style.color = color;
            tag.style.borderColor = `${color}55`;
          } else {
            tag.style.display = 'none';
          }
        }
      }

      if (previewTipRef.current) {
        previewTipRef.current.style.display =
          !isHosted && !isPhoneMode && visibleCount === 0 ? 'block' : 'none';
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(rafId);
  }, [feedbackRef, isHosted, sensitivityRef]);

  // Native multi-touch handler for Android phones & tablets (up to 10 simultaneous fingers)
  const handleTouchEvent = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (isHosted || !surfaceRef.current) return;
    const rect = surfaceRef.current.getBoundingClientRect();
    const list: TouchContact[] = [];
    for (let i = 0; i < e.touches.length; i++) {
      const t = e.touches[i];
      const x = Math.min(1, Math.max(0, (t.clientX - rect.left) / rect.width));
      const y = Math.min(1, Math.max(0, (t.clientY - rect.top) / rect.height));
      list.push({ contactId: t.identifier, x, y, isDown: true });
    }
    previewContactsRef.current = list;
    processContacts(list);
  };

  // Browser preview pointer helpers (desktop browser outside WebView2)
  const updatePreviewPointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (isHosted || isPhoneMode || !surfaceRef.current) return;
    const rect = surfaceRef.current.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    const id = e.pointerId % 10;

    const next = previewContactsRef.current.filter((c) => c.contactId !== id);
    next.push({ contactId: id, x, y, isDown: true });
    previewContactsRef.current = next;
    processContacts(next);
  };

  const removePreviewPointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (isHosted || isPhoneMode) return;
    const id = e.pointerId % 10;
    const next = previewContactsRef.current.filter((c) => c.contactId !== id);
    previewContactsRef.current = next;
    processContacts(next);
  };

  return (
    <section className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
      <div
        ref={surfaceRef}
        onTouchStart={isPhoneMode ? handleTouchEvent : undefined}
        onTouchMove={isPhoneMode ? handleTouchEvent : undefined}
        onTouchEnd={isPhoneMode ? handleTouchEvent : undefined}
        onTouchCancel={isPhoneMode ? handleTouchEvent : undefined}
        onPointerDown={(e) => {
          if (!isHosted && !isPhoneMode) {
            e.currentTarget.setPointerCapture(e.pointerId);
            updatePreviewPointer(e);
          }
        }}
        onPointerMove={(e) => {
          if (!isHosted && !isPhoneMode && e.buttons > 0) updatePreviewPointer(e);
        }}
        onPointerUp={removePreviewPointer}
        onPointerCancel={removePreviewPointer}
        className={`glass-panel touch-surface relative shrink-0 overflow-hidden transition-colors duration-300 ${
          isPhoneMode ? 'h-full w-full rounded-[32px]' : 'rounded-[24px]'
        } ${
          isLocked
            ? 'border-amber-400/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_0_80px_-28px_rgba(245,158,11,0.35)]'
            : ''
        }`}
        style={
          isPhoneMode
            ? {
                background:
                  'radial-gradient(45% 65% at 18% 40%, rgba(34,211,238,0.045) 0%, transparent 70%), radial-gradient(45% 65% at 82% 40%, rgba(167,139,250,0.045) 0%, transparent 70%), linear-gradient(180deg, rgba(255,255,255,0.025) 0%, rgba(255,255,255,0.008) 100%)',
              }
            : {
                aspectRatio: '16 / 10',
                height: '100%',
                width: 'auto',
                maxWidth: '100%',
                maxHeight: '100%',
                background:
                  'radial-gradient(50% 60% at 19% 40%, rgba(34,211,238,0.045) 0%, transparent 70%), radial-gradient(50% 60% at 81% 40%, rgba(167,139,250,0.045) 0%, transparent 70%), linear-gradient(180deg, rgba(255,255,255,0.03) 0%, rgba(255,255,255,0.01) 100%)',
              }
        }
      >
        {/* Zone separators */}
        <div className="pointer-events-none absolute inset-y-[5%] left-[34.3%] w-px bg-gradient-to-b from-transparent via-white/[0.08] to-transparent" />
        <div className="pointer-events-none absolute inset-y-[5%] left-[65.7%] w-px bg-gradient-to-b from-transparent via-white/[0.08] to-transparent" />

        {/* Deck labels (clean human sans-serif, accurate Ch 1 / Ch 2) */}
        <div className="pointer-events-none absolute left-[8.0%] top-[6.6%] flex w-[25%] items-center justify-between px-1 text-[11px] font-semibold text-cyan-300/90">
          <span>Deck 1</span>
          <span className="text-[10px] font-medium text-zinc-500">Ch 1</span>
        </div>
        {isPhoneMode && (
          <div className="pointer-events-none absolute left-[43.8%] top-[1.8%] w-[12.4%] text-center text-[9px] font-medium text-zinc-500">
            Mixer
          </div>
        )}

        {/* EQ / STEMS Mixer Mode Switch (synced bidirectionally with VirtualDJ) */}
        {MIXER_MODE_BTNS.map((btn) => (
          <button
            key={btn.id}
            type="button"
            ref={(el) => {
              mixerModeBtnRefs.current[btn.mode] = el;
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (!isPhoneMode) triggerMixerMode(btn.mode);
            }}
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute z-20 flex items-center justify-center rounded-md border border-white/10 bg-white/[0.025] text-[9px] font-semibold text-zinc-500 transition-colors duration-150"
            style={{
              left: `${btn.rect.x * 100}%`,
              top: `${btn.rect.y * 100}%`,
              width: `${btn.rect.w * 100}%`,
              height: `${btn.rect.h * 100}%`,
            }}
            title={`Switch VirtualDJ Mixer to ${btn.mode === 'stems' ? 'Stems (INSTRU/HIHAT/VOCAL/KICK/BASS)' : 'Frequency EQ (GAIN/HIGH/MID/LOW/FILTER)'}`}
          >
            {btn.label}
          </button>
        ))}
        <div className="pointer-events-none absolute left-[67.0%] top-[6.6%] flex w-[25%] items-center justify-between px-1 text-[11px] font-semibold text-violet-300/90">
          <span className="text-[10px] font-medium text-zinc-500">Ch 2</span>
          <span>Deck 2</span>
        </div>

        {/* Subtle credit directly below the crossfader */}
        <div
          className={`pointer-events-none absolute left-[36.2%] top-[96.2%] z-10 w-[27.6%] -translate-y-1/2 text-center font-medium leading-none tracking-wide text-zinc-500/80 ${
            isPhoneMode ? 'text-[8px]' : 'text-[9.5px]'
          }`}
        >
          Developed by <span className="text-zinc-300/90">Saril</span>
        </div>

        <div
          ref={(el) => {
            jogHintRefs.current[1] = el;
          }}
          className="pointer-events-none absolute left-[8.0%] top-[12.4%] w-[25%] truncate px-1 text-center text-[11px] font-medium text-zinc-400"
        >
          No track
        </div>
        <div
          ref={(el) => {
            jogHintRefs.current[2] = el;
          }}
          className="pointer-events-none absolute left-[67.0%] top-[12.4%] w-[25%] truncate px-1 text-center text-[11px] font-medium text-zinc-400"
        >
          No track
        </div>

        {/* Performance Pad Bank Tabs & 4 Pads per Deck */}
        {PAD_HIT_DEFS.map((item) => {
          if (item.kind === 'pad-tab') {
            return (
              <div
                key={item.id}
                ref={(el) => {
                  padTabRefs.current[item.id] = el;
                }}
                className="pointer-events-none absolute z-10 flex items-center justify-center rounded-lg border font-mono text-[8px] font-semibold tracking-[0.16em] transition-colors duration-100"
                style={{
                  left: `${item.rect.x * 100}%`,
                  top: `${item.rect.y * 100}%`,
                  width: `${item.rect.w * 100}%`,
                  height: `${item.rect.h * 100}%`,
                }}
              >
                {item.label}
              </div>
            );
          }

          return (
            <div
              key={item.id}
              ref={(el) => {
                padWrapRefs.current[item.id] = el;
              }}
              className="pointer-events-none absolute z-10 flex flex-col items-center justify-center gap-0.5 rounded-xl border border-white/[0.09]"
              style={{
                left: `${item.rect.x * 100}%`,
                top: `${item.rect.y * 100}%`,
                width: `${item.rect.w * 100}%`,
                height: `${item.rect.h * 100}%`,
                transition: 'transform 70ms ease',
              }}
            >
              <span
                ref={(el) => {
                  padLabelRefs.current[item.id] = el;
                }}
                className={`whitespace-nowrap font-mono font-bold text-zinc-200 ${
                  isPhoneMode ? 'text-[8.5px] tracking-[0.04em]' : 'text-[9px] tracking-[0.12em]'
                }`}
              >
                {item.label}
              </span>
              <span
                ref={(el) => {
                  padSubRefs.current[item.id] = el;
                }}
                className="font-mono text-[7px] tracking-wider text-zinc-500"
              />
            </div>
          );
        })}

        {isLocked && (
          <div className="pointer-events-none absolute left-1/2 top-2 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-md border border-amber-500/40 bg-[#1a1408] px-2.5 py-0.5 text-[10px] font-medium text-amber-300">
            <Lock className="h-2.5 w-2.5" />
            <span>Locked</span>
          </div>
        )}

        {/* Controls rendered once; rAF loop mutates transforms/styles directly */}
        {DECK_CONTROLS.map((ctrl) => {
          if (ctrl.kind === 'jog') {
            const deckNum: 1 | 2 = ctrl.deck === 1 ? 1 : 2;
            const strokeMain = deckNum === 1 ? '#22d3ee' : '#a78bfa';

            return (
              <div
                key={ctrl.id}
                className="pointer-events-none absolute z-0 flex items-center justify-center"
                style={{
                  left: `${ctrl.rect.x * 100}%`,
                  top: `${ctrl.rect.y * 100}%`,
                  width: `${ctrl.rect.w * 100}%`,
                  height: `${ctrl.rect.h * 100}%`,
                }}
              >
                <div
                  ref={(el) => {
                    jogWrapRefs.current[deckNum] = el;
                  }}
                  className="relative flex aspect-square h-full max-w-full items-center justify-center overflow-hidden rounded-full border border-white/[0.11]"
                  style={{
                    background:
                      'radial-gradient(circle at 50% 45%, rgba(255,255,255,0.055) 0%, rgba(12,12,14,0.92) 55%, rgba(0,0,0,0.98) 100%)',
                  }}
                >
                  {/* Contained 3-layer smart adaptive beat rings (strictly inside platter bezel) */}
                  {/* 1. Outer bezel rim — Instruments / Melody / Bass energy */}
                  <div
                    ref={(el) => {
                      jogGlowRefs.current[deckNum] = el;
                    }}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-full"
                    style={{
                      opacity: 0,
                      willChange: 'opacity',
                      background:
                        deckNum === 1
                          ? 'radial-gradient(circle closest-side, transparent 86%, rgba(34,211,238,0.22) 91.5%, rgba(34,211,238,0.78) 97.5%, rgba(34,211,238,0.96) 100%)'
                          : 'radial-gradient(circle closest-side, transparent 86%, rgba(167,139,250,0.22) 91.5%, rgba(167,139,250,0.78) 97.5%, rgba(167,139,250,0.96) 100%)',
                    }}
                  />
                  {/* 2. Middle crisp WHITE ring — Kick / Beat impact punch */}
                  <div
                    ref={(el) => {
                      jogHihatGlowRefs.current[deckNum] = el;
                    }}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-full"
                    style={{
                      opacity: 0,
                      willChange: 'opacity',
                      background:
                        deckNum === 1
                          ? 'radial-gradient(circle closest-side, transparent 71%, rgba(255,255,255,0.16) 75%, rgba(255,255,255,0.88) 78.5%, rgba(224,242,254,0.34) 82%, transparent 85%)'
                          : 'radial-gradient(circle closest-side, transparent 71%, rgba(255,255,255,0.16) 75%, rgba(255,255,255,0.88) 78.5%, rgba(237,233,254,0.34) 82%, transparent 85%)',
                    }}
                  />
                  {/* 3. Inner fine sparkle ring — Hi-Hats / Snare tops */}
                  <div
                    ref={(el) => {
                      jogInstruGlowRefs.current[deckNum] = el;
                    }}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-full"
                    style={{
                      opacity: 0,
                      willChange: 'opacity',
                      background:
                        deckNum === 1
                          ? 'radial-gradient(circle closest-side, transparent 56%, rgba(125,211,252,0.28) 60%, rgba(56,189,248,0.96) 64%, rgba(56,189,248,0.34) 68%, transparent 71%)'
                          : 'radial-gradient(circle closest-side, transparent 56%, rgba(245,208,254,0.28) 60%, rgba(232,121,249,0.96) 64%, rgba(232,121,249,0.34) 68%, transparent 71%)',
                    }}
                  />
                  <svg
                    ref={(el) => {
                      jogSvgRefs.current[deckNum] = el;
                    }}
                    viewBox="0 0 200 200"
                    className="absolute inset-0 z-10 h-full w-full"
                    style={{
                      willChange: 'transform',
                      transform: 'translateZ(0)',
                      backfaceVisibility: 'hidden',
                    }}
                  >
                    <circle cx="100" cy="100" r="92" fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
                    <circle cx="100" cy="100" r="82" fill="none" stroke="rgba(255,255,255,0.045)" strokeWidth="1" />
                    <circle cx="100" cy="100" r="72" fill="none" stroke="rgba(255,255,255,0.04)" strokeWidth="1" />
                    <circle
                      cx="100"
                      cy="100"
                      r="86"
                      fill="none"
                      stroke={strokeMain}
                      strokeWidth="2.4"
                      strokeOpacity="0.6"
                      strokeDasharray="110 430"
                      strokeLinecap="round"
                    />
                    <circle
                      cx="100"
                      cy="100"
                      r="86"
                      fill="none"
                      stroke={strokeMain}
                      strokeWidth="1.5"
                      strokeOpacity="0.22"
                      strokeDasharray="40 500"
                      strokeDashoffset="-270"
                      strokeLinecap="round"
                    />
                    {/* Cue marker kept strictly on outer bezel so it never overlaps the center BPM hub */}
                    <line x1="100" y1="6" x2="100" y2="21" stroke={strokeMain} strokeWidth="3.5" strokeLinecap="round" />
                    <circle cx="100" cy="13" r="3" fill="#ffffff" />
                  </svg>

                  <div
                    className={`relative z-10 flex flex-col items-center justify-center overflow-hidden rounded-full border border-white/10 bg-black/90 text-center ${
                      isPhoneMode ? 'h-[64%] w-[64%] px-1' : 'h-[56%] w-[56%]'
                    }`}
                  >
                    <span
                      className={`font-semibold leading-none ${
                        isPhoneMode ? 'text-[7px]' : 'text-[9px]'
                      }`}
                      style={{ color: strokeMain }}
                    >
                      {deckNum === 1 ? 'Deck 1' : 'Deck 2'}
                    </span>
                    <span
                      ref={(el) => {
                        jogBpmRefs.current[deckNum] = el;
                      }}
                      className={`font-mono font-bold leading-none tracking-tight text-white tabular-nums ${
                        isPhoneMode ? 'mt-[2px] text-[13px]' : 'mt-0.5 text-xl sm:text-2xl'
                      }`}
                    >
                      --.--
                    </span>
                    <span
                      className={`font-medium leading-none text-zinc-500 ${
                        isPhoneMode ? 'mt-[2px] text-[6.5px]' : 'mt-1 text-[9px]'
                      }`}
                    >
                      BPM
                    </span>
                    <div
                      className={`flex items-center rounded-full border border-white/[0.07] bg-white/[0.025] font-medium leading-none ${
                        isPhoneMode
                          ? 'mt-[3px] gap-[3px] px-1.5 py-[1px] text-[6.5px]'
                          : 'mt-1.5 gap-1 px-2 py-0.5 text-[8px]'
                      }`}
                    >
                      <span
                        ref={(el) => {
                          jogDotRefs.current[deckNum] = el;
                        }}
                        className={`rounded-full bg-zinc-600 ${
                          isPhoneMode ? 'h-1 w-1' : 'h-1.5 w-1.5'
                        }`}
                      />
                      <span
                        ref={(el) => {
                          jogStatusRefs.current[deckNum] = el;
                        }}
                        className="text-zinc-400"
                      >
                        Ready
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            );
          }

          if (ctrl.kind === 'knob') {
            const color = ACCENT_HEX[ctrl.accent];
            const trackPath = describeArc(KNOB_CX, KNOB_CY, KNOB_RADIUS, KNOB_START_DEG, KNOB_END_DEG);
            return (
              <div
                key={ctrl.id}
                ref={(el) => {
                  knobWrapRefs.current[ctrl.id] = el;
                }}
                className="pointer-events-none absolute flex flex-col items-center justify-between rounded-xl border border-white/[0.06] bg-white/[0.018] py-0.5"
                style={{
                  left: `${ctrl.rect.x * 100}%`,
                  top: `${ctrl.rect.y * 100}%`,
                  width: `${ctrl.rect.w * 100}%`,
                  height: `${ctrl.rect.h * 100}%`,
                }}
              >
                <span
                  ref={(el) => {
                    knobLabelRefs.current[ctrl.id] = el;
                  }}
                  className="font-mono text-[7px] font-semibold leading-none tracking-[0.12em] text-zinc-400"
                >
                  {ctrl.label}
                </span>
                <div className="relative h-[62%] w-full max-w-[60px]">
                  <svg viewBox="0 0 72 72" className="h-full w-full">
                    <path
                      d={trackPath}
                      fill="none"
                      stroke="rgba(255,255,255,0.12)"
                      strokeWidth="3.5"
                      strokeLinecap="round"
                    />
                    {ctrl.centerDetent && (
                      <line
                        x1={KNOB_CX}
                        y1={KNOB_CY - KNOB_RADIUS - 5}
                        x2={KNOB_CX}
                        y2={KNOB_CY - KNOB_RADIUS + 2}
                        stroke="rgba(255,255,255,0.35)"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                      />
                    )}
                    <path
                      ref={(el) => {
                        knobArcRefs.current[ctrl.id] = el;
                      }}
                      d=""
                      fill="none"
                      stroke={color}
                      strokeWidth="3.5"
                      strokeLinecap="round"
                    />
                    <circle
                      ref={(el) => {
                        knobCircleRefs.current[ctrl.id] = el;
                      }}
                      cx={KNOB_CX}
                      cy={KNOB_CY}
                      r="19"
                      fill="rgba(12,12,16,0.96)"
                      stroke="rgba(255,255,255,0.14)"
                      strokeWidth="1.1"
                    />
                    <line
                      ref={(el) => {
                        knobNeedleRefs.current[ctrl.id] = el;
                      }}
                      x1={KNOB_CX}
                      y1={KNOB_CY}
                      x2={KNOB_CX}
                      y2={KNOB_CY - 15}
                      stroke="#a1a1aa"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                    />
                    <circle cx={KNOB_CX} cy={KNOB_CY} r="2.5" fill="rgba(255,255,255,0.4)" />
                  </svg>
                </div>
                <span
                  ref={(el) => {
                    knobTextRefs.current[ctrl.id] = el;
                  }}
                  className="max-w-full truncate px-1 text-[8px] font-medium leading-none tabular-nums text-zinc-500"
                >
                  {ctrl.defaultValue}
                </span>
              </div>
            );
          }

          if (ctrl.kind === 'fader-h') {
            return (
              <div
                key={ctrl.id}
                ref={(el) => {
                  faderWrapRefs.current[ctrl.id] = el;
                }}
                className="pointer-events-none absolute flex flex-col justify-between rounded-2xl border border-white/[0.07] bg-white/[0.02] px-4 py-1.5"
                style={{
                  left: `${ctrl.rect.x * 100}%`,
                  top: `${ctrl.rect.y * 100}%`,
                  width: `${ctrl.rect.w * 100}%`,
                  height: `${ctrl.rect.h * 100}%`,
                }}
              >
                <div className="flex items-center justify-between text-[9px] font-semibold leading-none">
                  <span className="text-cyan-400/85">A</span>
                  <span className="text-zinc-400">Crossfader</span>
                  <span className="text-violet-400/85">B</span>
                </div>
                <div className="relative my-0.5 flex flex-1 items-center px-[8%]">
                  <div className="relative h-1.5 w-full rounded-full bg-white/[0.09]">
                    <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-white/30" />
                    <div
                      ref={(el) => {
                        faderFillRefs.current[ctrl.id] = el;
                      }}
                      className="absolute inset-y-0 rounded-full"
                    />
                    <div
                      ref={(el) => {
                        faderCapRefs.current[ctrl.id] = el;
                      }}
                      className="absolute top-1/2 h-4 w-3 -translate-x-1/2 -translate-y-1/2 rounded border border-white/35 bg-zinc-950/95 shadow-[0_4px_12px_rgba(0,0,0,0.9)]"
                      style={{ left: '50%' }}
                    >
                      <div className="mx-auto mt-0.5 h-2.5 w-0.5 rounded-full bg-white/85" />
                    </div>
                  </div>
                </div>
                <div
                  ref={(el) => {
                    faderTextRefs.current[ctrl.id] = el;
                  }}
                  className="text-center text-[8px] font-medium leading-none tabular-nums text-zinc-500"
                >
                  {ctrl.defaultValue}
                </div>
              </div>
            );
          }

          if (ctrl.kind === 'fader-v') {
            const color = ACCENT_HEX[ctrl.accent];
            return (
              <div
                key={ctrl.id}
                ref={(el) => {
                  faderWrapRefs.current[ctrl.id] = el;
                }}
                className="pointer-events-none absolute flex flex-col items-center justify-between rounded-2xl border border-white/[0.07] bg-white/[0.02] py-2.5"
                style={{
                  left: `${ctrl.rect.x * 100}%`,
                  top: `${ctrl.rect.y * 100}%`,
                  width: `${ctrl.rect.w * 100}%`,
                  height: `${ctrl.rect.h * 100}%`,
                }}
              >
                <span className="font-mono text-[8px] font-semibold tracking-[0.16em] text-zinc-400">
                  {ctrl.label}
                </span>
                <div className="relative my-2 flex w-full flex-1 items-center justify-center">
                  <div className="relative h-[84%] w-1.5 rounded-full bg-white/[0.08]">
                    <div className="pointer-events-none absolute -left-3 -right-3 inset-y-0 flex flex-col justify-between">
                      {Array.from({ length: 11 }).map((_, idx) => (
                        <div key={idx} className="flex justify-between">
                          <span className={`h-px ${idx === 5 && ctrl.centerDetent ? 'w-2.5 bg-white/55' : 'w-1.5 bg-white/15'}`} />
                          <span className={`h-px ${idx === 5 && ctrl.centerDetent ? 'w-2.5 bg-white/55' : 'w-1.5 bg-white/15'}`} />
                        </div>
                      ))}
                    </div>
                    <div
                      ref={(el) => {
                        faderFillRefs.current[ctrl.id] = el;
                      }}
                      className="absolute inset-x-0 rounded-full"
                      style={{ backgroundColor: color, opacity: 0.82 }}
                    />
                    <div
                      ref={(el) => {
                        faderCapRefs.current[ctrl.id] = el;
                      }}
                      className={`absolute left-1/2 flex -translate-x-1/2 translate-y-1/2 items-center justify-center rounded-md border border-white/30 bg-zinc-950/95 shadow-[0_6px_14px_rgba(0,0,0,0.92)] ${
                        isPhoneMode ? 'h-3.5 w-6' : 'h-5 w-9'
                      }`}
                      style={{ bottom: `${(ctrl.defaultValue / 127) * 100}%` }}
                    >
                      <div
                        ref={(el) => {
                          faderLineRefs.current[ctrl.id] = el;
                        }}
                        className={`h-0.5 rounded-full ${isPhoneMode ? 'w-3.5' : 'w-5'}`}
                        style={{ backgroundColor: color }}
                      />
                    </div>
                  </div>
                </div>
                <span
                  ref={(el) => {
                    faderTextRefs.current[ctrl.id] = el;
                  }}
                  className="font-mono text-[9px] tabular-nums text-zinc-500"
                >
                  {ctrl.defaultValue}
                </span>
              </div>
            );
          }

          // Transport button
          return (
            <div
              key={ctrl.id}
              ref={(el) => {
                btnWrapRefs.current[ctrl.id] = el;
              }}
              className="pointer-events-none absolute flex flex-col items-center justify-center gap-1 rounded-2xl border border-white/[0.09]"
              style={{
                left: `${ctrl.rect.x * 100}%`,
                top: `${ctrl.rect.y * 100}%`,
                width: `${ctrl.rect.w * 100}%`,
                height: `${ctrl.rect.h * 100}%`,
                background:
                  'linear-gradient(180deg, rgba(255,255,255,0.045) 0%, rgba(255,255,255,0.015) 100%)',
                transition: 'transform 80ms ease',
              }}
            >
              <div
                ref={(el) => {
                  btnIconWrapRefs.current[ctrl.id] = el;
                }}
                className="text-zinc-400"
              >
                {ctrl.label === 'PLAY' ? (
                  <Play className="h-4 w-4 fill-current" />
                ) : ctrl.label === 'CUE' ? (
                  <SkipBack className="h-4 w-4" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
              </div>
              <span
                ref={(el) => {
                  btnLabelRefs.current[ctrl.id] = el;
                }}
                className="text-[11px] font-semibold text-zinc-200"
              >
                {ctrl.label === 'PLAY' ? 'Play' : ctrl.label === 'CUE' ? 'Cue' : 'Sync'}
              </span>
            </div>
          );
        })}

        <div
          ref={previewTipRef}
          className="pointer-events-none absolute bottom-2 left-1/2 z-10 -translate-x-1/2 rounded-full border border-white/[0.06] bg-black/70 px-3 py-0.5 font-mono text-[9px] text-zinc-500 backdrop-blur-md"
          style={{ display: isHosted || isPhoneMode ? 'none' : 'block' }}
        >
          Browser Preview · Drag controls or double-tap knobs to reset 64
        </div>

        {/* Pooled glowing finger cursor nodes (zero DOM mount/unmount during touch) */}
        {Array.from({ length: MAX_CURSORS }).map((_, i) => (
          <div
            key={i}
            ref={(el) => {
              cursorPoolRefs.current[i] = el;
            }}
            className="pointer-events-none absolute z-40"
            style={{ display: 'none' }}
          >
            <div
              ref={(el) => {
                cursorBloomRefs.current[i] = el;
              }}
              className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full"
            />
            <div
              ref={(el) => {
                cursorRingRefs.current[i] = el;
              }}
              className="absolute flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 bg-black/35 backdrop-blur-[2px]"
            >
              <span
                ref={(el) => {
                  cursorIdRefs.current[i] = el;
                }}
                className="font-mono text-[10px] font-bold leading-none tabular-nums"
              />
            </div>
            <div
              ref={(el) => {
                cursorTagRefs.current[i] = el;
              }}
              className="absolute -top-4 left-3.5 whitespace-nowrap rounded border bg-black/80 px-1.5 py-0.5 font-mono text-[8px] uppercase tracking-wider"
              style={{ display: 'none' }}
            />
          </div>
        ))}
      </div>
    </section>
  );
}
