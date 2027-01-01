export type DeckSide = 1 | 2 | 'mix';
export type ControlKind = 'jog' | 'knob' | 'fader-v' | 'fader-h' | 'button' | 'pad' | 'pad-tab';
export type MixerMode = 'eq' | 'stems';

export interface KnobModeTarget {
  controlId: string; // Logical ID used in valuesRef, controlSync, and C# _controlValues
  label: string;
  cc: number;
  color: string;
}

export const MIXER_KNOB_PROFILES: Record<string, Record<MixerMode, KnobModeTarget>> = {
  // Deck 1 (5 knobs top -> bottom matching VirtualDJ)
  'd1-knob-0': {
    eq:    { controlId: 'd1-gain',        label: 'Gain',   cc: 35,  color: '#e4e4e7' },
    stems: { controlId: 'd1-stem-instru', label: 'Instru', cc: 98,  color: '#fb923c' },
  },
  'd1-knob-1': {
    eq:    { controlId: 'd1-eq-high',     label: 'High',   cc: 30,  color: '#22d3ee' },
    stems: { controlId: 'd1-stem-hihat',  label: 'HiHat',  cc: 99,  color: '#38bdf8' },
  },
  'd1-knob-2': {
    eq:    { controlId: 'd1-eq-mid',      label: 'Mid',    cc: 31,  color: '#22d3ee' },
    stems: { controlId: 'd1-stem-vocal',  label: 'Vocal',  cc: 100, color: '#34d399' },
  },
  'd1-knob-3': {
    eq:    { controlId: 'd1-eq-low',      label: 'Low',    cc: 32,  color: '#22d3ee' },
    stems: { controlId: 'd1-stem-kick',   label: 'Kick',   cc: 101, color: '#818cf8' },
  },
  'd1-knob-4': {
    eq:    { controlId: 'd1-filter',      label: 'Filter', cc: 33,  color: '#fbbf24' },
    stems: { controlId: 'd1-stem-bass',   label: 'Bass',   cc: 102, color: '#fb7185' },
  },
  // Deck 2 (5 knobs top -> bottom matching VirtualDJ)
  'd2-knob-0': {
    eq:    { controlId: 'd2-gain',        label: 'Gain',   cc: 45,  color: '#e4e4e7' },
    stems: { controlId: 'd2-stem-instru', label: 'Instru', cc: 103, color: '#fb923c' },
  },
  'd2-knob-1': {
    eq:    { controlId: 'd2-eq-high',     label: 'High',   cc: 40,  color: '#a78bfa' },
    stems: { controlId: 'd2-stem-hihat',  label: 'HiHat',  cc: 104, color: '#38bdf8' },
  },
  'd2-knob-2': {
    eq:    { controlId: 'd2-eq-mid',      label: 'Mid',    cc: 41,  color: '#a78bfa' },
    stems: { controlId: 'd2-stem-vocal',  label: 'Vocal',  cc: 105, color: '#34d399' },
  },
  'd2-knob-3': {
    eq:    { controlId: 'd2-eq-low',      label: 'Low',    cc: 42,  color: '#a78bfa' },
    stems: { controlId: 'd2-stem-kick',   label: 'Kick',   cc: 106, color: '#818cf8' },
  },
  'd2-knob-4': {
    eq:    { controlId: 'd2-filter',      label: 'Filter', cc: 43,  color: '#fbbf24' },
    stems: { controlId: 'd2-stem-bass',   label: 'Bass',   cc: 107, color: '#fb7185' },
  },
};

export interface MixerModeBtnDef {
  id: string;
  mode: MixerMode;
  label: string;
  note: number;
  rect: NormalizedRect;
}

export const MIXER_MODE_BTNS: MixerModeBtnDef[] = [
  { id: 'mixer-mode-eq',    mode: 'eq',    label: 'EQ',    note: 70, rect: { x: 0.434, y: 0.060, w: 0.064, h: 0.046 } },
  { id: 'mixer-mode-stems', mode: 'stems', label: 'Stems', note: 71, rect: { x: 0.502, y: 0.060, w: 0.064, h: 0.046 } },
];

