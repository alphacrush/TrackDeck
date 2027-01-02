<div align="center">

<img src="docs/images/hero-banner.png" alt="TrackDeck Hero Showcase" width="100%" />

# TrackDeck

*Turn your Windows Precision Touchpad — and your phone — into a 2-way multi-touch MIDI DJ controller for VirtualDJ.*

[![Windows 10/11](https://img.shields.io/badge/Windows-10%20%7C%2011-0078D6?style=for-the-badge&logo=windows&logoColor=white)](https://www.microsoft.com/windows)
[![.NET 8](https://img.shields.io/badge/.NET-8.0-512BD4?style=for-the-badge&logo=dotnet&logoColor=white)](https://dotnet.microsoft.com/)
[![React + Tailwind](https://img.shields.io/badge/React%20%2B%20Tailwind-Vite-22D3EE?style=for-the-badge&logo=react&logoColor=black)](https://react.dev/)
[![2-Way MIDI](https://img.shields.io/badge/MIDI-2--Way%20Sync-A78BFA?style=for-the-badge&logo=midi&logoColor=white)](#midi-map-reference)
[![All Rights Reserved](https://img.shields.io/badge/License-All%20Rights%20Reserved-F43F5E?style=for-the-badge)](LICENSE)
[![Latest Release](https://img.shields.io/github/v/release/alphacrush/TrackDeck?style=for-the-badge&label=Latest%20Release)](https://github.com/alphacrush/TrackDeck/releases/latest)

</div>

---

## Live 3-Band HD Waveforms & Mirrored Sync

<img src="docs/images/waveforms-showcase.png" alt="TrackDeck Live 3-Band HD Waveforms on Laptop and Phone" width="100%" />

- **Real NAudio 3-Band Extraction (`10,000` buckets):** Extracts **Low**, **Mid**, and gated crisp **High** transient bursts from local audio files in the background — mirrored face-to-face (**Deck 1 Cyan** above **Deck 2 Violet**) on both Laptop and Phone.
- **Flicker-Free Zoom (`1.5s ↔ FULL`):** Power-of-2 bucket-locked rendering with max-peak pooling, bottom `- / slider / + / Full` bar, mouse-wheel zoom, and **2-finger pinch-to-zoom** (with WebView2 browser zoom locked out).
- **Direct Scrub, Free Spin & Overview Seek:** Drag either zoomed waveform (or **1 finger top/bottom half** on locked touchpad) to scratch with **Free Spin** inertia, or click/drag the full-track **overview bar** (`SEEK_1/2` on `CC 1/2`) to jump instantly in sync with VirtualDJ.
- **Touchpad 2-Finger Page Swipe & Auto-Switching HUD:** **2-finger swipe Left/Right** switches between **Controller** and **Waveforms**, and the floating click-through HUD switches automatically with **`HUD Opacity (0%–100%)`** in Settings.

---

## Interface & Control Breakdown

<img src="docs/images/interface-breakdown.png" alt="TrackDeck Interface and Control Breakdown" width="100%" />

---

## Architecture & Core Features

<img src="docs/images/architecture-features.png" alt="TrackDeck Architecture and Core Features" width="100%" />

- **5-Finger Raw HID Engine:** Reads Windows Precision Touchpad contacts directly via `WM_INPUT` + `hid.dll` for ultra-low-latency multi-touch finger-to-control locking.
- **2-Way VirtualDJ MIDI Sync:** Dedicated echo-free `<bar>` feedback syncs platter rotation, live BPM, track titles, transport LEDs, faders, knobs, and isolated **Kick / HiHat / Instru / Bass** stem meters right back to TrackDeck and connected phones.
- **Dynamic EQ & 5-Stem Mixer:** Instant bidirectional toggle between **EQ** (`Gain`, `High`, `Mid`, `Low`, `Filter`) and **Stems** (`Instru`, `HiHat`, `Vocal`, `Kick`, `Bass`) synced with VirtualDJ.
- **Performance Pads (Cues, Loops, Stems):** 4-pad banks per deck for Hot Cues (`1–4`, hold or Shift+tap to clear), Auto-Loops (`1/2`, `1`, `4`, `8`), and Stem Mutes (`Vocal`, `Drums`, `Inst`, `Bass`) with distinct LED states.
- **Wireless Phone Remote via QR LAN:** Pair any Android phone or tablet over local Wi-Fi in seconds—no app store install required, with full-screen landscape layout and peer mirroring.
- **Club Mix & Scratch Presets:** Built-in and custom `localStorage`-persisted sensitivity profiles with adjustable Jog Speed, Knob Sensitivity, and Linear vs. Sharp Cut crossfader curves.
- **Safe Touch (2× Tap):** Optional double-tap protection on the laptop trackpad prevents accidental bumps on knobs, faders, and buttons (kept **Direct** on phones by default).
- **Free Spin Jog Inertia:** Separate status-bar toggle for weighted, slipmat-style platter backspins/free-spins synced at `128` ticks/rev with smooth playback handoff.
- **Always-on-Top & Opacity:** Pin TrackDeck above VirtualDJ with adjustable transparency (`40%–100%`) and a floating glowing touch-dot HUD overlay while locked.

---

## Quick Start (PC Setup)

1. Download the latest release (`TrackDeck-Setup.exe` or `TrackDeck.exe`) from the **[Releases](https://github.com/alphacrush/TrackDeck/releases/latest)** tab.
2. Install and open **[loopMIDI](https://www.tobias-erichsen.de/software/loopmidi.html)** and create a virtual MIDI port named **`TrackDeck`** *(Note: the all-in-one installer handles this automatically).*
3. Run `TrackDeck.exe` (or `TrackDeck.Engine.exe`) and click **Settings → Install VDJ** to copy `TrackDeck_Device.xml` and `TrackDeck_Mapper.xml` into `Documents\VirtualDJ\`.
4. Open **VirtualDJ** and verify **`TRACKDECK`** appears under **Settings → Controllers**.
5. Press **`Ctrl+Shift+L`** (or **Double Right-Click**) to lock the trackpad and start DJing. Press **`Ctrl+Shift+H`** anytime to toggle the floating **HUD** overlay, and press **`Esc`** to immediately release the cursor lock.

> **Windows SmartScreen Note:** Because TrackDeck is an indie unsigned release, Windows may show **"Windows protected your PC / Unknown publisher"** when running `TrackDeck-Setup.exe`. Click **More info → Run anyway**.  
> **SHA-256 (`TrackDeck-Setup.exe` v1.1.0):** `0958758639ECA9410C7721714B518F482416782E5A67CA3BAB03CF36D75AF1A1`

---

## Wireless Phone Remote Setup

1. Connect your phone and PC to the same **Wi-Fi network**.
2. Click **Phone** in TrackDeck's top bar and scan the QR code with your phone camera.
3. Rotate your phone to **landscape** and tap **Add to Home Screen** in your browser for a full-screen, distraction-free controller.

> **Firewall Note:** If the page does not load on your phone, allow `TrackDeck.Engine.exe` (TCP port `8765`) through **Windows Defender Firewall** on **Private** networks.

---

## MIDI Map Reference

All inputs operate on **MIDI Channel 1** (`channel="0"` in VirtualDJ XML). Feedback uses separate echo-free `<bar>` CCs so a single `loopMIDI` port runs cleanly with zero LED echo loops.

| Section | Control | Deck 1 | Deck 2 | Type |
| :--- | :--- | :--- | :--- | :--- |
| **Decks** | Jog Touch | `Note 10` | `Note 20` | Button |
| | Jog Wheel (`full="128"`) | `CC 10` | `CC 20` | Relative (`64±`) |
| | Tempo / Pitch Fader | `CC 11` | `CC 21` | Slider (Inverted) |
| | Play / Pause | `Note 11` | `Note 21` | Button |
| | Cue | `Note 12` | `Note 22` | Button |
| | Sync | `Note 13` | `Note 23` | Button |
| **Mixer (EQ Mode)** | Gain / High / Mid / Low / Filter | `CC 35, 30–33` | `CC 45, 40–43` | Knob |
| **Mixer (Stems Mode)** | Instru / HiHat / Vocal / Kick / Bass | `CC 98–102` | `CC 103–107` | Knob |
| **Mixer Mode Switch** | EQ / Stems Toggle | `Note 70` (EQ) | `Note 71` (Stems) | Button |
| **Channel & Master** | Channel Volume Faders | `CC 70` | `CC 71` | Fader |
| | Crossfader | — | `CC 50` (Shared) | Fader |
| | Overview Waveform Seek | `CC 1` | `CC 2` | Slider |
| **Performance Pads** | Hot Cues `1–4` | `Notes 30–33` | `Notes 50–53` | Pad |
| | Auto-Loops `1/2, 1, 4, 8` | `Notes 34–37` | `Notes 54–57` | Pad |
| | Stem Mutes (`Vocal, Drums, Inst, Bass`) | `Notes 38–41` | `Notes 58–61` | Pad |
| **Feedback (`<bar>`)** | Rotation / BPM / Loaded / Position | `CC 60, 62, 93, 118` | `CC 61, 63, 94, 119` | Output |
| | Isolated Stems (`Kick, HiHat, Instru, Bass`) | `CC 39, 37, 49, 44` | `CC 46, 47, 48, 59` | Output |

---

## Build from Source

**Prerequisites:** [.NET 8 SDK](https://dotnet.microsoft.com/download/dotnet/8.0), [Node.js 18+](https://nodejs.org/), and [Inno Setup 6](https://jrsoftware.org/isinfo.php) *(optional, for compiling `TrackDeck-Setup.exe`)*.

```powershell
# Run dev mode (starts Vite + TrackDeck.Engine)
.\dev.ps1

# Build standalone Release bundle (+ TrackDeck-Setup.exe if Inno Setup 6 is installed)
.\build.ps1
```

---

<div align="center">

Developed by **Saril Chauhan** • [All Rights Reserved](LICENSE)

</div>
