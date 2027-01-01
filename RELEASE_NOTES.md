![TrackDeck Hero Banner](https://raw.githubusercontent.com/alphacrush/TrackDeck/main/docs/images/hero-banner.png)

# TrackDeck v1.0.0

First public release of **TrackDeck** — turn your Windows Precision Touchpad and phone into a 2-way multi-touch MIDI DJ controller for **VirtualDJ**.

## Highlights
- **5-Finger Raw HID Engine** — Direct Windows Precision Touchpad tracking (`WM_INPUT` + `hid.dll`) with finger-to-control locking, cursor lock (`Ctrl+Shift+L` / Double Right-Click), and instant `Esc` release.
- **2-Way VirtualDJ MIDI Sync** — Echo-free `<bar>` feedback for live platter rotation, BPM, track titles, transport LEDs, mixer/tempo sync, and isolated **Kick / HiHat / Instru / Bass** audio-reactive platter rings.
- **Dynamic EQ & 5-Stem Mixer** — Switch seamlessly between `EQ` (`Gain`, `High`, `Mid`, `Low`, `Filter`) and `Stems` (`Instru`, `HiHat`, `Vocal`, `Kick`, `Bass`) in sync with VirtualDJ.
- **Performance Pads** — Dedicated **Hot Cues**, **Auto-Loops**, and **Stem Mutes** with distinct LED states.
- **Wireless Phone Remote (QR LAN)** — Pair any phone/tablet over Wi-Fi with zero app install, full-screen landscape layout, hideable status bar, and peer mirroring.
- **Pro Controls** — `Club Mix` / `Scratch` presets, **Safe Touch (2× Tap)** mode, **Free Spin** weighted jog inertia (`128` ticks/rev) with status-bar toggle, **Always-on-Top**, and adjustable opacity.

## Prerequisites
- **Windows 10 / 11** (64-bit) with a Windows Precision Touchpad
- **VirtualDJ 8 / 2026**
- **[loopMIDI](https://www.tobias-erichsen.de/software/loopmidi.html)** with a port named `TrackDeck` *(automatically configured by `TrackDeck-Setup.exe`)*
- **WebView2 Runtime** *(preinstalled on most Windows 10/11 PCs; bundled in `TrackDeck-Setup.exe`)*

## Install & Run
1. Download `TrackDeck-Setup.exe` (all-in-one installer) or the standalone `TrackDeck.exe` release below.
2. Launch **TrackDeck**, open **Settings → Install VDJ**, and verify **`TRACKDECK`** appears in **VirtualDJ → Settings → Controllers**.
3. Press **`Ctrl+Shift+L`** (or Double Right-Click) to lock the trackpad and play! Press **`Esc`** anytime to unlock.
4. Click **Phone** in the top bar and scan the QR code to connect your phone over Wi-Fi *(allow `TrackDeck.Engine.exe` through Windows Defender Firewall on Private networks if prompted)*.

> **Windows SmartScreen Note:** Because `TrackDeck-Setup.exe` is an indie unsigned installer, Windows may show **"Windows protected your PC / Unknown publisher"**. Click **More info → Run anyway**.  
> **SHA-256 (`TrackDeck-Setup.exe`):** `C13C50A8E56ABD9B8822CB7EBF075BC3BD69A30B3F2A18D33ADC7E089F710A3C`

---

**Developed by Saril Chauhan** • All Rights Reserved