export function resolveKnobTarget(slotId: string, mode: MixerMode): KnobModeTarget | null {
  return MIXER_KNOB_PROFILES[slotId]?.[mode] ?? null;
}

export function hitTestMixerMode(x: number, y: number): MixerModeBtnDef | null {
  const pad = 0.004;
  for (const btn of MIXER_MODE_BTNS) {
    const { rect } = btn;
    if (
      x >= rect.x - pad &&
      x <= rect.x + rect.w + pad &&
      y >= rect.y - pad &&
      y <= rect.y + rect.h + pad
    ) {
      return btn;
    }
  }
  return null;
}

export interface PerformancePadDef {
  slot: 0 | 1 | 2 | 3;
  label: string;
  sublabel: string;
  note: number;
  color: string;
  glow: string;
  bg: string;
}

export const PAD_BANKS: Record<1 | 2, Record<'cues' | 'loops' | 'stems', PerformancePadDef[]>> = {
  1: {
    cues: [
      { slot: 0, label: 'Cue 1', sublabel: '', note: 30, color: '#22d3ee', glow: 'rgba(34,211,238,0.55)', bg: 'rgba(6,182,212,0.22)' },
      { slot: 1, label: 'Cue 2', sublabel: '', note: 31, color: '#22d3ee', glow: 'rgba(34,211,238,0.55)', bg: 'rgba(6,182,212,0.22)' },
      { slot: 2, label: 'Cue 3', sublabel: '', note: 32, color: '#22d3ee', glow: 'rgba(34,211,238,0.55)', bg: 'rgba(6,182,212,0.22)' },
      { slot: 3, label: 'Cue 4', sublabel: '', note: 33, color: '#22d3ee', glow: 'rgba(34,211,238,0.55)', bg: 'rgba(6,182,212,0.22)' },
    ],
    loops: [
      { slot: 0, label: '1/2', sublabel: '', note: 34, color: '#34d399', glow: 'rgba(52,211,153,0.55)', bg: 'rgba(16,185,129,0.22)' },
      { slot: 1, label: '1',   sublabel: '', note: 35, color: '#34d399', glow: 'rgba(52,211,153,0.55)', bg: 'rgba(16,185,129,0.22)' },
      { slot: 2, label: '4',   sublabel: '', note: 36, color: '#34d399', glow: 'rgba(52,211,153,0.55)', bg: 'rgba(16,185,129,0.22)' },
      { slot: 3, label: '8',   sublabel: '', note: 37, color: '#34d399', glow: 'rgba(52,211,153,0.55)', bg: 'rgba(16,185,129,0.22)' },
    ],
    stems: [
      { slot: 0, label: 'Vocal', sublabel: '', note: 38, color: '#34d399', glow: 'rgba(52,211,153,0.55)', bg: 'rgba(16,185,129,0.22)' },
      { slot: 1, label: 'Drums', sublabel: '', note: 39, color: '#38bdf8', glow: 'rgba(56,189,248,0.55)', bg: 'rgba(14,165,233,0.22)' },
      { slot: 2, label: 'Inst',  sublabel: '', note: 40, color: '#fb923c', glow: 'rgba(251,146,60,0.55)', bg: 'rgba(249,115,22,0.22)' },
      { slot: 3, label: 'Bass',  sublabel: '', note: 41, color: '#fb7185', glow: 'rgba(251,113,133,0.55)', bg: 'rgba(244,63,94,0.24)' },
    ],
  },
  2: {
    cues: [
      { slot: 0, label: 'Cue 1', sublabel: '', note: 50, color: '#22d3ee', glow: 'rgba(34,211,238,0.55)', bg: 'rgba(6,182,212,0.22)' },
      { slot: 1, label: 'Cue 2', sublabel: '', note: 51, color: '#22d3ee', glow: 'rgba(34,211,238,0.55)', bg: 'rgba(6,182,212,0.22)' },
      { slot: 2, label: 'Cue 3', sublabel: '', note: 52, color: '#22d3ee', glow: 'rgba(34,211,238,0.55)', bg: 'rgba(6,182,212,0.22)' },
      { slot: 3, label: 'Cue 4', sublabel: '', note: 53, color: '#22d3ee', glow: 'rgba(34,211,238,0.55)', bg: 'rgba(6,182,212,0.22)' },
    ],
    loops: [
      { slot: 0, label: '1/2', sublabel: '', note: 54, color: '#34d399', glow: 'rgba(52,211,153,0.55)', bg: 'rgba(16,185,129,0.22)' },
      { slot: 1, label: '1',   sublabel: '', note: 55, color: '#34d399', glow: 'rgba(52,211,153,0.55)', bg: 'rgba(16,185,129,0.22)' },
      { slot: 2, label: '4',   sublabel: '', note: 56, color: '#34d399', glow: 'rgba(52,211,153,0.55)', bg: 'rgba(16,185,129,0.22)' },
      { slot: 3, label: '8',   sublabel: '', note: 57, color: '#34d399', glow: 'rgba(52,211,153,0.55)', bg: 'rgba(16,185,129,0.22)' },
    ],
    stems: [
      { slot: 0, label: 'Vocal', sublabel: '', note: 58, color: '#34d399', glow: 'rgba(52,211,153,0.55)', bg: 'rgba(16,185,129,0.22)' },
      { slot: 1, label: 'Drums', sublabel: '', note: 59, color: '#38bdf8', glow: 'rgba(56,189,248,0.55)', bg: 'rgba(14,165,233,0.22)' },
      { slot: 2, label: 'Inst',  sublabel: '', note: 60, color: '#fb923c', glow: 'rgba(251,146,60,0.55)', bg: 'rgba(249,115,22,0.22)' },
      { slot: 3, label: 'Bass',  sublabel: '', note: 61, color: '#fb7185', glow: 'rgba(251,113,133,0.55)', bg: 'rgba(244,63,94,0.24)' },
    ],
  },
};

