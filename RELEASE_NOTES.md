![TrackDeck Live 3-Band HD Waveforms](https://raw.githubusercontent.com/alphacrush/TrackDeck/main/docs/images/waveforms-showcase.png)

# TrackDeck v1.1.0

Major update introducing **Live 3-Band HD Waveforms** synced across **Laptop & Phone**, **Windows Precision Touchpad 2-finger gestures**, an **auto-switching Waveforms HUD**, and **`0%–100%` HUD Opacity**.

## What's New in v1.1.0
- **Live 3-Band HD Waveforms (`10,000` buckets)** — Real background NAudio extraction splits tracks into smooth **Low / Mid** bodies and gated crisp **High** transient bursts (no continuous white ribbon, no blocky lines), streamed as compact Base64 `Uint8Array` to both Laptop and Phone.
- **Mirrored Face-to-Face Beatmatch Layout** — **Deck 1 (Cyan):** Info → Overview → Main Wave; **Deck 2 (Violet):** Main Wave → Overview → Info — with beatgrid ticks aligned to the auto-detected first kick onset and the zoom bar at the very bottom.
- **Flicker-Free Zoom (`1.5s ↔ FULL`)** — Power-of-2 bucket-locked rendering with max-peak pooling eliminates strobing at every zoom level. Zoom with **2-finger pinch**, mouse wheel, or the bottom `- / slider / + / Full` bar (WebView2 browser pinch-zoom locked out).
- **Direct Wave Scrub, Free Spin & Overview Seek** — Drag directly on either zoomed wave to scratch with smooth **Free Spin** inertia (paused or playing), or click/drag the full-track **overview bar** (`SEEK_1/2` on `CC 1/2`) to jump instantly in sync with VirtualDJ.
- **Precision Touchpad Gestures** — **2-finger swipe Left/Right** switches between **Controller** and **Waveforms**; **1-finger top/bottom half** scrubs Deck 1 / Deck 2; **2-finger pinch/spread** zooms both waves smoothly (hidden deck pauses input to avoid accidental presses).
- **Auto-Switching Waveforms HUD & `0%–100%` Opacity** — Floating click-through HUD switches automatically between **Controller** and **Waveforms** guides, shows instantly when **HUD** (`Ctrl+Shift+H`) is enabled, and adds a live **`HUD Opacity (0%–100%)`** slider inside Settings.
- **14-Bit Ultra-Smooth Song Position Sync (`16,384` steps)** — Upgraded VirtualDJ position feedback to dual-CC 14-bit (`CC 118/119` coarse + `CC 8/9` fine) with race-free rounding, zero-lag velocity feed-forward, micro-burst smoothing, and clean `0:00` end-of-song reset for rock-solid sync on any track length.
- **Refined White Drum/Hi-Hat Transient Layer (`hd10k-rms-v5`)** — Cascaded 2-pole `3.2 kHz` high-pass filter with local baseline contrast and 98th-percentile scaling captures both soft verse ticks and hard drop hits clearly without losing quiet percussion.
- **Waveform-Synced Audio-Reactive Jog Glow** — Jog-wheel rings pulse directly with the exact 3-band waveform playhead (Middle white = drum/hi-hat layer, Inner = kick/bass beat punch, Outer = mid/low body), while respecting volume, crossfader, stem mutes, and stem EQ knobs.
- **Exact Filename Track Resolution & `.flac`/`.m4a` Support** — Switched VirtualDJ sync to trigger on `get_loaded_song 'filename'` with `database.xml` (`LastPlay` + Artist/Title) fallback and added `MediaFoundationReader` decoding for `.flac`, `.m4a`, `.aac`, and `.wma` files.
- **Updated Quick Start Guide** — Added **Section 5: Live 3-Band HD Waveforms & Gestures** plus **`HUD Opacity`** and **`Ctrl+Shift+H`** instructions inside the built-in `?` guide.

## Install & Run
1. Already running **TrackDeck v1.0.2**? Watch for the glowing cyan dot on **Settings** and click **Update & Relaunch** directly inside the app!
2. Fresh install: download `TrackDeck-Setup.exe` below and run it (automatically bundles VirtualDJ mappings, loopMIDI, and WebView2).
3. Press **`Ctrl+Shift+L`** to lock the trackpad, **`2-finger swipe left`** for **Waveforms**, **`Ctrl+Shift+H`** to toggle the **HUD**, and **`Esc`** anytime to unlock.

> **Windows SmartScreen Note:** Because `TrackDeck-Setup.exe` is an indie unsigned installer, Windows may show **"Windows protected your PC / Unknown publisher"**. Click **More info → Run anyway**.  
> **SHA-256 (`TrackDeck-Setup.exe`):** `02A5027D9FA4078D031DE7311CE8A0A8FC3F43A2A58BC1940B8CDF46398BA9FD`

---

**Developed by Saril Chauhan** • All Rights Reserved
