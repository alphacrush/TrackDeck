import type { MixingPreset } from '../types/trackdeck';

const PRESETS_STORAGE_KEY = 'trackdeck.presets.v1';
const ACTIVE_PRESET_KEY = 'trackdeck.activePreset.v1';

export const BUILT_IN_PRESETS: MixingPreset[] = [
  {
    id: 'club-mix',
    name: 'Club Mix',
    jogSpeed: 1.0,
    knobSensitivity: 1.0,
    crossfaderCurve: 'linear',
    builtIn: true,
  },
  {
    id: 'scratch',
    name: 'Scratch',
    jogSpeed: 2.0,
    knobSensitivity: 1.2,
    crossfaderCurve: 'sharp',
    builtIn: true,
  },
];

export function loadCustomPresets(): MixingPreset[] {
  try {
    const raw = window.localStorage.getItem(PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is MixingPreset =>
        p &&
        typeof p.id === 'string' &&
        typeof p.name === 'string' &&
        typeof p.jogSpeed === 'number' &&
        typeof p.knobSensitivity === 'number' &&
        (p.crossfaderCurve === 'linear' || p.crossfaderCurve === 'sharp')
    );
  } catch {
    return [];
  }
}

export function saveCustomPresets(presets: MixingPreset[]): void {
  try {
    window.localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(presets));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadActivePresetId(): string {
  try {
    return window.localStorage.getItem(ACTIVE_PRESET_KEY) || 'club-mix';
  } catch {
    return 'club-mix';
  }
}

export function saveActivePresetId(id: string): void {
  try {
    window.localStorage.setItem(ACTIVE_PRESET_KEY, id);
  } catch {
    // Ignore storage errors
  }
}
