; TrackDeck All-in-One Inno Setup Installer Script
; Bundles:
;   - Self-contained TrackDeck.Engine (.NET 8 runtime included, no separate install)
;   - TrackDeck React UI + Phone PWA + Logo icon
;   - VirtualDJ 8+ Device & Mapper XMLs + automatic Instant takeover mode config
;   - loopMIDI installer (only runs if not already installed) + pre-created "TrackDeck" port
;   - Microsoft WebView2 Evergreen Bootstrapper (only runs if missing)
;
; Compile with: .\build.ps1   (or ISCC.exe Installer\TrackDeck.iss)

#define MyAppName "TrackDeck"
#define MyAppVersion "1.0.2"
#define MyAppPublisher "TrackDeck"
#define MyAppExeName "TrackDeck.Engine.exe"

[Setup]
AppId={{8F54A3E1-9C2D-4B7A-8E11-7D6C4A2F0190}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={localappdata}\Programs\{#MyAppName}
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=Output
OutputBaseFilename=TrackDeck-Setup
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
; Keep lowest so {userdocs} and HKCU always target the real user profile (VirtualDJ + loopMIDI port list).
; loopMIDISetup.exe prompts for UAC elevation itself only if loopMIDI isn't installed yet.
PrivilegesRequired=lowest
SetupIconFile=..\TrackDeck.Engine\Assets\trackdeck.ico
UninstallDisplayIcon={app}\{#MyAppExeName}

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a &Desktop shortcut"; GroupDescription: "Shortcuts:"
Name: "vdjmapping"; Description: "Install VirtualDJ mapping & set Takeover Mode to Instant"; GroupDescription: "VirtualDJ Integration:"
Name: "installloopmidi"; Description: "Install loopMIDI & auto-create virtual port ""TrackDeck"" (if missing)"; GroupDescription: "Virtual MIDI Driver:"

[Registry]
; Pre-create the "TrackDeck" virtual MIDI port in loopMIDI so users never have to type it manually
Root: HKCU; Subkey: "Software\Tobias Erichsen\loopMIDI\Ports"; ValueType: dword; ValueName: "TrackDeck"; ValueData: 1; Tasks: installloopmidi

[Files]
; Self-contained Release build (includes .NET 8 runtime, wwwroot/, icons, and bundled VirtualDJ/ XMLs)
Source: "..\Release\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

; VirtualDJ 8+ Device & Mapper XMLs
Source: "..\VirtualDJ\TrackDeck_Device.xml"; DestDir: "{userdocs}\VirtualDJ\Devices"; Flags: ignoreversion; Tasks: vdjmapping
Source: "..\VirtualDJ\TrackDeck_Mapper.xml"; DestDir: "{userdocs}\VirtualDJ\Mappers"; Flags: ignoreversion; Tasks: vdjmapping

; Bundled prerequisites (extracted to temp and deleted automatically after install)
Source: "Prereqs\MicrosoftEdgeWebView2Setup.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall skipifsourcedoesntexist; Check: NeedsWebView2
Source: "Prereqs\loopMIDISetup.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall skipifsourcedoesntexist; Tasks: installloopmidi; Check: NeedsLoopMidi

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{group}\Uninstall {#MyAppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
; 1. Install WebView2 Runtime silently only if missing
Filename: "{tmp}\MicrosoftEdgeWebView2Setup.exe"; Parameters: "/silent /install"; StatusMsg: "Installing Microsoft WebView2 Runtime..."; Flags: waituntilterminated shellexec; Check: NeedsWebView2 and FileExists(ExpandConstant('{tmp}\MicrosoftEdgeWebView2Setup.exe'))

; 2. Install loopMIDI only if missing (uses shell exec so it triggers its own UAC prompt cleanly)
Filename: "{tmp}\loopMIDISetup.exe"; Parameters: "/passive"; StatusMsg: "Installing loopMIDI virtual MIDI driver (approve UAC if prompted)..."; Flags: waituntilterminated shellexec; Tasks: installloopmidi; Check: NeedsLoopMidi and FileExists(ExpandConstant('{tmp}\loopMIDISetup.exe'))

; 3. Auto-set VirtualDJ Controller Takeover Mode = Instant (if settings.xml exists & VirtualDJ is closed)
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -Command ""if (-not (Get-Process virtualdj -ErrorAction SilentlyContinue)) {{ $p = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'VirtualDJ\settings.xml'; if (Test-Path $p) {{ [xml]$x = Get-Content $p; foreach ($t in 'controllerTakeoverMode','controllerTakeoverModePitch') {{ $n = $x.SelectSingleNode('//' + $t); if ($n) {{ $n.InnerText = 'Instant' }} else {{ $e = $x.CreateElement($t); $e.InnerText = 'Instant'; $x.DocumentElement.AppendChild($e) | Out-Null }} }}; $x.Save($p) }} }}"""; StatusMsg: "Configuring VirtualDJ Takeover Mode to Instant..."; Flags: runhidden waituntilterminated; Tasks: vdjmapping

; 4. Start loopMIDI automatically in tray so the "TrackDeck" port is immediately active
Filename: "{pf32}\Tobias Erichsen\loopMIDI\loopMIDI.exe"; Flags: nowait runminimized skipifdoesntexist; Tasks: installloopmidi; Description: "Start loopMIDI (""TrackDeck"" port)"

; 5. Launch TrackDeck after interactive setup AND auto-relaunch after silent auto-update
Filename: "{app}\{#MyAppExeName}"; Description: "Launch {#MyAppName}"; Flags: nowait postinstall skipifsilent
Filename: "{app}\{#MyAppExeName}"; Flags: nowait runasoriginaluser skipifnotsilent

[Code]
function NeedsWebView2(): Boolean;
var
  Ver: string;
begin
  Result := True;
  if RegQueryStringValue(HKLM, 'SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Ver) and (Ver <> '') and (Ver <> '0.0.0.0') then
    Result := False
  else if RegQueryStringValue(HKLM, 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Ver) and (Ver <> '') and (Ver <> '0.0.0.0') then
    Result := False
  else if RegQueryStringValue(HKCU, 'Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Ver) and (Ver <> '') and (Ver <> '0.0.0.0') then
    Result := False;
end;

function NeedsLoopMidi(): Boolean;
begin
  Result := not (FileExists(ExpandConstant('{pf32}\Tobias Erichsen\loopMIDI\loopMIDI.exe')) or
                 FileExists(ExpandConstant('{pf}\Tobias Erichsen\loopMIDI\loopMIDI.exe')));
end;
