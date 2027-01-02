import { AlertCircle, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Maximize2, Send, Sun, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { GlassdeckController } from './components/GlassdeckController';
import { MidiDock } from './components/MidiDock';
import { PhoneConnectModal } from './components/PhoneConnectModal';
import { TopStatusBar, type SurfaceMode } from './components/TopStatusBar';
import { TouchpadVisualizer } from './components/TouchpadVisualizer';
import { UpdateBanner } from './components/UpdateBanner';
import { WaveformView } from './components/WaveformView';
import {
  ONBOARDING_STORAGE_KEY,
  WelcomeGuideModal,
} from './components/WelcomeGuideModal';
import {
  BUILT_IN_PRESETS,
  loadActivePresetId,
  loadCustomPresets,
  saveActivePresetId,
  saveCustomPresets,
} from './config/presets';
import { useTrackDeckBridge } from './hooks/useTrackDeckBridge';
import type { MixingPreset, SensitivitySettings } from './types/trackdeck';

export function App() {
  const [surfaceMode, setSurfaceMode] = useState<SurfaceMode>('deck');
  const [activePage, setActivePage] = useState<0 | 1>(0); // 0 = Controller, 1 = Waveforms
  const [phoneModalOpen, setPhoneModalOpen] = useState(false);
  const swipeStartRef = useRef<{ x: number; y: number; active: boolean }>({ x: 0, y: 0, active: false });
  const activePageRef = useRef<0 | 1>(0);
  const surfaceModeRef = useRef<SurfaceMode>('deck');
  activePageRef.current = activePage;
  surfaceModeRef.current = surfaceMode;
  const [guideOpen, setGuideOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(ONBOARDING_STORAGE_KEY) !== '1';
    } catch {
      return true;
    }
  });
  const [phoneBarHidden, setPhoneBarHidden] = useState(false);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);

  const handleCloseGuide = () => {
    setGuideOpen(false);
    try {
      localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  };
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  const [customPresets, setCustomPresets] = useState<MixingPreset[]>(() =>
    loadCustomPresets()
  );
  const presets = useMemo(
    () => [...BUILT_IN_PRESETS, ...customPresets],
    [customPresets]
  );

  const [activePresetId, setActivePresetId] = useState<string>(() => {
    const savedId = loadActivePresetId();
    const all = [...BUILT_IN_PRESETS, ...loadCustomPresets()];
    return all.some((p) => p.id === savedId) ? savedId : 'club-mix';
  });

  const [sensitivity, setSensitivity] = useState<SensitivitySettings>(() => {
    const all = [...BUILT_IN_PRESETS, ...loadCustomPresets()];
    const matched = all.find((p) => p.id === loadActivePresetId()) ?? BUILT_IN_PRESETS[0];
    // Enable Safe Touch (2× Tap) by default on laptop trackpad, keep instant direct touch on phone
    const isPhone =
      !window.chrome?.webview &&
      (new URLSearchParams(window.location.search).get('mode') === 'phone' ||
        /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent));
    let savedFreeSpin = true;
    try {
      const raw = localStorage.getItem('trackdeck.freeSpin');
      if (raw === '0' || raw === 'false') savedFreeSpin = false;
    } catch {
      // Ignore storage errors
    }
    return {
      jogSpeed: matched.jogSpeed,
      knobSensitivity: matched.knobSensitivity,
      crossfaderCurve: matched.crossfaderCurve,
      safeTouch: !isPhone,
      freeSpin: savedFreeSpin,
    };
  });

  const sensitivityRef = useRef<SensitivitySettings>(sensitivity);

  const handleChangeSensitivity = (next: SensitivitySettings) => {
    sensitivityRef.current = next;
    setSensitivity(next);
    if (typeof next.freeSpin === 'boolean') {
      try {
        localStorage.setItem('trackdeck.freeSpin', next.freeSpin ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
    }
    setActivePresetId('custom');
    saveActivePresetId('custom');
  };

  const handleToggleFreeSpin = () => {
    const nextVal = !sensitivity.freeSpin;
    const next: SensitivitySettings = { ...sensitivity, freeSpin: nextVal };
    sensitivityRef.current = next;
    setSensitivity(next);
    try {
      localStorage.setItem('trackdeck.freeSpin', nextVal ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
  };

  const handleSelectPreset = (preset: MixingPreset) => {
    const next: SensitivitySettings = {
      jogSpeed: preset.jogSpeed,
      knobSensitivity: preset.knobSensitivity,
      crossfaderCurve: preset.crossfaderCurve,
      safeTouch: sensitivity.safeTouch,
      freeSpin: sensitivity.freeSpin,
    };
    sensitivityRef.current = next;
    setSensitivity(next);
    setActivePresetId(preset.id);
    saveActivePresetId(preset.id);
  };

  const handleSavePreset = (name: string) => {
    const id = `custom-${Date.now()}`;
    const created: MixingPreset = {
      id,
      name,
      jogSpeed: sensitivity.jogSpeed,
      knobSensitivity: sensitivity.knobSensitivity,
      crossfaderCurve: sensitivity.crossfaderCurve,
      builtIn: false,
    };
    const nextList = [...customPresets, created];
    setCustomPresets(nextList);
    saveCustomPresets(nextList);
    setActivePresetId(id);
    saveActivePresetId(id);
  };

  const handleDeletePreset = (id: string) => {
    const nextList = customPresets.filter((p) => p.id !== id);
    setCustomPresets(nextList);
    saveCustomPresets(nextList);
    if (activePresetId === id) {
      handleSelectPreset(BUILT_IN_PRESETS[0]);
    }
  };

  const {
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
  } = useTrackDeckBridge();

  // Keep Android phone screen awake while DJing
  const toggleWakeLock = async () => {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (wakeLockRef.current) {
      await wakeLockRef.current.release();
      wakeLockRef.current = null;
      setWakeLockActive(false);
      return;
    }
    if (!nav.wakeLock) return;
    try {
      wakeLockRef.current = await nav.wakeLock.request('screen');
      setWakeLockActive(true);
    } catch {
      setWakeLockActive(false);
    }
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
    }
  };

  // Prevent Windows touchpad pinch-to-zoom from zooming the whole app UI
  useEffect(() => {
    const blockPinchZoom = (e: WheelEvent) => {
      if (e.ctrlKey) {
        e.preventDefault();
      }
    };
    window.addEventListener('wheel', blockPinchZoom, { passive: false });
    return () => window.removeEventListener('wheel', blockPinchZoom);
  }, []);

  // Sync floating HUD overlay blueprint with the active page (Controller vs Waveforms)
  useEffect(() => {
    if (!isPhoneMode) {
      setHudPage(activePage === 1 && surfaceMode === 'deck' ? 'waves' : 'deck');
    }
  }, [activePage, surfaceMode, isPhoneMode, setHudPage]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.key === 'ArrowRight' && activePage === 0 && !isPhoneMode) {
        setActivePage(1);
      } else if (e.key === 'ArrowLeft' && activePage === 1 && !isPhoneMode) {
        setActivePage(0);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePage, isPhoneMode]);

  useEffect(() => {
    return () => {
      wakeLockRef.current?.release().catch(() => {});
    };
  }, []);

  // Windows Precision Touchpad: 2-finger horizontal swipe switches between Main Deck <-> Waveforms when locked
  useEffect(() => {
    if (isPhoneMode) return;
    let startAvgX = 0;
    let startAvgY = 0;
    let tracking = false;
    let lastSwitchAt = 0;
    let startDist = 0;

    return subscribeTouch((contacts) => {
      if (!isLockedRef.current || surfaceModeRef.current !== 'deck') {
        tracking = false;
        return;
      }

      if (contacts.length !== 2) {
        tracking = false;
        return;
      }

      const [a, b] = contacts;
      const avgX = (a.x + b.x) * 0.5;
      const avgY = (a.y + b.y) * 0.5;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);

      if (!tracking) {
        tracking = true;
        startAvgX = avgX;
        startAvgY = avgY;
        startDist = dist;
        return;
      }

      const dx = avgX - startAvgX;
      const dy = avgY - startAvgY;
      const dDist = Math.abs(dist - startDist);
      const now = performance.now();

      // Only trigger page switch on a clean horizontal 2-finger swipe (not a pinch-to-zoom!)
      if (
        now - lastSwitchAt > 550 &&
        dDist < 0.08 &&
        Math.abs(dx) > 0.17 &&
        Math.abs(dx) > Math.abs(dy) * 1.45
      ) {
        if (dx < 0 && activePageRef.current === 0) {
          setActivePage(1);
          lastSwitchAt = now;
          tracking = false;
        } else if (dx > 0 && activePageRef.current === 1) {
          setActivePage(0);
          lastSwitchAt = now;
          tracking = false;
        }
      }
    });
  }, [isPhoneMode, isLockedRef, subscribeTouch]);

  // Full-screen Android Phone / Tablet Controller Layout
  if (isPhoneMode) {
    return (
      <main
        className="touch-surface relative flex h-[100dvh] w-screen flex-col gap-1 overflow-hidden bg-black"
        style={{
          paddingTop: 'max(6px, env(safe-area-inset-top))',
          paddingBottom: 'max(6px, env(safe-area-inset-bottom))',
          paddingLeft: 'max(10px, env(safe-area-inset-left))',
          paddingRight: 'max(10px, env(safe-area-inset-right))',
        }}
      >
        {phoneBarHidden ? (
          <button
            type="button"
            onClick={() => setPhoneBarHidden(false)}
            aria-label="Show status bar"
            title="Show status bar"
            className="absolute left-1/2 top-0.5 z-40 flex h-5 w-11 -translate-x-1/2 items-center justify-center rounded-b-lg border border-t-0 border-white/15 bg-black/75 text-zinc-400 backdrop-blur-md transition hover:text-white active:scale-95"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        ) : (
          <header className="flex h-8 shrink-0 items-center justify-between border-b border-white/[0.06] px-1">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex items-center gap-1.5">
                <img
                  src="/icon-64.png"
                  alt="TrackDeck"
                  className="h-[18px] w-[18px] rounded-md border border-white/10 object-cover"
                />
                <span className="text-[12px] font-semibold tracking-tight text-white">
                  TrackDeck
                </span>
              </div>

              <div className="flex items-center gap-2.5 text-[10px] font-medium">
                <span className="flex items-center gap-1">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      wsConnected
                        ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]'
                        : 'bg-rose-500'
                    }`}
                  />
                  <span className={wsConnected ? 'text-emerald-300' : 'text-rose-400'}>
                    {wsConnected ? 'Live' : 'Offline'}
                  </span>
                </span>
                <span className="flex items-center gap-1">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      status.midiConnected
                        ? 'bg-cyan-400 shadow-[0_0_6px_rgba(34,211,238,0.85)]'
                        : 'bg-zinc-600'
                    }`}
                  />
                  <span className={status.midiConnected ? 'text-cyan-300/90' : 'text-zinc-500'}>
                    {status.midiConnected ? 'MIDI' : 'No MIDI'}
                  </span>
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleToggleFreeSpin}
                className={`rounded-md px-2 py-1 text-[10px] font-medium transition ${
                  sensitivity.freeSpin
                    ? 'bg-cyan-500/15 text-cyan-200'
                    : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'
                }`}
                title="Toggle jog wheel Free Spin inertia"
              >
                {sensitivity.freeSpin ? 'Spin On' : 'Spin Off'}
              </button>
              <button
                type="button"
                onClick={() =>
                  handleChangeSensitivity({
                    ...sensitivity,
                    safeTouch: !sensitivity.safeTouch,
                  })
                }
                className={`rounded-md px-2 py-1 text-[10px] font-medium transition ${
                  sensitivity.safeTouch
                    ? 'bg-amber-500/15 text-amber-200'
                    : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'
                }`}
                title="Require double-tap on controls"
              >
                {sensitivity.safeTouch ? 'Safe 2×' : 'Direct'}
              </button>
              <button
                type="button"
                onClick={sendTestMidi}
                className="flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-medium text-zinc-300 transition hover:bg-white/[0.06] hover:text-cyan-200"
              >
                <Send className="h-3 w-3" />
                <span>Test</span>
              </button>
              <button
                type="button"
                onClick={toggleWakeLock}
                className={`rounded-md p-1 transition ${
                  wakeLockActive
                    ? 'bg-amber-500/15 text-amber-200'
                    : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'
                }`}
                aria-label="Keep screen awake"
              >
                <Sun className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={toggleFullscreen}
                className="rounded-md p-1 text-zinc-400 transition hover:bg-white/[0.06] hover:text-white"
                aria-label="Toggle fullscreen"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setPhoneBarHidden(true)}
                className="rounded-md p-1 text-zinc-400 transition hover:bg-white/[0.06] hover:text-white"
                aria-label="Hide status bar"
                title="Hide status bar"
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </button>
            </div>
          </header>
        )}

        <div
          className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
          onTouchStart={(e) => {
            if (e.touches.length !== 1) {
              swipeStartRef.current.active = false;
              return;
            }
            const t = e.touches[0];
            // Allow page swipe only from the far left/right 32px edges so waveform dragging always scrubs the song
            const nearEdge = t.clientX < 32 || t.clientX > window.innerWidth - 32;
            if (nearEdge) {
              swipeStartRef.current = { x: t.clientX, y: t.clientY, active: true };
            } else {
              swipeStartRef.current.active = false;
            }
          }}
          onTouchEnd={(e) => {
            if (!swipeStartRef.current.active || e.changedTouches.length === 0) return;
            const t = e.changedTouches[0];
            const dx = t.clientX - swipeStartRef.current.x;
            const dy = t.clientY - swipeStartRef.current.y;
            swipeStartRef.current.active = false;
            if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.35) {
              if (dx < 0 && activePage === 0) setActivePage(1);
              else if (dx > 0 && activePage === 1) setActivePage(0);
            }
          }}
        >
          <div
            className="flex h-full w-[200%] transition-transform duration-300 ease-out"
            style={{ transform: activePage === 0 ? 'translateX(0%)' : 'translateX(-50%)' }}
          >
            <div className="flex h-full min-h-0 w-1/2 shrink-0 flex-col">
              <GlassdeckController
                contactsRef={contactsRef}
                isLockedRef={isLockedRef}
                feedbackRef={feedbackRef}
                subscribeTouch={subscribeTouch}
                sensitivityRef={sensitivityRef}
                isLocked={false}
                isHosted={false}
                isPhoneMode
                sendNoteOn={sendNoteOn}
                sendNoteOff={sendNoteOff}
                sendCC={sendCC}
              />
            </div>
            <div className="flex h-full min-h-0 w-1/2 shrink-0 flex-col">
              <WaveformView
                feedbackRef={feedbackRef}
                sensitivityRef={sensitivityRef}
                contactsRef={contactsRef}
                isLockedRef={isLockedRef}
                subscribeTouch={subscribeTouch}
                isActive={activePage === 1}
                isPhoneMode
                sendNoteOn={sendNoteOn}
                sendNoteOff={sendNoteOff}
                sendCC={sendCC}
              />
            </div>
          </div>

          {/* Subtle edge swipe arrow button on phone too */}
          {activePage === 0 ? (
            <button
              type="button"
              onClick={() => setActivePage(1)}
              aria-label="Show Waveforms"
              title="Waveforms"
              className="absolute right-0.5 top-1/2 z-30 flex h-12 w-6 -translate-y-1/2 items-center justify-center rounded-l-xl border border-r-0 border-white/15 bg-black/75 text-cyan-300 backdrop-blur-md transition active:scale-95"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setActivePage(0)}
              aria-label="Back to Controller"
              title="Controller"
              className="absolute left-0.5 top-1/2 z-30 flex h-12 w-6 -translate-y-1/2 items-center justify-center rounded-r-xl border border-l-0 border-white/15 bg-black/75 text-cyan-300 backdrop-blur-md transition active:scale-95"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          )}
        </div>
      </main>
    );
  }

  return (
    <main className="relative flex h-full w-full flex-col gap-2 overflow-hidden bg-black px-3 pb-1.5 pt-2">
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 transition-opacity duration-500 ${
          status.isLocked ? 'opacity-100' : 'opacity-65'
        }`}
        style={{
          background: status.isLocked
            ? 'radial-gradient(60% 45% at 50% 45%, rgba(245, 158, 11, 0.08) 0%, rgba(0, 0, 0, 0) 70%)'
            : 'radial-gradient(55% 40% at 50% 45%, rgba(34, 211, 238, 0.05) 0%, rgba(0, 0, 0, 0) 72%)',
        }}
      />
      <div className="relative z-10 flex h-full min-h-0 flex-col gap-2">
        <TopStatusBar
          status={status}
          activeFingers={activeFingers}
          isHosted={isHosted}
          surfaceMode={surfaceMode}
          sensitivity={sensitivity}
          presets={presets}
          activePresetId={activePresetId}
          onSelectPreset={handleSelectPreset}
          onSavePreset={handleSavePreset}
          onDeletePreset={handleDeletePreset}
          onChangeSensitivity={handleChangeSensitivity}
          onToggleFreeSpin={handleToggleFreeSpin}
          onChangeSurfaceMode={setSurfaceMode}
          onToggleLock={toggleLock}
          onToggleDoubleClickLock={() => setDoubleClickToggle(!status.doubleClickToggle)}
          onToggleHudOverlay={() => setHudOverlay(!status.hudOverlay)}
          onOpenPhoneModal={() => setPhoneModalOpen(true)}
          onOpenGuide={() => setGuideOpen(true)}
          onToggleTopmost={() => setTopmost(!status.isTopmost)}
          onChangeOpacity={setOpacity}
          onChangeHudOpacity={setHudOpacity}
          onRescanMidi={rescanMidi}
          onInstallVdjMapping={installVdjMapping}
          onCheckForUpdates={checkForUpdates}
          onShowUpdate={() => setUpdateBannerDismissed(false)}
          updateAvailableVersion={
            updateStatus?.state === 'available' ? updateStatus.latestVersion : undefined
          }
          onSendTestMidi={sendTestMidi}
        />

        {surfaceMode === 'deck' ? (
          <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
            <div
              className="flex h-full w-[200%] transition-transform duration-300 ease-out"
              style={{ transform: activePage === 0 ? 'translateX(0%)' : 'translateX(-50%)' }}
            >
              <div className="flex h-full min-h-0 w-1/2 shrink-0 flex-col">
                <GlassdeckController
                  contactsRef={contactsRef}
                  isLockedRef={isLockedRef}
                  feedbackRef={feedbackRef}
                  subscribeTouch={subscribeTouch}
                  sensitivityRef={sensitivityRef}
                  isLocked={status.isLocked}
                  isHosted={isHosted}
                  isHidden={activePage !== 0}
                  sendNoteOn={sendNoteOn}
                  sendNoteOff={sendNoteOff}
                  sendCC={sendCC}
                />
              </div>
              <div className="flex h-full min-h-0 w-1/2 shrink-0 flex-col">
                <WaveformView
                  feedbackRef={feedbackRef}
                  sensitivityRef={sensitivityRef}
                  contactsRef={contactsRef}
                  isLockedRef={isLockedRef}
                  subscribeTouch={subscribeTouch}
                  isActive={activePage === 1}
                  sendNoteOn={sendNoteOn}
                  sendNoteOff={sendNoteOff}
                  sendCC={sendCC}
                />
              </div>
            </div>

            {/* Right-edge Next (Waveforms) / Left-edge Prev (Controller) buttons */}
            {activePage === 0 ? (
              <button
                type="button"
                onClick={() => setActivePage(1)}
                aria-label="Next: Deck Waveforms"
                title="Waveforms (Right Arrow)"
                className="absolute right-0.5 top-1/2 z-30 flex h-16 w-7 -translate-y-1/2 items-center justify-center rounded-l-xl border border-r-0 border-white/15 bg-[#0a0b0e]/90 text-zinc-400 shadow-lg transition hover:w-8 hover:border-cyan-400/45 hover:bg-cyan-500/15 hover:text-cyan-200"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActivePage(0)}
                aria-label="Previous: Controller"
                title="Controller (Left Arrow)"
                className="absolute left-0.5 top-1/2 z-30 flex h-16 w-7 -translate-y-1/2 items-center justify-center rounded-r-xl border border-l-0 border-white/15 bg-[#0a0b0e]/90 text-zinc-400 shadow-lg transition hover:w-8 hover:border-cyan-400/45 hover:bg-cyan-500/15 hover:text-cyan-200"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            )}

            {/* Subtle 2-dot page indicator */}
            <div className="pointer-events-auto absolute bottom-1 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5">
              <button
                type="button"
                onClick={() => setActivePage(0)}
                aria-label="Controller page"
                className={`h-1.5 rounded-full transition-all ${
                  activePage === 0 ? 'w-4 bg-cyan-400' : 'w-1.5 bg-white/25 hover:bg-white/50'
                }`}
              />
              <button
                type="button"
                onClick={() => setActivePage(1)}
                aria-label="Waveforms page"
                className={`h-1.5 rounded-full transition-all ${
                  activePage === 1 ? 'w-4 bg-cyan-400' : 'w-1.5 bg-white/25 hover:bg-white/50'
                }`}
              />
            </div>
          </div>
        ) : (
          <TouchpadVisualizer
            contactsRef={contactsRef}
            subscribeTouch={subscribeTouch}
            isLocked={status.isLocked}
            isHosted={isHosted}
            touchpadName={status.touchpadName}
          />
        )}

        <MidiDock
          status={status}
          lastMidi={lastMidi}
          lastMidiIn={lastMidiIn}
          lastLog={lastLog}
          onSendTestMidi={sendTestMidi}
        />
      </div>

      {phoneModalOpen && (
        <PhoneConnectModal
          urls={status.phoneUrls}
          connectedCount={status.phoneConnectedCount}
          serverRunning={status.phoneServerRunning}
          onClose={() => setPhoneModalOpen(false)}
        />
      )}

      <WelcomeGuideModal
        isOpen={guideOpen}
        onClose={handleCloseGuide}
        onInstallVdjMapping={installVdjMapping}
        onToggleHudOverlay={() => setHudOverlay(!status.hudOverlay)}
        hudOverlay={status.hudOverlay}
        midiConnected={status.midiConnected}
      />

      <UpdateBanner
        update={updateBannerDismissed ? null : updateStatus}
        onDownloadAndInstall={downloadAndInstallUpdate}
        onDismiss={() => {
          if (updateStatus?.state === 'available') {
            setUpdateBannerDismissed(true);
          } else {
            dismissUpdate();
          }
        }}
      />

      {toast && (
        <div
          key={toast.id}
          role="status"
          className={`fixed bottom-20 right-6 z-50 flex max-w-md items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs shadow-2xl backdrop-blur-xl ${
            toast.ok
              ? 'border-emerald-400/35 bg-emerald-950/80 text-emerald-100'
              : 'border-rose-400/35 bg-rose-950/80 text-rose-100'
          }`}
        >
          {toast.ok ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          )}
          <span className="leading-snug">{toast.message}</span>
          <button
            type="button"
            onClick={dismissToast}
            className="ml-1 rounded p-0.5 text-white/60 transition hover:bg-white/10 hover:text-white"
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </main>
  );
}

export default App;
