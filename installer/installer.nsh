; What Beam Remote's Windows installer does differently from electron-builder's standard one ("nsis" in package.json).
;
; Opened by hand, the installer and the uninstaller show the app's own window (Setup.cs) instead of the standard pages.
; When someone presses Install or Remove there, it starts this same file again with /S, which is also how the app
; updates itself. If the window can't start, the standard pages come after all.

!include "getProcessInfo.nsh"
Var pid
!define BEAM_SETUP "${__FILEDIR__}\beam-setup.exe"

; Shows the window. When that worked, the installer is done. The numbers are "Ended" in Setup.cs.
!macro beamWindow OPTIONS
  InitPluginsDir
  SetOutPath $TEMP ; Windows doesn't remove a folder that a program is in
  File "/oname=$PLUGINSDIR\beam-setup.exe" "${BEAM_SETUP}"
  System::Call 'user32::AllowSetForegroundWindow(i -1)'
  StrCpy $0 ""
  ExecWait '"$PLUGINSDIR\beam-setup.exe" "--name=${PRODUCT_FILENAME}" --key=${APP_GUID} "--exe=$EXEPATH" ${OPTIONS}' $0
  ${If} $0 == 21 ; "Open Beam Remote", as the normal user even if the installer runs as administrator
    SetRegView 64
    ReadRegStr $1 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
    ${If} $1 == ""
      ReadRegStr $1 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
    ${EndIf}
    ${StdUtils.ExecShellAsUser} $2 "$1\${APP_EXECUTABLE_FILENAME}" "open" ""
  ${EndIf}
  ${If} $0 == 20
  ${OrIf} $0 == 21
    !insertmacro quitSuccess
  ${ElseIf} $0 == 22 ; cancelled
    SetErrorLevel 1
    Quit
  ${ElseIf} $0 == 23 ; it didn't work, and the window said so
    SetErrorLevel 2
    Quit
  ${EndIf}
!macroend

!macro preInit
  !ifndef BUILD_UNINSTALLER
    ${IfNot} ${Silent}
    ${AndIfNot} ${UAC_IsInnerInstance}
      !insertmacro beamWindow "--version=${VERSION} --size=${APP_64_UNPACKED_SIZE}"
    ${EndIf}
  !endif
!macroend

!macro customUnInit
  ${IfNot} ${Silent}
    StrCpy $1 "/currentuser"
    ${If} $installMode == "all"
      StrCpy $1 "/allusers"
    ${EndIf}
    !insertmacro beamWindow "--remove --mode=$1 --dir=$INSTDIR"
  ${EndIf}
!macroend

; $R1 = "yes" when a program is running from this file: Windows doesn't let anyone write to it then.
!macro beamInUse FILE
  ${If} ${FileExists} "${FILE}"
    ClearErrors
    FileOpen $R2 "${FILE}" a
    ${If} ${Errors}
      StrCpy $R1 "yes"
    ${Else}
      FileClose $R2
    ${EndIf}
  ${EndIf}
!macroend

; Closes the app before its files are replaced. Mostly it's closed already: it quits by itself for an update, and the
; window closes it too. Only when it's still there after 10 seconds, Setup.cs ends it. The standard way (PowerShell)
; leaves the Cloudflare tunnel running and doesn't find the app in a folder with an apostrophe, like C:\Users\Sam's PC.
!macro customCheckAppRunning
  StrCpy $R0 40
  ${Do}
    StrCpy $R1 ""
    !insertmacro beamInUse "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    !insertmacro beamInUse "$INSTDIR\resources\app.asar.unpacked\assets\beam-audio.exe"
    !insertmacro beamInUse "$INSTDIR\resources\app.asar.unpacked\assets\beam-pad.exe"
    ${If} $R1 == ""
    ${OrIf} $R0 = 0
      ${ExitDo}
    ${EndIf}
    ${IfNot} ${isUpdated}
      ${ExitDo}
    ${EndIf}
    IntOp $R0 $R0 - 1
    Sleep 250
  ${Loop}
  ${If} $R1 != ""
    InitPluginsDir
    File "/oname=$PLUGINSDIR\beam-setup.exe" "${BEAM_SETUP}"
    closeApp:
    StrCpy $0 ""
    ExecWait '"$PLUGINSDIR\beam-setup.exe" --close "--name=${PRODUCT_FILENAME}" --dir=$INSTDIR' $0
    ${If} $0 == 24
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(appCannotBeClosed)" /SD IDCANCEL IDRETRY closeApp
      Quit
    ${ElseIf} $0 != 20
      !insertmacro IS_POWERSHELL_AVAILABLE
      !insertmacro _CHECK_APP_RUNNING
    ${EndIf}
  ${EndIf}
!macroend

; The old version's files couldn't be replaced and are back in place. Without this, an update with nobody at the PC
; would wait behind a message box and leave the app closed.
!macro customUnInstallCheck
  ${IfNot} ${Errors}
  ${AndIf} $R0 != 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(uninstallFailed): $R0" /SD IDOK
    ${If} ${isForceRun}
      ${StdUtils.ExecShellAsUser} $1 "$appExe" "open" "--updated"
    ${EndIf}
    SetErrorLevel 2
    Quit
  ${EndIf}
!macroend