export interface PadHitDef {
  id: string;
  deck: 1 | 2;
  kind: 'pad' | 'pad-tab';
  slot?: 0 | 1 | 2 | 3;
  bank?: 'cues' | 'loops' | 'stems';
  label: string;
  rect: NormalizedRect;
}

function buildDeckPadDefs(deck: 1 | 2, startX: number): PadHitDef[] {
  const tabW = 0.080;
  const tabGap = 0.005;
  const padW = 0.058;
  const padGap = 0.006;

  return [
    { id: `d${deck}-tab-cues`,  deck, kind: 'pad-tab', bank: 'cues',  label: 'Cues',  rect: { x: startX,                   y: 0.612, w: tabW, h: 0.042 } },
    { id: `d${deck}-tab-loops`, deck, kind: 'pad-tab', bank: 'loops', label: 'Loops', rect: { x: startX + tabW + tabGap,   y: 0.612, w: tabW, h: 0.042 } },
    { id: `d${deck}-tab-stems`, deck, kind: 'pad-tab', bank: 'stems', label: 'Stems', rect: { x: startX + 2*(tabW+tabGap), y: 0.612, w: tabW, h: 0.042 } },
    { id: `d${deck}-pad-0`, deck, kind: 'pad', slot: 0, label: 'P1', rect: { x: startX,                   y: 0.664, w: padW, h: 0.102 } },
    { id: `d${deck}-pad-1`, deck, kind: 'pad', slot: 1, label: 'P2', rect: { x: startX + padW + padGap,   y: 0.664, w: padW, h: 0.102 } },
    { id: `d${deck}-pad-2`, deck, kind: 'pad', slot: 2, label: 'P3', rect: { x: startX + 2*(padW+padGap), y: 0.664, w: padW, h: 0.102 } },
    { id: `d${deck}-pad-3`, deck, kind: 'pad', slot: 3, label: 'P4', rect: { x: startX + 3*(padW+padGap), y: 0.664, w: padW, h: 0.102 } },
  ];
}

