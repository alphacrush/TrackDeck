import { useState } from 'react';
import type {
  EngineLogEvent,
  EngineStatus,
  MidiInEvent,
  MidiSentEvent,
} from '../types/trackdeck';

interface MidiDockProps {
  status: EngineStatus;
  lastMidi: MidiSentEvent | null;
  lastMidiIn: MidiInEvent | null;
  lastLog: EngineLogEvent | null;
  onSendTestMidi: () => void;
}

export function MidiDock({
  status,
  lastMidi,
  lastMidiIn,
  lastLog,
  onSendTestMidi,
}: MidiDockProps) {
  const [pulse, setPulse] = useState(false);

  const handleClick = () => {
    setPulse(true);
    onSendTestMidi();
    window.setTimeout(() => setPulse(false), 240);
  };

  return (
    <footer className="flex h-6 shrink-0 items-center justify-between gap-4 border-t border-white/[0.05] px-2 font-mono text-[10px] text-zinc-500">
      {/* Subtle single-line MIDI telemetry */}
      <div className="flex min-w-0 items-center gap-3 truncate">
        <span className="flex shrink-0 items-center gap-1.5">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              lastMidi?.ok
                ? 'bg-emerald-400'
                : lastMidi && !lastMidi.ok
                  ? 'bg-rose-400'
                  : status.midiConnected
                    ? 'bg-cyan-400/70'
                    : 'bg-zinc-600'
            }`}
          />
          {lastMidi ? (
            <span className="tabular-nums text-zinc-400">
              {lastMidi.ok ? 'TX' : 'ERR'} {lastMidi.messageType} {lastMidi.data1}:{lastMidi.data2}
            </span>
          ) : (
            <span className="text-zinc-500">
              {status.midiConnected ? `Ready · ${status.midiPortName}` : 'Waiting for TrackDeck MIDI'}
            </span>
          )}
        </span>

        {lastMidiIn && (
          <span className="hidden shrink-0 tabular-nums text-cyan-400/75 sm:inline">
            RX {lastMidiIn.messageType.toUpperCase()} {lastMidiIn.data1}:{lastMidiIn.data2}
          </span>
        )}

        {lastLog && (
          <span className="hidden truncate text-zinc-600 lg:inline">{lastLog.message}</span>
        )}
      </div>

      {/* Subtle right actions */}
      <div className="flex shrink-0 items-center gap-3">
        <span className="hidden text-zinc-600 md:inline">
          Ctrl+Shift+L lock · Ctrl+Shift+H HUD · Esc release
        </span>
        <button
          type="button"
          onClick={handleClick}
          className={`transition ${
            pulse ? 'text-cyan-300' : 'text-zinc-500 hover:text-cyan-300'
          }`}
          title="Send Ch 1 · Note 60 test pulse to VirtualDJ"
        >
          Test MIDI
        </button>
        {status.appVersion && (
          <span
            className="tabular-nums text-zinc-600"
            title={`TrackDeck version v${status.appVersion}`}
          >
            v{status.appVersion}
          </span>
        )}
      </div>
    </footer>
  );
}
