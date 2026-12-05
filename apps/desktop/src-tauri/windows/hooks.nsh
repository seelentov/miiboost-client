; The helper service runs as SYSTEM and holds files open: stop it before files are replaced,
; register it after, and remove it (and the tunnel) on uninstall.
!macro NSIS_HOOK_PREINSTALL
  IfFileExists "$INSTDIR\mii-helper.exe" 0 +2
    nsExec::Exec '"$INSTDIR\mii-helper.exe" uninstall'
!macroend

!macro NSIS_HOOK_POSTINSTALL
  nsExec::ExecToLog '"$INSTDIR\mii-helper.exe" install'
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  nsExec::Exec '"$INSTDIR\mii-helper.exe" uninstall'
!macroend