export const PAD_HIT_DEFS: PadHitDef[] = [
  ...buildDeckPadDefs(1, 0.080),
  ...buildDeckPadDefs(2, 0.670),
];

export interface NormalizedRect {
  x: number; // 0.0 - 1.0
  y: number; // 0.0 - 1.0
  w: number; // 0.0 - 1.0
  h: number; // 0.0 - 1.0
}

export interface DeckControlDef {
  id: string;
  label: string;
  deck: DeckSide;
  kind: ControlKind;
  rect: NormalizedRect;
  channel: number; // MIDI Channel 1..16
  cc?: number; // For knob, fader, jog relative encoder
  note?: number; // For button, jog touch
  defaultValue: number; // 0..127
  centerDetent?: boolean; // True for EQ, Filter, Pitch, Crossfader
  accent: 'cyan' | 'violet' | 'emerald' | 'amber' | 'rose' | 'white';
  subtitle?: string;
}

/**
 * Matches the 16:10 touchpad container aspect ratio so circular hitboxes
 * and polar angle deltas feel isotropic on a Windows Precision Touchpad.
 */
export const TOUCHPAD_ASPECT = 16 / 10;

/**
 * Single source of truth for BOTH rendering and normalized multi-touch hit-testing.
 * Every control renders at (rect.x * 100%, rect.y * 100%, rect.w * 100%, rect.h * 100%).
 */
