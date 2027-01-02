import {
  Disc3,
  Download,
  Eye,
  HelpCircle,
  Keyboard,
  Lock,
  MousePointerClick,
  Pin,
  ShieldCheck,
  Sliders,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect } from 'react';

interface WelcomeGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  onInstallVdjMapping: () => void;
  onToggleHudOverlay: () => void;
  hudOverlay: boolean;
  midiConnected: boolean;
}

export const ONBOARDING_STORAGE_KEY = 'trackdeck.onboarded.v1';

export function WelcomeGuideModal({
  isOpen,
  onClose,
  onInstallVdjMapping,
  onToggleHudOverlay,
  hudOverlay,
  midiConnected,
}: WelcomeGuideModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="TrackDeck Quick Start Guide"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#0a0a0d] shadow-[0_32px_90px_rgba(0,0,0,0.95)]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-lg border border-white/10 bg-black">
              <img src="/icon-64.png" alt="TrackDeck" className="h-full w-full object-cover" />
            </div>
            <div>
              <h2 className="text-sm font-semibold tracking-tight text-white">
                Welcome to TrackDeck
              </h2>
              <p className="text-[11px] text-zinc-400">
                Quick guide to locking, HUD overlay, and controls
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close guide"
            className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/[0.08] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-4 overflow-y-auto px-5 py-4">
          {/* Section 1: Trackpad Lock / Unlock */}
          <div className="rounded-xl border border-cyan-500/20 bg-cyan-500/[0.04] p-3.5">
            <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold text-cyan-200">
              <Lock className="h-3.5 w-3.5" />
              <span>1. Turn DJ Trackpad Mode ON &amp; OFF</span>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-3">
              <div className="rounded-lg border border-white/[0.07] bg-black/50 p-2.5">
                <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-white">
                  <Keyboard className="h-3.5 w-3.5 text-cyan-300" />
                  <span>Keyboard Shortcut</span>
                </div>
                <p className="text-[11px] leading-relaxed text-zinc-400">
                  Press{' '}
                  <kbd className="rounded border border-white/15 bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] text-white">
                    Ctrl+Shift+L
                  </kbd>{' '}
                  to lock or unlock the trackpad anytime.
                </p>
              </div>
              <div className="rounded-lg border border-white/[0.07] bg-black/50 p-2.5">
                <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-white">
                  <MousePointerClick className="h-3.5 w-3.5 text-violet-300" />
                  <span>Trackpad Gesture</span>
                </div>
                <p className="text-[11px] leading-relaxed text-zinc-400">
                  <strong className="text-zinc-200">Double right-click</strong> (right side twice)
                  or <strong className="text-zinc-200">double-tap with two fingers</strong> to
                  toggle DJ mode / mouse.
                </p>
              </div>
              <div className="rounded-lg border border-white/[0.07] bg-black/50 p-2.5">
                <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-white">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-300" />
                  <span>Emergency Release</span>
                </div>
                <p className="text-[11px] leading-relaxed text-zinc-400">
                  Press{' '}
                  <kbd className="rounded border border-white/15 bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] text-white">
                    Esc
                  </kbd>{' '}
                  at any time to immediately restore your normal Windows mouse cursor.
                </p>
              </div>
            </div>
          </div>

          {/* Section 2: Floating HUD & VirtualDJ Setup */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3.5">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <Eye className="h-3.5 w-3.5 text-cyan-300" />
                  <span>2. Floating HUD Overlay</span>
                </div>
                <button
                  type="button"
                  onClick={onToggleHudOverlay}
                  className={`rounded-md px-2 py-0.5 text-[10px] font-medium transition ${
                    hudOverlay
                      ? 'bg-cyan-500/20 text-cyan-200 hover:bg-cyan-500/30'
                      : 'bg-white/[0.06] text-zinc-400 hover:bg-white/[0.12] hover:text-white'
                  }`}
                >
                  {hudOverlay ? 'HUD: ON' : 'HUD: OFF'}
                </button>
              </div>
              <p className="text-[11px] leading-relaxed text-zinc-400">
                Press{' '}
                <kbd className="rounded border border-white/15 bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] text-white">
                  Ctrl+Shift+H
                </kbd>{' '}
                or click <strong className="text-zinc-200">HUD</strong> to show/hide the click-through
                guide — switches automatically between Controller and Waveforms! Adjust{' '}
                <strong className="text-zinc-200">HUD Opacity (0%–100%)</strong> in Settings.
              </p>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3.5">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <Download className="h-3.5 w-3.5 text-emerald-300" />
                  <span>3. Connect VirtualDJ</span>
                </div>
                <button
                  type="button"
                  onClick={onInstallVdjMapping}
                  className="rounded-md bg-emerald-500/20 px-2 py-0.5 text-[10px] font-medium text-emerald-200 transition hover:bg-emerald-500/30"
                >
                  Install VDJ
                </button>
              </div>
              <p className="text-[11px] leading-relaxed text-zinc-400">
                {midiConnected ? (
                  <>
                    MIDI port <strong className="text-emerald-300">TrackDeck</strong> is connected.
                    Click <strong className="text-zinc-200">Install VDJ</strong> once, then restart
                    VirtualDJ.
                  </>
                ) : (
                  <>
                    Make sure <strong className="text-zinc-200">loopMIDI</strong> is running with a
                    port named <strong className="text-zinc-200">TrackDeck</strong>, then click{' '}
                    <strong className="text-zinc-200">Install VDJ</strong>.
                  </>
                )}
              </p>
            </div>
          </div>

          {/* Section 3: Key Controls & Options */}
          <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3.5">
            <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold text-white">
              <Sparkles className="h-3.5 w-3.5 text-violet-300" />
              <span>4. Essential Controls &amp; Options</span>
            </div>
            <div className="grid gap-2 text-[11px] sm:grid-cols-2">
              <div className="flex items-start gap-2 text-zinc-400">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                <span>
                  <strong className="text-zinc-200">Safe Touch (2× Tap):</strong> On by default on
                  laptop so accidental brushes don&apos;t bump controls—double-tap to arm/press.
                  Toggle inside <strong className="text-zinc-200">Settings</strong>.
                </span>
              </div>
              <div className="flex items-start gap-2 text-zinc-400">
                <Disc3 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-300" />
                <span>
                  <strong className="text-zinc-200">Free Spin:</strong> Toggle on the top bar to
                  flick the jog wheel for a weighted CDJ backspin/free-spin synced with VirtualDJ.
                </span>
              </div>
              <div className="flex items-start gap-2 text-zinc-400">
                <Sliders className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-300" />
                <span>
                  <strong className="text-zinc-200">EQ ↔ Stems &amp; Pads:</strong> Switch the top
                  mixer pill between EQ and 5-Stem knobs; use <strong className="text-zinc-200">Cues</strong>,{' '}
                  <strong className="text-zinc-200">Loops</strong>, and{' '}
                  <strong className="text-zinc-200">Stems</strong> pads below each deck.
                </span>
              </div>
              <div className="flex items-start gap-2 text-zinc-400">
                <Smartphone className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet-300" />
                <span>
                  <strong className="text-zinc-200">Phone Remote:</strong> Click{' '}
                  <strong className="text-zinc-200">Phone</strong> in the top bar and scan the QR
                  code on the same Wi-Fi for a full-screen wireless deck.
                </span>
              </div>
              <div className="flex items-start gap-2 text-zinc-400 sm:col-span-2">
                <Pin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-300" />
                <span>
                  <strong className="text-zinc-200">Settings Hub:</strong> Switch{' '}
                  <strong className="text-zinc-200">Club Mix / Scratch</strong> presets, tune Jog &amp;
                  Knob sensitivity, change Crossfader curve, pin{' '}
                  <strong className="text-zinc-200">Always-on-Top</strong>, adjust{' '}
                  <strong className="text-zinc-200">Window &amp; HUD Opacity (0%–100%)</strong>, check
                  for updates (cyan dot alerts you when a new version is ready), or switch between{' '}
                  <strong className="text-zinc-200">Deck</strong> and{' '}
                  <strong className="text-zinc-200">Raw</strong> views.
                </span>
              </div>
            </div>
          </div>

          {/* Section 5: Live 3-Band HD Waveforms */}
          <div className="rounded-xl border border-violet-500/20 bg-violet-500/[0.04] p-3.5">
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-violet-200">
              <Disc3 className="h-3.5 w-3.5" />
              <span>5. Live 3-Band HD Waveforms &amp; Gestures</span>
            </div>
            <div className="grid gap-2 text-[11px] sm:grid-cols-2">
              <div className="text-zinc-400">
                <strong className="text-zinc-200">Switch Pages:</strong> On laptop,{' '}
                <strong className="text-zinc-200">2-finger swipe Left/Right</strong> (while locked),
                click the <strong className="text-zinc-200">› / ‹</strong> edge buttons, or press{' '}
                <kbd className="rounded border border-white/15 bg-white/[0.08] px-1 py-0.5 font-mono text-[10px] text-white">
                  ←
                </kbd>{' '}
                <kbd className="rounded border border-white/15 bg-white/[0.08] px-1 py-0.5 font-mono text-[10px] text-white">
                  →
                </kbd>
                . On phone, swipe from the edge or tap <strong className="text-zinc-200">› / ‹</strong>.
              </div>
              <div className="text-zinc-400">
                <strong className="text-zinc-200">Scrub &amp; Free Spin:</strong> Drag directly on
                either zoomed wave (or <strong className="text-zinc-200">1 finger top/bottom half</strong>{' '}
                on the locked touchpad) to scratch Deck 1 / Deck 2 — flick with{' '}
                <strong className="text-zinc-200">Free Spin</strong> ON to coast paused or playing.
              </div>
              <div className="text-zinc-400">
                <strong className="text-zinc-200">Zoom (1.5s ↔ FULL):</strong>{' '}
                <strong className="text-zinc-200">2-finger pinch/spread</strong> on touchpad or phone,
                scroll wheel on laptop, or use the bottom{' '}
                <strong className="text-zinc-200">- / slider / + / Full</strong> bar.
              </div>
              <div className="text-zinc-400">
                <strong className="text-zinc-200">Overview Seek Bar:</strong> Click or drag the white
                playhead bar on either full-track overview wave to jump instantly in sync with
                VirtualDJ.
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-white/[0.08] bg-black/50 px-5 py-3">
          <span className="flex items-center gap-1.5 text-[11px] text-zinc-500">
            <HelpCircle className="h-3.5 w-3.5" />
            Reopen anytime via the <strong className="text-zinc-300">?</strong> button in the top bar
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-cyan-500 px-4 py-1.5 text-xs font-semibold text-black transition hover:bg-cyan-400"
          >
            Got it, let&apos;s DJ
          </button>
        </div>
      </div>
    </div>
  );
}
