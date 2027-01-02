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
- **Instant VirtualDJ Close Detection & Smooth Sync** — Clears Deck 1/2 info, BPM, waveforms, and LEDs within `300ms` when VirtualDJ closes, removes coarse-step backwards jitter, and corrects the `CC 118/119` half-step rounding offset.
- **Waveform-Driven Jog Wheel Glow** — Concentric platter glow rings now read directly from the `10,000`-bucket real 3-band waveform (`low` → crisp white Kick ring, `high` → inner Hi-Hat/transient ring, `mid` → outer Cyan/Violet bezel) for zero MIDI lag and exact beat precision, automatically falling back to MIDI stem meters on streaming tracks.
- **Updated Quick Start Guide** — Added **Section 5: Live 3-Band HD Waveforms & Gestures** plus **`HUD Opacity`** and **`Ctrl+Shift+H`** instructions inside the built-in `?` guide.

## Install & Run
1. Already running **TrackDeck v1.0.2**? Watch for the glowing cyan dot on **Settings** and click **Update & Relaunch** directly inside the app!
2. Fresh install: download `TrackDeck-Setup.exe` below and run it (automatically bundles VirtualDJ mappings, loopMIDI, and WebView2).
3. Press **`Ctrl+Shift+L`** to lock the trackpad, **`2-finger swipe left`** for **Waveforms**, **`Ctrl+Shift+H`** to toggle the **HUD**, and **`Esc`** anytime to unlock.

> **Windows SmartScreen Note:** Because `TrackDeck-Setup.exe` is an indie unsigned installer, Windows may show **"Windows protected your PC / Unknown publisher"**. Click **More info → Run anyway**.  
> **SHA-256 (`TrackDeck-Setup.exe`):** `0958758639ECA9410C7721714B518F482416782E5A67CA3BAB03CF36D75AF1A1`

---

**Developed by Saril Chauhan** • All Rights Reserved