export const DECK_CONTROLS: DeckControlDef[] = [
  // =========================================================================
  // DECK 1 (Left Side)
  // =========================================================================
  {
    id: 'd1-pitch',
    label: 'Tempo',
    deck: 1,
    kind: 'fader-v',
    rect: { x: 0.020, y: 0.070, w: 0.048, h: 0.665 },
    channel: 1,
    cc: 11,
    defaultValue: 64,
    centerDetent: true,
    accent: 'cyan',
  },
  {
    id: 'd1-jog',
    label: 'DECK 1',
    deck: 1,
    kind: 'jog',
    // True circle in 16:10 => h = w * 1.6 = 0.250 * 1.6 = 0.400
    rect: { x: 0.080, y: 0.195, w: 0.250, h: 0.400 },
    channel: 1,
    note: 10,
    cc: 10,
    defaultValue: 0,
    accent: 'cyan',
  },
  {
    id: 'd1-play',
    label: 'PLAY',
    deck: 1,
    kind: 'button',
    rect: { x: 0.020, y: 0.785, w: 0.098, h: 0.145 },
    channel: 1,
    note: 11,
    defaultValue: 0,
    accent: 'emerald',
    subtitle: 'N11',
  },
  {
    id: 'd1-cue',
    label: 'CUE',
    deck: 1,
    kind: 'button',
    rect: { x: 0.126, y: 0.785, w: 0.098, h: 0.145 },
    channel: 1,
    note: 12,
    defaultValue: 0,
    accent: 'amber',
    subtitle: 'N12',
  },
  {
    id: 'd1-sync',
    label: 'SYNC',
    deck: 1,
    kind: 'button',
    rect: { x: 0.232, y: 0.785, w: 0.098, h: 0.145 },
    channel: 1,
    note: 13,
    defaultValue: 0,
    accent: 'cyan',
    subtitle: 'N13',
  },

  // =========================================================================
  // CENTER MIXER (Deck 1 5-Knob EQ/Stems + Channel Volume Faders + Deck 2 5-Knob EQ/Stems)
  // =========================================================================
  {
    id: 'd1-knob-0',
    label: 'GAIN',
    deck: 1,
    kind: 'knob',
    rect: { x: 0.356, y: 0.070, w: 0.070, h: 0.126 },
    channel: 1,
    cc: 35,
    defaultValue: 64,
    centerDetent: true,
    accent: 'white',
  },
  {
    id: 'd1-knob-1',
    label: 'HIGH',
    deck: 1,
    kind: 'knob',
    rect: { x: 0.356, y: 0.205, w: 0.070, h: 0.126 },
    channel: 1,
    cc: 30,
    defaultValue: 64,
    centerDetent: true,
    accent: 'cyan',
  },
  {
    id: 'd1-knob-2',
    label: 'MID',
    deck: 1,
    kind: 'knob',
    rect: { x: 0.356, y: 0.340, w: 0.070, h: 0.126 },
    channel: 1,
    cc: 31,
    defaultValue: 64,
    centerDetent: true,
    accent: 'cyan',
  },
  {
    id: 'd1-knob-3',
    label: 'LOW',
    deck: 1,
    kind: 'knob',
    rect: { x: 0.356, y: 0.475, w: 0.070, h: 0.126 },
    channel: 1,
    cc: 32,
    defaultValue: 64,
    centerDetent: true,
    accent: 'cyan',
  },
  {
    id: 'd1-knob-4',
    label: 'FILTER',
    deck: 1,
    kind: 'knob',
    rect: { x: 0.356, y: 0.610, w: 0.070, h: 0.126 },
    channel: 1,
    cc: 33,
    defaultValue: 64,
    centerDetent: true,
    accent: 'amber',
  },
  {
    id: 'd1-vol',
    label: 'Ch 1',
    deck: 1,
    kind: 'fader-v',
    rect: { x: 0.438, y: 0.120, w: 0.056, h: 0.616 },
    channel: 1,
    cc: 70,
    defaultValue: 100,
    accent: 'cyan',
  },
  {
    id: 'd2-vol',
    label: 'Ch 2',
    deck: 2,
    kind: 'fader-v',
    rect: { x: 0.506, y: 0.120, w: 0.056, h: 0.616 },
    channel: 1,
    cc: 71,
    defaultValue: 100,
    accent: 'violet',
  },
  {
    id: 'd2-knob-0',
    label: 'GAIN',
    deck: 2,
    kind: 'knob',
    rect: { x: 0.574, y: 0.070, w: 0.070, h: 0.126 },
    channel: 1,
    cc: 45,
    defaultValue: 64,
    centerDetent: true,
    accent: 'white',
  },
  {
    id: 'd2-knob-1',
    label: 'HIGH',
    deck: 2,
    kind: 'knob',
    rect: { x: 0.574, y: 0.205, w: 0.070, h: 0.126 },
    channel: 1,
    cc: 40,
    defaultValue: 64,
    centerDetent: true,
    accent: 'violet',
  },
  {
    id: 'd2-knob-2',
    label: 'MID',
    deck: 2,
    kind: 'knob',
    rect: { x: 0.574, y: 0.340, w: 0.070, h: 0.126 },
    channel: 1,
    cc: 41,
    defaultValue: 64,
    centerDetent: true,
    accent: 'violet',
  },
  {
    id: 'd2-knob-3',
    label: 'LOW',
    deck: 2,
    kind: 'knob',
    rect: { x: 0.574, y: 0.475, w: 0.070, h: 0.126 },
    channel: 1,
    cc: 42,
    defaultValue: 64,
    centerDetent: true,
    accent: 'violet',
  },
  {
    id: 'd2-knob-4',
    label: 'FILTER',
    deck: 2,
    kind: 'knob',
    rect: { x: 0.574, y: 0.610, w: 0.070, h: 0.126 },
    channel: 1,
    cc: 43,
    defaultValue: 64,
    centerDetent: true,
    accent: 'amber',
  },
  {
    id: 'crossfader',
    label: 'CROSSFADER',
    deck: 'mix',
    kind: 'fader-h',
    rect: { x: 0.362, y: 0.790, w: 0.276, h: 0.140 },
    channel: 1,
    cc: 50,
    defaultValue: 64,
    centerDetent: true,
    accent: 'white',
  },

  // =========================================================================
  // DECK 2 (Right Side)
  // =========================================================================
  {
    id: 'd2-jog',
    label: 'DECK 2',
    deck: 2,
    kind: 'jog',
    rect: { x: 0.670, y: 0.195, w: 0.250, h: 0.400 },
    channel: 1,
    note: 20,
    cc: 20,
    defaultValue: 0,
    accent: 'violet',
  },
  {
    id: 'd2-pitch',
    label: 'Tempo',
    deck: 2,
    kind: 'fader-v',
    rect: { x: 0.932, y: 0.070, w: 0.048, h: 0.665 },
    channel: 1,
    cc: 21,
    defaultValue: 64,
    centerDetent: true,
    accent: 'violet',
  },
  {
    id: 'd2-play',
    label: 'PLAY',
    deck: 2,
    kind: 'button',
    rect: { x: 0.670, y: 0.785, w: 0.098, h: 0.145 },
    channel: 1,
    note: 21,
    defaultValue: 0,
    accent: 'emerald',
    subtitle: 'N21',
  },
  {
    id: 'd2-cue',
    label: 'CUE',
    deck: 2,
    kind: 'button',
    rect: { x: 0.776, y: 0.785, w: 0.098, h: 0.145 },
    channel: 1,
    note: 22,
    defaultValue: 0,
    accent: 'amber',
    subtitle: 'N22',
  },
  {
    id: 'd2-sync',
    label: 'SYNC',
    deck: 2,
    kind: 'button',
    rect: { x: 0.882, y: 0.785, w: 0.098, h: 0.145 },
    channel: 1,
    note: 23,
    defaultValue: 0,
    accent: 'violet',
    subtitle: 'N23',
  },
];

