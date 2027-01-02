import {
  Disc3,
  Download,
  Eye,
  EyeOff,
  Hand,
  HelpCircle,
  Lock,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Scan,
  Send,
  Settings2,
  Smartphone,
  Trash2,
  Unlock,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  EngineStatus,
  MixingPreset,
  SensitivitySettings,
} from '../types/trackdeck';

export type SurfaceMode = 'deck' | 'raw';

interface TopStatusBarProps {
  status: EngineStatus;
  activeFingers: number;
  isHosted: boolean;
  surfaceMode: SurfaceMode;
  sensitivity: SensitivitySettings;
  presets: MixingPreset[];
  activePresetId: string;
  onSelectPreset: (preset: MixingPreset) => void;
  onSavePreset: (name: string) => void;
  onDeletePreset: (id: string) => void;
  onChangeSensitivity: (next: SensitivitySettings) => void;
  onToggleFreeSpin: () => void;
  onChangeSurfaceMode: (mode: SurfaceMode) => void;
  onToggleLock: () => void;
  onToggleDoubleClickLock: () => void;
  onToggleHudOverlay: () => void;
  onOpenPhoneModal: () => void;
  onOpenGuide: () => void;
  onToggleTopmost: () => void;
  onChangeOpacity: (opacity: number) => void;
  onChangeHudOpacity: (opacity: number) => void;
  onRescanMidi: () => void;
  onInstallVdjMapping: () => void;
  onCheckForUpdates: () => void;
  onShowUpdate?: () => void;
  updateAvailableVersion?: string;
  onSendTestMidi: () => void;
}

