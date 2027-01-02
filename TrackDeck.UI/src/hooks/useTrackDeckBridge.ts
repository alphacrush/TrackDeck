import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  DeckFeedbackState,
  EngineLogEvent,
  EngineStatus,
  IncomingEngineMessage,
  MidiInEvent,
  MidiSentEvent,
  OutgoingEngineCommand,
  TouchContact,
  UpdateStatusEvent,
  VdjInstallResultEvent,
} from '../types/trackdeck';

export interface ToastMessage {
  ok: boolean;
  message: string;
  id: number;
}

const INITIAL_STATUS: EngineStatus = {
  touchpadDetected: false,
  touchpadName: 'None',
  touchpadLive: false,
  midiConnected: false,
  midiPortName: '',
  availableMidiPorts: [],
  midiInConnected: false,
  midiInPortName: '',
  availableMidiInPorts: [],
  isLocked: false,
  doubleClickToggle: true,
  hudOverlay: true,
  isTopmost: false,
  opacity: 1,
  hudOpacity: 1,
  activeFingers: 0,
  phoneServerRunning: false,
  phoneConnectedCount: 0,
  phoneUrls: [],
  envMode: 'Browser',
  appVersion: '',
};

function createInitialFeedback(): DeckFeedbackState {
  return {
    play: { 1: false, 2: false },
    cue: { 1: false, 2: false },
    sync: { 1: false, 2: false },
    bpm: { 1: null, 2: null },
    track: { 1: null, 2: null },
    deckLoaded: { 1: null, 2: null },
    pitchRange: 50,
    rotationDeg: { 1: null, 2: null },
    lastRotationAt: { 1: 0, 2: 0 },
    beat: { 1: 0, 2: 0 },
    lastBeatAt: { 1: 0, 2: 0 },
    beatGrid: { 1: 0, 2: 0 },
    lastBeatGridAt: { 1: 0, 2: 0 },
    stemLevels: {
      1: { kick: 0, hihat: 0, instru: 0, bass: 0 },
      2: { kick: 0, hihat: 0, instru: 0, bass: 0 },
    },
    lastStemLevelAt: { 1: 0, 2: 0 },
    hasLedFeedback: { 1: false, 2: false },
    controlValues: {},
    controlValuesVersion: 0,
    pads: {},
    hasPadFeedback: { 1: false, 2: false },
    mixerMode: 'eq',
    position: { 1: 0, 2: 0 },
    lastPositionAt: { 1: 0, 2: 0 },
    waveforms: { 1: null, 2: null },
    waveformsVersion: 0,
    peerPressed: {},
    peerJogDelta: { 1: 0, 2: 0 },
  };
}

function getWebViewBridge() {
  return window.chrome?.webview ?? null;
}

