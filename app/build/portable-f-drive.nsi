!include "common.nsh"
!include "extractAppPackage.nsh"

CRCCheck off
WindowIcon Off
AutoCloseWindow True
RequestExecutionLevel ${REQUEST_EXECUTION_LEVEL}
!define YUEYU_RUNTIME_DIR "YueYu-Runtime-0.2.0-r24"
!define YUEYU_RUNTIME_READY ".yueyu-runtime-ready"

Function .onInit
  # The launcher stays alive while YueYu runs, so this mutex covers both the
  # extraction phase and the running application. Repeated clicks get an
  # immediate response instead of starting competing extractions.
  System::Call 'kernel32::CreateMutexW(i 0, i 0, w "YueYuPortable-0.2.0-SingleInstance") i .r9 ?e'
  Pop $0
  StrCmp $0 0 launcher_first_instance
    MessageBox MB_OK|MB_ICONINFORMATION "月语正在启动或已经运行。"
    Abort
  launcher_first_instance:

  # Remove only legacy electron-builder folders proven to contain YueYu.
  # Other TEMP folders, including similarly named folders from other apps, are untouched.
  FindFirst $0 $1 "$TEMP\3G*"
  legacy_cache_loop:
    StrCmp $1 "" legacy_cache_done
    IfFileExists "$TEMP\$1\${APP_EXECUTABLE_FILENAME}" 0 legacy_cache_next
    RMDir /r "$TEMP\$1"
  legacy_cache_next:
    FindNext $0 $1
    Goto legacy_cache_loop
  legacy_cache_done:
  FindClose $0

  !ifndef SPLASH_IMAGE
    SetSilent silent
  !endif
  !insertmacro check64BitAndSetRegView
FunctionEnd

Function .onGUIInit
  InitPluginsDir
  !ifdef SPLASH_IMAGE
    File /oname=$PLUGINSDIR\splash.bmp "${SPLASH_IMAGE}"
    BgImage::SetBg $PLUGINSDIR\splash.bmp
    BgImage::Redraw
  !endif
FunctionEnd

Section
  !ifdef SPLASH_IMAGE
    HideWindow
  !endif

  # Keep a versioned, complete runtime beside the portable executable. The
  # ready marker is written only after extraction succeeds, making later
  # launches fast without ever using the C: drive.
  StrCpy $INSTDIR "$EXEDIR\${YUEYU_RUNTIME_DIR}"
  IfFileExists "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0 extract_runtime
  IfFileExists "$INSTDIR\resources\app.asar" 0 extract_runtime
  IfFileExists "$INSTDIR\${YUEYU_RUNTIME_READY}" runtime_ready 0

  extract_runtime:
  RMDir /r $INSTDIR
  SetOutPath $INSTDIR

  !ifdef APP_DIR_64
    !ifdef APP_DIR_ARM64
      !ifdef APP_DIR_32
        ${if} ${IsNativeARM64}
          File /r "${APP_DIR_ARM64}\*.*"
        ${elseif} ${RunningX64}
          File /r "${APP_DIR_64}\*.*"
        ${else}
          File /r "${APP_DIR_32}\*.*"
        ${endIf}
      !else
        ${if} ${IsNativeARM64}
          File /r "${APP_DIR_ARM64}\*.*"
        ${else}
          File /r "${APP_DIR_64}\*.*"
        ${endIf}
      !endif
    !else
      !ifdef APP_DIR_32
        ${if} ${RunningX64}
          File /r "${APP_DIR_64}\*.*"
        ${else}
          File /r "${APP_DIR_32}\*.*"
        ${endIf}
      !else
        File /r "${APP_DIR_64}\*.*"
      !endif
    !endif
  !else
    !ifdef APP_DIR_32
      File /r "${APP_DIR_32}\*.*"
    !else
      !insertmacro extractEmbeddedAppPackage
    !endif
  !endif

  FileOpen $1 "$INSTDIR\${YUEYU_RUNTIME_READY}" w
  FileWrite $1 "ready"
  FileClose $1

  runtime_ready:

  System::Call 'Kernel32::SetEnvironmentVariable(t, t)i ("PORTABLE_EXECUTABLE_DIR", "$EXEDIR").r0'
  System::Call 'Kernel32::SetEnvironmentVariable(t, t)i ("PORTABLE_EXECUTABLE_FILE", "$EXEPATH").r0'
  System::Call 'Kernel32::SetEnvironmentVariable(t, t)i ("PORTABLE_EXECUTABLE_APP_FILENAME", "${APP_FILENAME}").r0'
  ${StdUtils.GetAllParameters} $R0 0

  !ifdef SPLASH_IMAGE
    BgImage::Destroy
  !endif

  ExecWait "$INSTDIR\${APP_EXECUTABLE_FILENAME} $R0" $0
  SetErrorLevel $0
SectionEnd