export const CONTROL_BY_ID: Record<string, DeckControlDef> = Object.fromEntries(
  DECK_CONTROLS.map((c) => [c.id, c])
);

export const INITIAL_CONTROL_VALUES: Record<string, number> = {
  ...Object.fromEntries(DECK_CONTROLS.map((c) => [c.id, c.defaultValue])),
  // Seed both EQ and Stems logical control IDs at unity center (64)
  'd1-gain': 64,
  'd1-eq-high': 64,
  'd1-eq-mid': 64,
  'd1-eq-low': 64,
  'd1-filter': 64,
  'd1-stem-instru': 64,
  'd1-stem-hihat': 64,
  'd1-stem-vocal': 64,
  'd1-stem-kick': 64,
  'd1-stem-bass': 64,
  'd2-gain': 64,
  'd2-eq-high': 64,
  'd2-eq-mid': 64,
  'd2-eq-low': 64,
  'd2-filter': 64,
  'd2-stem-instru': 64,
  'd2-stem-hihat': 64,
  'd2-stem-vocal': 64,
  'd2-stem-kick': 64,
  'd2-stem-bass': 64,
};

/**
 * Hit-test normalized touchpad coordinates (0..1, 0..1) against all deck controls.
 * Uses aspect-corrected circular distance for jog platters so touches near the edge lock cleanly.
 */
export function hitTestControl(
  x: number,
  y: number,
  aspect: number = TOUCHPAD_ASPECT
): DeckControlDef | null {
  for (const ctrl of DECK_CONTROLS) {
    const { rect, kind } = ctrl;

    if (kind === 'jog') {
      const cx = rect.x + rect.w / 2;
      const cy = rect.y + rect.h / 2;
      const dx = (x - cx) * aspect;
      const dy = y - cy;
      // Slightly generous radius (+8%) around visual rim
      const radius = (Math.min(rect.h, rect.w * aspect) / 2) * 1.08;
      if (dx * dx + dy * dy <= radius * radius) {
        return ctrl;
      }
      continue;
    }

    const pad = 0.006;
    if (
      x >= rect.x - pad &&
      x <= rect.x + rect.w + pad &&
      y >= rect.y - pad &&
      y <= rect.y + rect.h + pad
    ) {
      return ctrl;
    }
  }

  return null;
}

export function hitTestPad(x: number, y: number): PadHitDef | null {
  const pad = 0.004;
  for (const item of PAD_HIT_DEFS) {
    const { rect } = item;
    if (
      x >= rect.x - pad &&
      x <= rect.x + rect.w + pad &&
      y >= rect.y - pad &&
      y <= rect.y + rect.h + pad
    ) {
      return item;
    }
  }
  return null;
}
