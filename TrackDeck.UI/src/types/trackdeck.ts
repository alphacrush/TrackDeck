export interface TouchContact {
  contactId: number;
  x: number;
  y: number;
  isDown: boolean;
}

export type PadBank = 'cues' | 'loops' | 'stems';
export type MixerMode = 'eq' | 'stems';
export type CrossfaderCurve = 'linear' | 'sharp';

export interface EngineStatus {
  touchpadDetected: boolean;
  touchpadName: string;
  touchpadLive: boolean;
  midiConnected: boolean;
  midiPortName: string;
  availableMidiPorts: string[];
  midiInConnected: boolean;
  midiInPortName: string;
  availableMidiInPorts: string[];
  isLocked: boolean;
  doubleClickToggle: boolean;
  hudOverlay: boolean;
  isTopmost: boolean;
  opacity: number;
  hudOpacity: number;
  activeFingers: number;
  phoneServerRunning: boolean;
  phoneConnectedCount: number;
  phoneUrls: string[];
  envMode: string;
  appVersion?: string;
}

export interface MidiSentEvent {
  type: 'midiSent';
  messageType: string;
  channel: number;
  data1: number;
  data2: number;
  ok: boolean;
  detail: string;
  timestamp: number;
}

export interface MidiInEvent {
  type: 'midiIn';
  messageType: 'noteOn' | 'noteOff' | 'cc';
  channel: number;
  data1: number;
  data2: number;
  timestamp: number;
}

export interface EngineLogEvent {
  type: 'log';
  level: string;
  message: string;
  timestamp: number;
}

export interface VdjInstallResultEvent {
  type: 'vdjInstallResult';
  ok: boolean;
  message: string;
  devicesDir: string;
  mappersDir: string;
  timestamp: number;
}

export interface UpdateStatusEvent {
  type: 'updateStatus';
  state: 'idle' | 'checking' | 'upToDate' | 'available' | 'downloading' | 'installing' | 'error';
  currentVersion: string;
  latestVersion: string;
  assetName: string;
  assetSize: number;
  downloadedBytes: number;
  progress: number;
  message: string;
  releaseNotes: string;
  releaseUrl: string;
  timestamp: number;
}

export interface DeckTrackInfo {
  title: string;
  artist: string;
  bpm: number | null;
}

export interface TrackInfoEvent {
  type: 'trackInfo';
  deck1: DeckTrackInfo | null;
  deck2: DeckTrackInfo | null;
  pitchRange?: number;
  eqMode?: MixerMode;
  timestamp: number;
}

export interface WaveformDataEvent {
  type: 'waveformData';
  deck: 1 | 2;
  title: string;
  durationSeconds: number;
  firstBeatSec: number;
  bucketCount: number;
  lowB64: string;
  midB64: string;
  highB64: string;
  timestamp: number;
}

export interface DeckWaveformState {
  title: string;
  durationSeconds: number;
  firstBeatSec: number;
  low: Uint8Array;
  mid: Uint8Array;
  high: Uint8Array;
  updatedAt: number;
}

export interface MixerModeEvent {
  type: 'mixerMode';
  mode: MixerMode;
  timestamp: number;
}

export interface StateSnapshotEvent {
  type: 'stateSnapshot';
  values: Record<string, number>;
  leds: Record<string, boolean>;
  mixerMode?: MixerMode;
  timestamp: number;
}

export interface ControlSyncEvent {
  type: 'controlSync';
  controlId: string;
  value: number;
  timestamp: number;
}

export interface PeerButtonEvent {
  type: 'peerButton';
  note: number;
  pressed: boolean;
  timestamp: number;
}

export interface PeerJogEvent {
  type: 'peerJog';
  deck: 1 | 2;
  deltaSteps: number;
  timestamp: number;
}