function detectPhoneMode(): boolean {
  if (getWebViewBridge()) return false;
  const params = new URLSearchParams(window.location.search);
  if (params.get('mode') === 'phone') return true;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

export function useTrackDeckBridge() {
  const [isHosted] = useState(() => Boolean(getWebViewBridge()));
  const [isPhoneMode] = useState(() => detectPhoneMode());
  const [wsConnected, setWsConnected] = useState(false);
  const [status, setStatus] = useState<EngineStatus>(INITIAL_STATUS);
  const [activeFingers, setActiveFingers] = useState(0);
  const [lastMidi, setLastMidi] = useState<MidiSentEvent | null>(null);
  const [lastMidiIn, setLastMidiIn] = useState<MidiInEvent | null>(null);
  const [lastLog, setLastLog] = useState<EngineLogEvent | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatusEvent | null>(null);

  const contactsRef = useRef<TouchContact[]>([]);
  const isLockedRef = useRef(false);
  const posCoarseRef = useRef<{ 1: number; 2: number }>({ 1: 0, 2: 0 });
  const posFineRef = useRef<{ 1: number; 2: number }>({ 1: 0, 2: 0 });
  const feedbackRef = useRef<DeckFeedbackState>(createInitialFeedback());
  const touchListenersRef = useRef<Set<(contacts: TouchContact[]) => void>>(new Set());
  const wsRef = useRef<WebSocket | null>(null);
  const lastFingerCountRef = useRef(0);
  const lastLiveRef = useRef(false);
  const lastMidiInUiUpdateRef = useRef(0);

  const sendCommand = useCallback((command: OutgoingEngineCommand) => {
    const bridge = getWebViewBridge();
    if (bridge) {
      bridge.postMessage(command);
      return true;
    }

    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(command));
      return true;
    }

    return false;
  }, []);

  const subscribeTouch = useCallback((listener: (contacts: TouchContact[]) => void) => {
    touchListenersRef.current.add(listener);
    return () => {
      touchListenersRef.current.delete(listener);
    };
  }, []);

  useEffect(() => {
    const applyNoteLed = (note: number, lit: boolean) => {
      const fb = feedbackRef.current;
      switch (note) {
        case 11:
          fb.play[1] = lit;
          fb.hasLedFeedback[1] = true;
          break;
        case 12:
          fb.cue[1] = lit;
          fb.hasLedFeedback[1] = true;
          break;
        case 13:
          fb.sync[1] = lit;
          fb.hasLedFeedback[1] = true;
          break;
        case 21:
          fb.play[2] = lit;
          fb.hasLedFeedback[2] = true;
          break;
        case 22:
          fb.cue[2] = lit;
          fb.hasLedFeedback[2] = true;
          break;
        case 23:
          fb.sync[2] = lit;
          fb.hasLedFeedback[2] = true;
          break;
        default:
          if (note >= 30 && note <= 41) {
            fb.pads[note] = lit;
            fb.hasPadFeedback[1] = true;
          } else if (note >= 50 && note <= 61) {
            fb.pads[note] = lit;
            fb.hasPadFeedback[2] = true;
          }
          break;
      }
    };

    const applyMidiFeedback = (msg: MidiInEvent) => {
      // Strictly read-only feedback update — NEVER echo back to MidiOut
      const fb = feedbackRef.current;
      const now = performance.now();

      if (msg.channel === 1) {
        if (msg.messageType === 'noteOn' || msg.messageType === 'noteOff') {
          const lit = msg.messageType === 'noteOn' && msg.data2 > 0;
          applyNoteLed(msg.data1, lit);
        } else if (msg.messageType === 'cc') {
          switch (msg.data1) {
            case 60:
              fb.rotationDeg[1] = (msg.data2 / 127) * 360;
              fb.lastRotationAt[1] = now;
              break;
            case 61:
              fb.rotationDeg[2] = (msg.data2 / 127) * 360;
              fb.lastRotationAt[2] = now;
              break;
            case 66:
              fb.beat[1] = msg.data2 / 127;
              fb.lastBeatAt[1] = now;
              break;
            case 67:
              fb.beat[2] = msg.data2 / 127;
              fb.lastBeatAt[2] = now;
              break;
            case 68:
              fb.beatGrid[1] = msg.data2 / 127;
              fb.lastBeatGridAt[1] = now;
              break;
            case 69:
              fb.beatGrid[2] = msg.data2 / 127;
              fb.lastBeatGridAt[2] = now;
              break;
            case 39:
              fb.stemLevels[1].kick = msg.data2 / 127;
              fb.lastStemLevelAt[1] = now;
              break;
            case 37:
              fb.stemLevels[1].hihat = msg.data2 / 127;
              fb.lastStemLevelAt[1] = now;
              break;
            case 49:
              fb.stemLevels[1].instru = msg.data2 / 127;
              fb.lastStemLevelAt[1] = now;
              break;
            case 44:
              fb.stemLevels[1].bass = msg.data2 / 127;
              fb.lastStemLevelAt[1] = now;
              break;
            case 46:
              fb.stemLevels[2].kick = msg.data2 / 127;
              fb.lastStemLevelAt[2] = now;
              break;
            case 47:
              fb.stemLevels[2].hihat = msg.data2 / 127;
              fb.lastStemLevelAt[2] = now;
              break;
            case 48:
              fb.stemLevels[2].instru = msg.data2 / 127;
              fb.lastStemLevelAt[2] = now;
              break;
            case 59:
              fb.stemLevels[2].bass = msg.data2 / 127;
              fb.lastStemLevelAt[2] = now;
              break;
            case 62:
              if (msg.data2 > 0) {
                fb.bpm[1] = (msg.data2 / 127) * 200;
                fb.deckLoaded[1] = true;
              } else {
                fb.bpm[1] = null;
                fb.deckLoaded[1] = false;
                fb.track[1] = null;
              }
              break;
            case 63:
              if (msg.data2 > 0) {
                fb.bpm[2] = (msg.data2 / 127) * 200;
                fb.deckLoaded[2] = true;
              } else {
                fb.bpm[2] = null;
                fb.deckLoaded[2] = false;
                fb.track[2] = null;
              }
              break;
            case 93:
              fb.deckLoaded[1] = msg.data2 > 0;
              if (msg.data2 === 0) {
                fb.bpm[1] = null;
                fb.track[1] = null;
              }
              break;
            case 94:
              fb.deckLoaded[2] = msg.data2 > 0;
              if (msg.data2 === 0) {
                fb.bpm[2] = null;
                fb.track[2] = null;
              }
              break;
            case 118: {
              const prevCoarse = posCoarseRef.current[1];
              const coarse = msg.data2;
              posCoarseRef.current[1] = coarse;
              // End-of-song / reset to start: clear stale fine byte from end of track
              if (coarse === 0 && prevCoarse > 10) {
                posFineRef.current[1] = 0;
                fb.position[1] = 0;
                fb.lastPositionAt[1] = now;
                break;
              }
              const fine = posFineRef.current[1];
              const prev = fb.position[1];
              const base = fine >= 64 ? coarse - 1 : coarse;
              let best = Math.min(1, Math.max(0, (Math.max(0, base) + fine / 127) / 127));
              if (prev > 0 && Math.abs(best - prev) < 0.025) {
                for (const c of [base - 1, base + 1]) {
                  if (c < 0 || c > 127) continue;
                  const cand = Math.min(1, Math.max(0, (c + fine / 127) / 127));
                  if (Math.abs(cand - prev) < Math.abs(best - prev)) best = cand;
                }
              }
              fb.position[1] = best;
              fb.lastPositionAt[1] = now;
              break;
            }
            case 119: {
              const prevCoarse = posCoarseRef.current[2];
              const coarse = msg.data2;
              posCoarseRef.current[2] = coarse;
              if (coarse === 0 && prevCoarse > 10) {
                posFineRef.current[2] = 0;
                fb.position[2] = 0;
                fb.lastPositionAt[2] = now;
                break;
              }
              const fine = posFineRef.current[2];
              const prev = fb.position[2];
              const base = fine >= 64 ? coarse - 1 : coarse;
              let best = Math.min(1, Math.max(0, (Math.max(0, base) + fine / 127) / 127));
              if (prev > 0 && Math.abs(best - prev) < 0.025) {
                for (const c of [base - 1, base + 1]) {
                  if (c < 0 || c > 127) continue;
                  const cand = Math.min(1, Math.max(0, (c + fine / 127) / 127));
                  if (Math.abs(cand - prev) < Math.abs(best - prev)) best = cand;
                }
              }
              fb.position[2] = best;
              fb.lastPositionAt[2] = now;
              break;
            }
            case 8: {
              const fine = msg.data2;
              posFineRef.current[1] = fine;
              const coarse = posCoarseRef.current[1];
              const prev = fb.position[1];
              const base = fine >= 64 ? coarse - 1 : coarse;
              let best = Math.min(1, Math.max(0, (Math.max(0, base) + fine / 127) / 127));
              if (prev > 0 && Math.abs(best - prev) < 0.025) {
                for (const c of [base - 1, base + 1]) {
                  if (c < 0 || c > 127) continue;
                  const cand = Math.min(1, Math.max(0, (c + fine / 127) / 127));
                  if (Math.abs(cand - prev) < Math.abs(best - prev)) best = cand;
                }
              }
              fb.position[1] = best;
              fb.lastPositionAt[1] = now;
              break;
            }
            case 9: {
              const fine = msg.data2;
              posFineRef.current[2] = fine;
              const coarse = posCoarseRef.current[2];
              const prev = fb.position[2];
              const base = fine >= 64 ? coarse - 1 : coarse;
              let best = Math.min(1, Math.max(0, (Math.max(0, base) + fine / 127) / 127));
              if (prev > 0 && Math.abs(best - prev) < 0.025) {
                for (const c of [base - 1, base + 1]) {
                  if (c < 0 || c > 127) continue;
                  const cand = Math.min(1, Math.max(0, (c + fine / 127) / 127));
                  if (Math.abs(cand - prev) < Math.abs(best - prev)) best = cand;
                }
              }
              fb.position[2] = best;
              fb.lastPositionAt[2] = now;
              break;
            }
          }
        }
      }

      // Skip React state updates for high-frequency rotation, position & isolated stem level ticks
      if (
        msg.messageType === 'cc' &&
        (msg.data1 === 8 ||
          msg.data1 === 9 ||
          msg.data1 === 60 ||
          msg.data1 === 61 ||
          msg.data1 === 118 ||
          msg.data1 === 119 ||
          msg.data1 === 37 ||
          msg.data1 === 39 ||
          msg.data1 === 44 ||
          msg.data1 === 49 ||
          msg.data1 === 59 ||
          (msg.data1 >= 46 && msg.data1 <= 48))
      ) {
        return;
      }

      if (now - lastMidiInUiUpdateRef.current > 180) {
        lastMidiInUiUpdateRef.current = now;
        setLastMidiIn(msg);
      }
    };

    const handleIncoming = (raw: unknown) => {
      const payload = (
        typeof raw === 'string' ? JSON.parse(raw) : raw
      ) as IncomingEngineMessage;

      if (!payload || typeof payload !== 'object' || !('type' in payload)) {
        return;
      }

      switch (payload.type) {
        case 'touch': {
          const list = payload.contacts ?? [];
          contactsRef.current = list;
          if (typeof payload.isLocked === 'boolean') {
            isLockedRef.current = payload.isLocked;
          }

          for (const listener of touchListenersRef.current) {
            listener(list);
          }

          if (list.length !== lastFingerCountRef.current) {
            lastFingerCountRef.current = list.length;
            setActiveFingers(list.length);
          }
          if (!lastLiveRef.current) {
            lastLiveRef.current = true;
            setStatus((prev) => ({
              ...prev,
              touchpadDetected: payload.deviceDetected,
              touchpadName: payload.deviceName || prev.touchpadName,
              touchpadLive: true,
            }));
          }
          break;
        }

        case 'status':
          lastLiveRef.current = payload.touchpadLive;
          lastFingerCountRef.current = payload.activeFingers;
          isLockedRef.current = payload.isLocked;
          setActiveFingers(payload.activeFingers);
          setStatus({
            touchpadDetected: payload.touchpadDetected,
            touchpadName: payload.touchpadName,
            touchpadLive: payload.touchpadLive,
            midiConnected: payload.midiConnected,
            midiPortName: payload.midiPortName,
            availableMidiPorts: payload.availableMidiPorts ?? [],
            midiInConnected: payload.midiInConnected,
            midiInPortName: payload.midiInPortName,
            availableMidiInPorts: payload.availableMidiInPorts ?? [],
            isLocked: payload.isLocked,
            doubleClickToggle: payload.doubleClickToggle ?? true,
            hudOverlay: payload.hudOverlay ?? true,
            isTopmost: payload.isTopmost,
            opacity: payload.opacity ?? 1,
            hudOpacity: payload.hudOpacity ?? 1,
            activeFingers: payload.activeFingers,
            phoneServerRunning: payload.phoneServerRunning ?? false,
            phoneConnectedCount: payload.phoneConnectedCount ?? 0,
            phoneUrls: payload.phoneUrls ?? [],
            envMode: payload.envMode,
            appVersion: payload.appVersion ?? '',
          });
          break;

        case 'midiSent':
          setLastMidi(payload);
          break;

        case 'midiIn':
          applyMidiFeedback(payload);
          break;

        case 'trackInfo':
          feedbackRef.current.track[1] = payload.deck1 ?? null;
          feedbackRef.current.track[2] = payload.deck2 ?? null;
          if (typeof payload.pitchRange === 'number' && payload.pitchRange > 0) {
            feedbackRef.current.pitchRange = payload.pitchRange;
          }
          if (payload.eqMode === 'stems' || payload.eqMode === 'eq') {
            feedbackRef.current.mixerMode = payload.eqMode;
          }
          if (payload.deck1?.bpm) feedbackRef.current.bpm[1] = payload.deck1.bpm;
          if (payload.deck2?.bpm) feedbackRef.current.bpm[2] = payload.deck2.bpm;
          break;

        case 'mixerMode':
          feedbackRef.current.mixerMode = payload.mode === 'stems' ? 'stems' : 'eq';
          break;

        case 'waveformData': {
          const deck = payload.deck === 2 ? 2 : 1;
          if (!payload.lowB64 || payload.durationSeconds <= 0) {
            feedbackRef.current.waveforms[deck] = null;
          } else {
            const decodeB64 = (b64: string): Uint8Array => {
              if (!b64) return new Uint8Array(0);
              const bin = atob(b64);
              const out = new Uint8Array(bin.length);
              for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
              return out;
            };
            feedbackRef.current.waveforms[deck] = {
              title: payload.title,
              durationSeconds: payload.durationSeconds,
              firstBeatSec: payload.firstBeatSec ?? 0,
              low: decodeB64(payload.lowB64),
              mid: decodeB64(payload.midB64),
              high: decodeB64(payload.highB64),
              updatedAt: performance.now(),
            };
          }
          feedbackRef.current.waveformsVersion++;
          break;
        }

        case 'controlSync':
          feedbackRef.current.controlValues[payload.controlId] = payload.value;
          feedbackRef.current.controlValuesVersion++;
          break;

        case 'peerButton':
          feedbackRef.current.peerPressed[payload.note] = payload.pressed;
          break;

        case 'peerJog':
          feedbackRef.current.peerJogDelta[payload.deck] += payload.deltaSteps;
          break;

        case 'stateSnapshot': {
          const fb = feedbackRef.current;
          if (payload.mixerMode === 'stems' || payload.mixerMode === 'eq') {
            fb.mixerMode = payload.mixerMode;
          }
          if (payload.values) {
            for (const [k, v] of Object.entries(payload.values)) {
              fb.controlValues[k] = v;
            }
            fb.controlValuesVersion++;
          }
          if (payload.leds) {
            for (const [noteKey, lit] of Object.entries(payload.leds)) {
              applyNoteLed(Number(noteKey), Boolean(lit));
            }
          }
          break;
        }

        case 'log':
          setLastLog(payload);
          break;

        case 'vdjInstallResult': {
          const res = payload as VdjInstallResultEvent;
          setToast({ ok: res.ok, message: res.message, id: Date.now() });
          break;
        }

        case 'updateStatus':
          setUpdateStatus(payload);
          break;
      }
    };

    // 1. Desktop WebView2 host mode
    const bridge = getWebViewBridge();
    if (bridge) {
      const listener = (event: { data: unknown }) => handleIncoming(event.data);
      bridge.addEventListener('message', listener);
      bridge.postMessage({ action: 'getStatus' } satisfies OutgoingEngineCommand);
      return () => {
        bridge.removeEventListener('message', listener);
      };
    }

    // 2. Android Phone / Remote Browser WebSocket mode
    const isDevVite = window.location.port === '5173';
    if (isDevVite && !isPhoneMode) {
      return;
    }

    let cancelled = false;
    let reconnectTimer: number | null = null;
    const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsHost = isDevVite ? `${window.location.hostname}:8765` : window.location.host;
    const wsUrl = `${wsProtocol}//${wsHost}/ws`;

    const connect = () => {
      if (cancelled) return;
      try {
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          if (cancelled) return;
          setWsConnected(true);
          ws.send(JSON.stringify({ action: 'getStatus' } satisfies OutgoingEngineCommand));
        };

        ws.onmessage = (event) => {
          try {
            handleIncoming(event.data);
          } catch {
            // Ignore malformed packets
          }
        };

        ws.onclose = () => {
          wsRef.current = null;
          setWsConnected(false);
          if (!cancelled) {
            reconnectTimer = window.setTimeout(connect, 1500);
          }
        };

        ws.onerror = () => {
          ws.close();
        };
      } catch {
        if (!cancelled) {
          reconnectTimer = window.setTimeout(connect, 1500);
        }
      }
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [isPhoneMode]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const toggleLock = useCallback(() => {
    sendCommand({ action: 'toggleLock' });
  }, [sendCommand]);

  const setLock = useCallback(
    (locked: boolean) => {
      sendCommand({ action: 'setLock', locked });
    },
    [sendCommand]
  );

  const setDoubleClickToggle = useCallback(
    (enabled: boolean) => {
      setStatus((prev) => ({ ...prev, doubleClickToggle: enabled }));
      sendCommand({ action: 'setDoubleClickToggle', enabled });
    },
    [sendCommand]
  );

  const setHudOverlay = useCallback(
    (enabled: boolean) => {
      setStatus((prev) => ({ ...prev, hudOverlay: enabled }));
      sendCommand({ action: 'setHudOverlay', enabled });
    },
    [sendCommand]
  );

  const setHudPage = useCallback(
    (page: 'deck' | 'waves') => {
      sendCommand({ action: 'setHudPage', page });
    },
    [sendCommand]
  );

  const setTopmost = useCallback(
    (topmost: boolean) => {
      setStatus((prev) => ({ ...prev, isTopmost: topmost }));
      sendCommand({ action: 'setTopmost', topmost });
    },
    [sendCommand]
  );

  const setOpacity = useCallback(
    (opacity: number) => {
      const clamped = Math.max(0.4, Math.min(1, opacity));
      setStatus((prev) => ({ ...prev, opacity: clamped }));
      sendCommand({ action: 'setOpacity', opacity: clamped });
    },
    [sendCommand]
  );

  const setHudOpacity = useCallback(
    (opacity: number) => {
      const clamped = Math.max(0, Math.min(1, opacity));
      setStatus((prev) => ({ ...prev, hudOpacity: clamped }));
      sendCommand({ action: 'setHudOpacity', opacity: clamped });
    },
    [sendCommand]
  );

  const rescanMidi = useCallback(() => {
    sendCommand({ action: 'rescanMidi' });
  }, [sendCommand]);

  const installVdjMapping = useCallback(() => {
    const sent = sendCommand({ action: 'installVdjMapping' });
    if (!sent) {
      setToast({
        ok: false,
        message: 'Launch inside TrackDeck.Engine to install VirtualDJ XML files.',
        id: Date.now(),
      });
    }
  }, [sendCommand]);

  const dismissToast = useCallback(() => setToast(null), []);
  const dismissUpdate = useCallback(() => setUpdateStatus(null), []);

  const checkForUpdates = useCallback(() => {
    const sent = sendCommand({ action: 'checkForUpdates' });
    if (!sent) {
      setToast({
        ok: false,
        message: 'Update check is available inside the TrackDeck desktop app.',
        id: Date.now(),
      });
    }
  }, [sendCommand]);

  const downloadAndInstallUpdate = useCallback(() => {
    sendCommand({ action: 'downloadAndInstallUpdate' });
  }, [sendCommand]);

  const sendTestMidi = useCallback(() => {
    const sent = sendCommand({ action: 'sendTestMidi' });
    if (!sent) {
      setLastMidi({
        type: 'midiSent',
        messageType: 'NOTE ON',
        channel: 1,
        data1: 60,
        data2: 100,
        ok: false,
        detail: isPhoneMode
          ? 'Waiting for WebSocket connection to PC'
          : 'Run inside TrackDeck.Engine to output MIDI',
        timestamp: Date.now(),
      });
    }
  }, [isPhoneMode, sendCommand]);

  const sendNoteOn = useCallback(
    (channel: number, note: number, velocity = 100) =>
      sendCommand({ action: 'sendNoteOn', channel, note, velocity }),
    [sendCommand]
  );

  const sendNoteOff = useCallback(
    (channel: number, note: number, velocity = 0) =>
      sendCommand({ action: 'sendNoteOff', channel, note, velocity }),
    [sendCommand]
  );

  const sendCC = useCallback(
    (channel: number, controller: number, value: number) =>
      sendCommand({ action: 'sendCC', channel, controller, value }),
    [sendCommand]
  );

  return {
    isHosted,
    isPhoneMode,
    wsConnected,
    status,
    activeFingers,
    contactsRef,
    isLockedRef,
    feedbackRef,
    subscribeTouch,
    lastMidi,
    lastMidiIn,
    lastLog,
    toast,
    dismissToast,
    updateStatus,
    dismissUpdate,
    checkForUpdates,
    downloadAndInstallUpdate,
    toggleLock,
    setLock,
    setDoubleClickToggle,
    setHudOverlay,
    setHudPage,
    setTopmost,
    setOpacity,
    setHudOpacity,
    rescanMidi,
    installVdjMapping,
    sendTestMidi,
    sendNoteOn,
    sendNoteOff,
    sendCC,
  };
}
