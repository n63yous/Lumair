; LUMAIR Control Center: single-file installer (Inno Setup 6.7+).
;
; One LUMAIR-Setup-x.y.z.exe installs, updates, repairs and uninstalls:
; - run it on a PC without LUMAIR to install
; - run it again to update/repair, or to uninstall (it asks)
; - Settings > Apps > LUMAIR Control Center > Uninstall works too
;
; Nothing is downloaded and no driver is installed. Build it with build.ps1, or:
;   ISCC.exe /DDist=<folder with Lumair.Engine.exe + LUMAIR.exe> /DOutDir=<output> /DAppVersion=1.1.2 LUMAIR.iss

#ifndef AppVersion
  #define AppVersion "1.1.2"
#endif
#ifndef Dist
  #define Dist "..\dist"
#endif
#ifndef OutDir
  #define OutDir "..\dist"
#endif
#define AppGuid "B34C6523-2D8C-41D7-8EEF-78BB0B78DC60"
#define AppName "LUMAIR Control Center"
#define TaskName "LUMAIR"

[Setup]
AppId={{{#AppGuid}}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher=n63yous
AppPublisherURL=https://github.com/n63yous/Lumair
AppSupportURL=https://github.com/n63yous/Lumair/issues
AppUpdatesURL=https://github.com/n63yous/Lumair/releases
AppCopyright=Copyright (c) 2026 n63yous
DefaultDirName={autopf}\LUMAIR
; Always Program Files: the engine's sign-in task runs with admin rights, so its folder must be writable by admins only.
UsePreviousAppDir=no
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableWelcomePage=no
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
OutputDir={#OutDir}
OutputBaseFilename=LUMAIR-Setup-{#AppVersion}
SetupIconFile=..\assets\icon.ico
UninstallDisplayIcon={app}\LUMAIR.exe
UninstallDisplayName={#AppName}
WizardStyle=modern dark hidebevels
WizardBackColor=#10141D
WizardImageFile=images\wizard-100.png,images\wizard-150.png,images\wizard-200.png
WizardSmallImageFile=images\wizard-small-100.png,images\wizard-small-150.png,images\wizard-small-200.png
WizardImageStretch=no
Compression=lzma2/ultra64
SolidCompression=yes
; LUMAIR is stopped by this script (gently, so fans go back to BIOS control first), not by the Restart Manager.
CloseApplications=no
RestartApplications=no
VersionInfoVersion={#AppVersion}
VersionInfoProductName={#AppName}
VersionInfoDescription={#AppName} Setup
VersionInfoCompany=n63yous
VersionInfoCopyright=Copyright (c) 2026 n63yous

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Messages]
WelcomeLabel2=This installs [name/ver] on your PC.%n%nOne app for your fans, AIO pump and RGB lighting. It runs quietly in the tray and uses very little memory and CPU.%n%nNothing is downloaded, and no driver is installed.
FinishedHeadingLabel=LUMAIR is ready
FinishedLabelNoIcons=LUMAIR is installed and running in the tray, next to the clock.
FinishedLabel=LUMAIR is installed and running in the tray, next to the clock. Open it any time from the desktop or Start menu shortcut.

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Shortcuts:"

[Files]
Source: "{#Dist}\Lumair.Engine.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Dist}\LUMAIR.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\LICENSE"; DestDir: "{app}"; DestName: "LICENSE.txt"; Flags: ignoreversion

[InstallDelete]
; Left over from the old script installer (1.0.0).
Type: files; Name: "{app}\Uninstall.ps1"
Type: files; Name: "{app}\Uninstall.cmd"
Type: files; Name: "{app}\Install.ps1"
Type: files; Name: "{app}\Install.cmd"

[UninstallDelete]
; Setup only removes folders it created. After an upgrade from the 1.0.0 scripts the folder already existed, so
; remove it here too: only when it is empty, never anything else in it.
Type: dirifempty; Name: "{app}"

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\LUMAIR.exe"; WorkingDir: "{app}"; Comment: "Fans, pump and RGB lighting"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\LUMAIR.exe"; WorkingDir: "{app}"; Comment: "Fans, pump and RGB lighting"; Tasks: desktopicon

[Run]
; In-app update (LUMAIR started this setup with /UPDATE): reopen the window when done, no questions.
Filename: "{app}\LUMAIR.exe"; Flags: nowait runasoriginaluser; Check: IsUpdate
Filename: "{app}\LUMAIR.exe"; Description: "Open LUMAIR Control Center"; Flags: nowait postinstall runasoriginaluser skipifsilent
Filename: "https://pawnio.eu/"; Description: "Get PawnIO (needed to control motherboard fan headers)"; Flags: shellexec postinstall runasoriginaluser skipifsilent nowait; Check: NeedsPawnIO
Filename: "https://developer.microsoft.com/microsoft-edge/webview2/"; Description: "Get the Microsoft WebView2 Runtime (needed for the LUMAIR window)"; Flags: shellexec postinstall runasoriginaluser skipifsilent nowait; Check: NeedsWebView2

[Code]
const
  UninstKey = 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{{#AppGuid}}_is1';
  OldUninstKey = 'Software\Microsoft\Windows\CurrentVersion\Uninstall\LUMAIR';
  WebView2Key = 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';

var
  KeepSettings: Boolean;

function HasParam(const Name: String): Boolean;
var
  I: Integer;
begin
  Result := False;
  for I := 1 to ParamCount do
    if CompareText(ParamStr(I), Name) = 0 then begin Result := True; Exit; end;
end;

function IsUpdate: Boolean;
begin
  Result := HasParam('/UPDATE');
end;

function NeedsPawnIO: Boolean;
begin
  Result := not RegKeyExists(HKLM64, 'SYSTEM\CurrentControlSet\Services\PawnIO');
end;

function NeedsWebView2: Boolean;
var
  V: String;
begin
  Result := not ((RegQueryStringValue(HKLM32, WebView2Key, 'pv', V) and (V <> '') and (V <> '0.0.0.0')) or
                 (RegQueryStringValue(HKCU, WebView2Key, 'pv', V) and (V <> '') and (V <> '0.0.0.0')));
end;

function Run(const Exe, Params: String): Integer;
begin
  if not Exec(Exe, Params, '', SW_HIDE, ewWaitUntilTerminated, Result) then Result := -1;
end;

{ Closes LUMAIR. The engine gets a normal close request first, so it hands every fan back to the BIOS before it exits. }
procedure StopLumair;
var
  I: Integer;
  TaskKill: String;
begin
  TaskKill := ExpandConstant('{sys}\taskkill.exe');
  { taskkill exits with 128 when no such process is running. }
  if Run(TaskKill, '/IM Lumair.Engine.exe') <> 128 then
  begin
    for I := 1 to 24 do
    begin
      Sleep(250);
      if Run(TaskKill, '/IM Lumair.Engine.exe') = 128 then Break;
    end;
    Run(TaskKill, '/F /IM Lumair.Engine.exe');
  end;
  Run(TaskKill, '/F /IM LUMAIR.exe');
  Sleep(300);
end;

function XmlEscape(S: String): String;
begin
  StringChangeEx(S, '&', '&amp;', True);
  StringChangeEx(S, '<', '&lt;', True);
  StringChangeEx(S, '>', '&gt;', True);
  Result := S;
end;

{ DOMAIN\user of the person signed in at the PC (correct even when another admin approved the UAC prompt). }
function InteractiveUser: String;
var
  Locator, Service, Items: Variant;
begin
  Result := '';
  try
    Locator := CreateOleObject('WbemScripting.SWbemLocator');
    Service := Locator.ConnectServer('.', 'root\cimv2');
    Items := Service.ExecQuery('SELECT UserName FROM Win32_ComputerSystem');
    if Items.Count > 0 then Result := Items.ItemIndex(0).UserName;
  except
    Result := '';
  end;
  if Result = '' then Result := GetEnv('USERDOMAIN') + '\' + GetUserNameString;
end;

{ Starts the engine at sign-in, with admin rights (fan headers need them) and without the default 72-hour time limit. }
function RegisterEngineTask: Boolean;
var
  User, Exe, Xml: String;
  Service, Folder: Variant;
begin
  Result := False;
  User := XmlEscape(InteractiveUser);
  Exe := XmlEscape(ExpandConstant('{app}\Lumair.Engine.exe'));
  Xml :=
    '<?xml version="1.0" encoding="UTF-16"?>' +
    '<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">' +
    '<RegistrationInfo><Description>LUMAIR Control Center engine: fan curves and lighting.</Description></RegistrationInfo>' +
    '<Triggers><LogonTrigger><Enabled>true</Enabled><UserId>' + User + '</UserId></LogonTrigger></Triggers>' +
    '<Principals><Principal id="Author"><UserId>' + User + '</UserId><LogonType>InteractiveToken</LogonType>' +
    '<RunLevel>HighestAvailable</RunLevel></Principal></Principals>' +
    '<Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>' +
    '<DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>' +
    '<StartWhenAvailable>true</StartWhenAvailable><AllowStartOnDemand>true</AllowStartOnDemand>' +
    '<IdleSettings><StopOnIdleEnd>false</StopOnIdleEnd><RestartOnIdle>false</RestartOnIdle></IdleSettings>' +
    '<ExecutionTimeLimit>PT0S</ExecutionTimeLimit><Priority>5</Priority></Settings>' +
    '<Actions Context="Author"><Exec><Command>"' + Exe + '"</Command>' +
    '<WorkingDirectory>' + XmlEscape(ExpandConstant('{app}')) + '</WorkingDirectory></Exec></Actions>' +
    '</Task>';
  try
    Service := CreateOleObject('Schedule.Service');
    Service.Connect();
    Folder := Service.GetFolder('\');
    { 6 = create or update, 3 = interactive token. The empty arguments must be Unassigned: the Task Scheduler
      rejects Null here. }
    Folder.RegisterTask('{#TaskName}', Xml, 6, Unassigned, Unassigned, 3, Unassigned);
    Result := True;
  except
    Log('Registering the engine task failed: ' + GetExceptionMessage);
  end;
end;

procedure DeleteEngineTask;
var
  Service, Folder: Variant;
begin
  try
    Service := CreateOleObject('Schedule.Service');
    Service.Connect();
    Folder := Service.GetFolder('\');
    Folder.DeleteTask('{#TaskName}', 0);
  except
    { not registered }
  end;
end;

{ ---------------------------------------------------------------- setup: install, update, or uninstall }

function InitializeSetup: Boolean;
var
  Ver, UninstallExe: String;
  OldScript: Boolean;
  Code: Integer;
begin
  Result := True;
  OldScript := RegKeyExists(HKLM64, OldUninstKey);
  if not (RegKeyExists(HKLM64, UninstKey) or OldScript) then Exit;
  if WizardSilent or IsUpdate then Exit;   { silent runs and in-app updates always install/update }

  if not RegQueryStringValue(HKLM64, UninstKey, 'DisplayVersion', Ver) then
    RegQueryStringValue(HKLM64, OldUninstKey, 'DisplayVersion', Ver);
  case TaskDialogMsgBox('LUMAIR Control Center is already installed',
      'Version ' + Ver + ' is on this PC. This setup is version {#AppVersion}.',
      mbConfirmation, MB_YESNOCANCEL, ['&Update or repair'#13#10'Install version {#AppVersion}. Your profiles, curves and lighting stay as they are.',
       'U&ninstall'#13#10'Remove LUMAIR from this PC. Fans go back to BIOS control.'], 0) of
    IDYES:
      Result := True;
    IDNO:
      begin
        Result := False;
        if RegQueryStringValue(HKLM64, UninstKey, 'UninstallString', UninstallExe) then
          Exec(RemoveQuotes(UninstallExe), '', '', SW_SHOW, ewNoWait, Code)
        else if OldScript then
          { 1.0.0 was installed by script: run its own uninstaller. }
          Exec(ExpandConstant('{sys}\cmd.exe'), '/c ""' + ExpandConstant('{commonpf64}') + '\LUMAIR\Uninstall.cmd""', '', SW_SHOW, ewNoWait, Code);
      end;
  else
    Result := False;
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  StopLumair;
  Result := '';
end;

{ Without PawnIO the engine can't reach the motherboard fan chip or read CPU temperatures. Say so where it's seen. }
procedure CurPageChanged(CurPageID: Integer);
begin
  if (CurPageID = wpFinished) and NeedsPawnIO then
    WizardForm.FinishedLabel.Caption := WizardForm.FinishedLabel.Caption + #13#10#13#10 +
      'One more step for motherboard fans and CPU temperatures: install the free PawnIO driver (tick the box below to open its site). ' +
      'Afterwards, click "Restart engine" on LUMAIR''s Hardware page, or restart the PC.';
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Code: Integer;
begin
  if CurStep <> ssPostInstall then Exit;
  RegDeleteKeyIncludingSubkeys(HKLM64, OldUninstKey);   { replaced by this installer's own entry }
  if RegisterEngineTask then
    Exec(ExpandConstant('{sys}\schtasks.exe'), '/Run /TN "{#TaskName}"', '', SW_HIDE, ewWaitUntilTerminated, Code)
  else if not WizardSilent then
    MsgBox('LUMAIR could not register its start-at-sign-in task, so the engine will not start by itself. ' +
           'Run this setup again, or start LUMAIR from the Start menu.', mbError, MB_OK);
end;

{ ---------------------------------------------------------------- uninstall }

function InitializeUninstall: Boolean;
begin
  Result := True;
  if UninstallSilent then
    KeepSettings := HasParam('/KEEPSETTINGS')
  else
    KeepSettings := TaskDialogMsgBox('Keep your LUMAIR settings?',
      'Your profiles, fan curves, calibration and lighting can stay on this PC, ready for a reinstall.',
      mbConfirmation, MB_YESNO, ['&Keep my settings'#13#10'Recommended if you plan to reinstall.',
       '&Remove everything'#13#10'Delete all LUMAIR settings and logs too.'], 0) = IDYES;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  case CurUninstallStep of
    usUninstall:
      begin
        StopLumair;
        DeleteEngineTask;
        RegDeleteKeyIncludingSubkeys(HKLM64, OldUninstKey);
      end;
    usPostUninstall:
      begin
        { The window's browser cache is always removed; settings only when asked. }
        DelTree(ExpandConstant('{localappdata}\com.lumair.controlcenter'), True, True, True);
        if not KeepSettings then DelTree(ExpandConstant('{commonappdata}\LUMAIR'), True, True, True);
      end;
  end;
end;