export interface DeckFeedbackState {
  play: { 1: boolean; 2: boolean };
  cue: { 1: boolean; 2: boolean };
  sync: { 1: boolean; 2: boolean };
  bpm: { 1: number | null; 2: number | null };
  track: { 1: DeckTrackInfo | null; 2: DeckTrackInfo | null };
  deckLoaded: { 1: boolean | null; 2: boolean | null };
  pitchRange: number;
  rotationDeg: { 1: number | null; 2: number | null };
  lastRotationAt: { 1: number; 2: number };
  beat: { 1: number; 2: number };
  lastBeatAt: { 1: number; 2: number };
  beatGrid: { 1: number; 2: number };
  lastBeatGridAt: { 1: number; 2: number };
  stemLevels: {
    1: { kick: number; hihat: number; instru: number; bass: number };
    2: { kick: number; hihat: number; instru: number; bass: number };
  };
  lastStemLevelAt: { 1: number; 2: number };
  hasLedFeedback: { 1: boolean; 2: boolean };
  // Live control positions synced from VirtualDJ (CC 80-92) and peer Phone/Desktop clients
  controlValues: Record<string, number>;
  controlValuesVersion: number;
  // Performance Pad LED states keyed by MIDI Note (30-41 for Deck 1, 50-61 for Deck 2)
  pads: Record<number, boolean>;
  hasPadFeedback: { 1: boolean; 2: boolean };
  mixerMode: MixerMode;
  // Live song position (0.0..1.0) & real extracted waveforms
  position: { 1: number; 2: number };
  lastPositionAt: { 1: number; 2: number };
  waveforms: { 1: DeckWaveformState | null; 2: DeckWaveformState | null };
  waveformsVersion: number;
  // Direct peer mirror state (so empty decks visibly mirror Play/Cue/Sync, Pads, and Jog between Phone & Laptop)
  peerPressed: Record<number, boolean>;
  peerJogDelta: { 1: number; 2: number };
}

export interface SensitivitySettings {
  jogSpeed: number; // 0.5 - 2.5
  knobSensitivity: number; // 0.5 - 2.5
  crossfaderCurve: CrossfaderCurve;
  safeTouch?: boolean; // Require double-tap to arm knobs & faders against accidental brushes
  freeSpin?: boolean; // CDJ-style weighted free-spin / backspin inertia on flick release
}

export interface MixingPreset extends SensitivitySettings {
  id: string;
  name: string;
  builtIn?: boolean;
}

interface TouchFrameEvent {
  type: 'touch';
  deviceDetected: boolean;
  deviceName: string;
  isLocked: boolean;
  timestamp: number;
  contacts: TouchContact[];
}

interface StatusEvent extends EngineStatus {
  type: 'status';
}

export type IncomingEngineMessage =
  | TouchFrameEvent
  | StatusEvent
  | MidiSentEvent
  | MidiInEvent
  | TrackInfoEvent
  | WaveformDataEvent
  | MixerModeEvent
  | StateSnapshotEvent
  | ControlSyncEvent
  | PeerButtonEvent
  | PeerJogEvent
  | EngineLogEvent
  | VdjInstallResultEvent
  | UpdateStatusEvent;

export type OutgoingEngineCommand =
  | { action: 'getStatus' }
  | { action: 'toggleLock' }
  | { action: 'setLock'; locked: boolean }
  | { action: 'setDoubleClickToggle'; enabled: boolean }
  | { action: 'setHudOverlay'; enabled: boolean }
  | { action: 'setHudPage'; page: 'deck' | 'waves' }
  | { action: 'setTopmost'; topmost: boolean }
  | { action: 'setOpacity'; opacity: number }
  | { action: 'setHudOpacity'; opacity: number }
  | { action: 'rescanMidi' }
  | { action: 'installVdjMapping' }
  | { action: 'checkForUpdates' }
  | { action: 'downloadAndInstallUpdate' }
  | { action: 'sendTestMidi' }
  | { action: 'sendNoteOn'; channel: number; note: number; velocity: number }
  | { action: 'sendNoteOff'; channel: number; note: number; velocity?: number }
  | { action: 'sendCC'; channel: number; controller: number; value: number };

declare global {
  interface Window {
    chrome?: {
      webview?: {
        postMessage: (message: unknown) => void;
        addEventListener: (
          type: 'message',
          listener: (event: { data: unknown }) => void
        ) => void;
        removeEventListener: (
          type: 'message',
          listener: (event: { data: unknown }) => void
        ) => void;
      };
    };
  }
}