export function TopStatusBar({
  status,
  activeFingers,
  isHosted,
  surfaceMode,
  sensitivity,
  presets,
  activePresetId,
  onSelectPreset,
  onSavePreset,
  onDeletePreset,
  onChangeSensitivity,
  onToggleFreeSpin,
  onChangeSurfaceMode,
  onToggleLock,
  onToggleDoubleClickLock,
  onToggleHudOverlay,
  onOpenPhoneModal,
  onOpenGuide,
  onToggleTopmost,
  onChangeOpacity,
  onChangeHudOpacity,
  onRescanMidi,
  onInstallVdjMapping,
  onCheckForUpdates,
  onShowUpdate,
  updateAvailableVersion,
  onSendTestMidi,
}: TopStatusBarProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');
  const settingsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!settingsOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) {
        setSettingsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSettingsOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [settingsOpen]);

  const midiBadgeText = status.midiConnected
    ? status.midiInConnected
      ? 'MIDI 2-Way'
      : 'MIDI OK'
    : 'No MIDI';

  const midiTitle = status.midiConnected
    ? `Out: ${status.midiPortName} | In: ${
        status.midiInConnected ? status.midiInPortName : 'Not Connected'
      } — click to rescan`
    : 'No loopMIDI port containing "TrackDeck" found — click to rescan';

  const handleSave = () => {
    const trimmed = newPresetName.trim();
    if (!trimmed) return;
    onSavePreset(trimmed);
    setNewPresetName('');
  };

  return (
    <header className="relative z-30 flex items-center justify-between border-b border-white/[0.06] px-2 pb-2 pt-0.5">
      {/* Left: Brand + compact inline live dots */}
      <div className="flex min-w-0 items-center gap-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/10 bg-black">
            <img
              src="/icon-64.png"
              alt="TrackDeck logo"
              className="h-full w-full object-cover"
            />
          </div>
          <span className="text-[13px] font-semibold tracking-tight text-white">
            TrackDeck
          </span>
          {!isHosted && (
            <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-zinc-400">
              Preview
            </span>
          )}
        </div>

        {/* Minimal inline status indicators (no heavy pill boxes) */}
        <div className="hidden items-center gap-3.5 font-mono text-[10px] text-zinc-500 sm:flex">
          <span
            className="flex items-center gap-1.5"
            title={
              status.touchpadDetected
                ? `Precision Touchpad: ${status.touchpadName}`
                : 'No Precision Touchpad detected yet'
            }
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                status.touchpadLive
                  ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]'
                  : 'bg-zinc-600'
              }`}
            />
            <span className={status.touchpadLive ? 'text-emerald-300' : 'text-zinc-500'}>
              {status.touchpadLive ? 'Pad Live' : 'Pad Idle'}
            </span>
          </span>

          <button
            type="button"
            onClick={onRescanMidi}
            title={midiTitle}
            className="flex items-center gap-1.5 transition hover:text-zinc-200"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                status.midiConnected
                  ? 'bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.85)]'
                  : 'bg-rose-500'
              }`}
            />
            <span className={status.midiConnected ? 'text-cyan-300/90' : 'text-rose-400'}>
              {midiBadgeText}
            </span>
          </button>

          <span className="flex items-center gap-1 tabular-nums text-zinc-500">
            <Hand className={`h-3 w-3 ${activeFingers > 0 ? 'text-cyan-300' : 'text-zinc-600'}`} />
            <span className={activeFingers > 0 ? 'text-cyan-200' : 'text-zinc-400'}>
              {activeFingers}
            </span>
          </span>
        </div>
      </div>

      {/* Right: Calm, focused status-bar toggles */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onToggleFreeSpin}
          title={
            sensitivity.freeSpin
              ? 'Free Spin ON — flick the jog wheel for a long weighted backspin/spin (click to turn OFF)'
              : 'Free Spin OFF — jog stops instantly when you lift your finger (click to turn ON)'
          }
          className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition ${
            sensitivity.freeSpin
              ? 'bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
              : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'
          }`}
        >
          <Disc3 className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Free Spin</span>
        </button>

        <button
          type="button"
          onClick={onOpenPhoneModal}
          title="Connect an Android phone or tablet over Wi-Fi (QR Code)"
          className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition ${
            status.phoneConnectedCount > 0
              ? 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
              : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'
          }`}
        >
          <Smartphone className="h-3.5 w-3.5" />
          <span>
            {status.phoneConnectedCount > 0 ? `Phone · ${status.phoneConnectedCount}` : 'Phone'}
          </span>
        </button>

        <button
          type="button"
          onClick={onToggleHudOverlay}
          title={
            status.hudOverlay
              ? 'Floating Touchpad HUD ON · Ctrl+Shift+H to hide (shows glowing finger dots over VirtualDJ while locked)'
              : 'Floating Touchpad HUD OFF · Ctrl+Shift+H to show'
          }
          className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition ${
            status.hudOverlay
              ? 'bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
              : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'
          }`}
        >
          {status.hudOverlay ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
          <span className="hidden sm:inline">HUD</span>
        </button>

        <button
          type="button"
          onClick={onOpenGuide}
          title="Quick Start Guide (Shortcuts, HUD, Safe Touch & Setup)"
          aria-label="Open Quick Start Guide"
          className="flex items-center justify-center rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/[0.06] hover:text-cyan-200"
        >
          <HelpCircle className="h-3.5 w-3.5" />
        </button>

        {/* Consolidated Settings Hub (solid opaque #0b0b0e popover) */}
        <div className="relative" ref={settingsRef}>
          <button
            type="button"
            onClick={() => setSettingsOpen((v) => !v)}
            title={
              updateAvailableVersion
                ? `Settings · Update v${updateAvailableVersion} available!`
                : 'Settings, Presets, Opacity, View & VirtualDJ'
            }
            className={`relative flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition ${
              settingsOpen
                ? 'bg-white/[0.12] text-white'
                : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <Settings2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Settings</span>
            {updateAvailableVersion && (
              <span
                aria-label={`Update v${updateAvailableVersion} available`}
                className="absolute right-1 top-1 h-2 w-2 rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.95)]"
              />
            )}
          </button>

          {settingsOpen && (
            <div className="absolute right-0 top-10 z-50 w-72 rounded-2xl border border-white/15 bg-[#0b0b0e] p-3.5 shadow-[0_24px_60px_rgba(0,0,0,0.95)]">
              {/* Presets */}
              <div className="mb-3">
                <div className="mb-1.5 font-mono text-[10px] font-semibold uppercase tracking-widest text-zinc-400">
                  Preset
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {presets.map((preset) => {
                    const selected = preset.id === activePresetId;
                    return (
                      <div
                        key={preset.id}
                        className={`flex items-center rounded-lg border text-[11px] transition ${
                          selected
                            ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-100'
                            : 'border-white/10 bg-white/[0.03] text-zinc-300 hover:border-white/20'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectPreset(preset)}
                          className="px-2.5 py-1 font-medium"
                        >
                          {preset.name}
                        </button>
                        {!preset.builtIn && (
                          <button
                            type="button"
                            onClick={() => onDeletePreset(preset.id)}
                            className="pr-1.5 text-zinc-500 hover:text-rose-300"
                            title={`Delete "${preset.name}"`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
                <div className="mt-2 flex gap-1.5">
                  <input
                    type="text"
                    value={newPresetName}
                    onChange={(e) => setNewPresetName(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSave()}
                    placeholder="Save preset as..."
                    className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/80 px-2 py-1 text-[11px] text-white placeholder:text-zinc-600 focus:border-cyan-400/50 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleSave}
                    disabled={!newPresetName.trim()}
                    className="flex items-center gap-1 rounded-lg border border-cyan-400/35 bg-cyan-500/15 px-2 py-1 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-40"
                  >
                    <Plus className="h-3 w-3" />
                    Save
                  </button>
                </div>
              </div>

              {/* Sensitivity & Curve */}
              <div className="space-y-2.5 border-t border-white/[0.08] pt-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-zinc-400">
                    Sensitivity & Curve
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeSensitivity({
                        jogSpeed: 1,
                        knobSensitivity: 1,
                        crossfaderCurve: 'linear',
                        safeTouch: sensitivity.safeTouch,
                        freeSpin: sensitivity.freeSpin,
                      })
                    }
                    className="font-mono text-[10px] text-cyan-400 hover:text-cyan-200"
                  >
                    Reset
                  </button>
                </div>

                <label className="block space-y-1">
                  <div className="flex justify-between font-mono text-[10px] text-zinc-400">
                    <span>Jog Wheel Speed</span>
                    <span className="tabular-nums text-cyan-300">{sensitivity.jogSpeed.toFixed(1)}×</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={2.5}
                    step={0.1}
                    value={sensitivity.jogSpeed}
                    onChange={(e) =>
                      onChangeSensitivity({ ...sensitivity, jogSpeed: Number(e.target.value) })
                    }
                    className="h-1 w-full cursor-pointer accent-cyan-400"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex justify-between font-mono text-[10px] text-zinc-400">
                    <span>Knob Sensitivity</span>
                    <span className="tabular-nums text-violet-300">{sensitivity.knobSensitivity.toFixed(1)}×</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={2.5}
                    step={0.1}
                    value={sensitivity.knobSensitivity}
                    onChange={(e) =>
                      onChangeSensitivity({ ...sensitivity, knobSensitivity: Number(e.target.value) })
                    }
                    className="h-1 w-full cursor-pointer accent-violet-400"
                  />
                </label>

                <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/[0.08] bg-black/70 p-1">
                  <button
                    type="button"
                    onClick={() => onChangeSensitivity({ ...sensitivity, crossfaderCurve: 'linear' })}
                    className={`rounded-lg py-1 font-mono text-[10px] font-medium transition ${
                      sensitivity.crossfaderCurve === 'linear'
                        ? 'bg-cyan-500/20 text-cyan-200'
                        : 'text-zinc-500 hover:text-zinc-200'
                    }`}
                  >
                    Linear
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeSensitivity({ ...sensitivity, crossfaderCurve: 'sharp' })}
                    className={`rounded-lg py-1 font-mono text-[10px] font-medium transition ${
                      sensitivity.crossfaderCurve === 'sharp'
                        ? 'bg-amber-500/20 text-amber-200'
                        : 'text-zinc-500 hover:text-zinc-200'
                    }`}
                  >
                    Sharp Cut
                  </button>
                </div>
              </div>

              {/* Touchpad & Window */}
              <div className="mt-3 space-y-2 border-t border-white/[0.08] pt-3">
                <div className="flex items-center justify-between">
                  <div className="leading-tight">
                    <span className="block font-mono text-[10px] text-zinc-200">Safe Touch (2× Tap)</span>
                    <span className="text-[9px] text-zinc-500">Double-tap all controls & buttons</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeSensitivity({ ...sensitivity, safeTouch: !sensitivity.safeTouch })
                    }
                    className={`rounded-lg border px-2.5 py-0.5 font-mono text-[10px] font-medium transition ${
                      sensitivity.safeTouch
                        ? 'border-amber-400/45 bg-amber-500/20 text-amber-200'
                        : 'border-white/10 bg-black/70 text-zinc-500'
                    }`}
                  >
                    {sensitivity.safeTouch ? 'ON' : 'OFF'}
                  </button>
                </div>

                <div className="flex items-center justify-between">
                  <div className="leading-tight">
                    <span className="block font-mono text-[10px] text-zinc-200">Double Right-Click</span>
                    <span className="text-[9px] text-zinc-500">Toggle DJ lock anywhere</span>
                  </div>
                  <button
                    type="button"
                    onClick={onToggleDoubleClickLock}
                    className={`rounded-lg border px-2.5 py-0.5 font-mono text-[10px] font-medium transition ${
                      status.doubleClickToggle
                        ? 'border-cyan-400/45 bg-cyan-500/20 text-cyan-200'
                        : 'border-white/10 bg-black/70 text-zinc-500'
                    }`}
                  >
                    {status.doubleClickToggle ? 'ON' : 'OFF'}
                  </button>
                </div>

                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] text-zinc-200">Always on Top</span>
                  <button
                    type="button"
                    onClick={onToggleTopmost}
                    className={`flex items-center gap-1 rounded-lg border px-2 py-0.5 font-mono text-[10px] font-medium transition ${
                      status.isTopmost
                        ? 'border-cyan-400/45 bg-cyan-500/20 text-cyan-200'
                        : 'border-white/10 bg-black/70 text-zinc-500'
                    }`}
                  >
                    {status.isTopmost ? <Pin className="h-3 w-3" /> : <PinOff className="h-3 w-3" />}
                    {status.isTopmost ? 'ON' : 'OFF'}
                  </button>
                </div>

                <label className="block space-y-1 pt-0.5">
                  <div className="flex justify-between font-mono text-[10px] text-zinc-400">
                    <span>Window Opacity</span>
                    <span className="tabular-nums text-zinc-200">{Math.round(status.opacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={40}
                    max={100}
                    step={2}
                    value={Math.round(status.opacity * 100)}
                    onChange={(e) => onChangeOpacity(Number(e.target.value) / 100)}
                    className="h-1 w-full cursor-pointer accent-cyan-400"
                  />
                </label>

                <label className="block space-y-1 pt-0.5">
                  <div className="flex justify-between font-mono text-[10px] text-zinc-400">
                    <span>HUD Opacity</span>
                    <span className="tabular-nums text-zinc-200">{Math.round((status.hudOpacity ?? 1) * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={25}
                    max={100}
                    step={2}
                    value={Math.round((status.hudOpacity ?? 1) * 100)}
                    onChange={(e) => onChangeHudOpacity(Number(e.target.value) / 100)}
                    className="h-1 w-full cursor-pointer accent-violet-400"
                  />
                </label>

                <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/[0.08] bg-black/70 p-1">
                  <button
                    type="button"
                    onClick={() => onChangeSurfaceMode('deck')}
                    className={`flex items-center justify-center gap-1 rounded-lg py-1 font-mono text-[10px] font-medium transition ${
                      surfaceMode === 'deck' ? 'bg-white/[0.12] text-white' : 'text-zinc-500 hover:text-zinc-200'
                    }`}
                  >
                    <Disc3 className="h-3 w-3" />
                    Deck View
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeSurfaceMode('raw')}
                    className={`flex items-center justify-center gap-1 rounded-lg py-1 font-mono text-[10px] font-medium transition ${
                      surfaceMode === 'raw' ? 'bg-white/[0.12] text-white' : 'text-zinc-500 hover:text-zinc-200'
                    }`}
                  >
                    <Scan className="h-3 w-3" />
                    Raw Touch
                  </button>
                </div>
              </div>

              {/* Actions */}
              <div className="mt-3 space-y-1.5 border-t border-white/[0.08] pt-3">
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onInstallVdjMapping();
                      setSettingsOpen(false);
                    }}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-cyan-400/30 bg-cyan-500/15 py-1.5 text-[11px] font-medium text-cyan-200 transition hover:bg-cyan-500/25"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Install VDJ
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (updateAvailableVersion && onShowUpdate) {
                        onShowUpdate();
                      } else {
                        onCheckForUpdates();
                      }
                      setSettingsOpen(false);
                    }}
                    className={`relative flex items-center justify-center gap-1.5 rounded-xl border py-1.5 text-[11px] font-medium transition ${
                      updateAvailableVersion
                        ? 'border-cyan-400/45 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                        : 'border-white/10 bg-white/[0.05] text-zinc-200 hover:bg-white/[0.1]'
                    }`}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    {updateAvailableVersion ? `v${updateAvailableVersion}` : 'Updates'}
                    {updateAvailableVersion && (
                      <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.95)]" />
                    )}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={onSendTestMidi}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] py-1.5 text-[11px] font-medium text-zinc-200 transition hover:bg-white/[0.09]"
                >
                  <Send className="h-3.5 w-3.5" />
                  Test MIDI
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Primary Lock Toggle */}
        <button
          type="button"
          onClick={onToggleLock}
          title={
            status.doubleClickToggle
              ? 'Lock Trackpad · Double right-click anywhere, Ctrl+Shift+L, or Esc'
              : 'Lock Trackpad · Ctrl+Shift+L or Esc to release'
          }
          className={`ml-1 flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-semibold transition ${
            status.isLocked
              ? 'border-amber-400/55 bg-amber-500/20 text-amber-200 shadow-[0_0_20px_-6px_rgba(245,158,11,0.65)]'
              : 'border-white/15 bg-white/[0.06] text-white hover:border-white/30 hover:bg-white/[0.11]'
          }`}
        >
          {status.isLocked ? (
            <Lock className="h-3.5 w-3.5 text-amber-300" />
          ) : (
            <Unlock className="h-3.5 w-3.5 text-zinc-300" />
          )}
          <span>{status.isLocked ? 'Locked' : 'Lock'}</span>
        </button>
      </div>
    </header>
  );
}
