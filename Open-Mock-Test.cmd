@echo off
setlocal
set "MOCK_TEST_PAGE=%~dp0index.html"
if not exist "%MOCK_TEST_PAGE%" (
    echo Put this launcher in the same folder as index.html.
    pause
    exit /b 1
)
set "MOCK_TEST_EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not exist "%MOCK_TEST_EDGE%" set "MOCK_TEST_EDGE=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
if not exist "%MOCK_TEST_EDGE%" set "MOCK_TEST_EDGE=%LocalAppData%\Microsoft\Edge\Application\msedge.exe"
if not exist "%MOCK_TEST_EDGE%" (
    echo Microsoft Edge was not found. Open index.html and press F11.
    pause
    exit /b 1
)
powershell.exe -NoProfile -Command "$ErrorActionPreference = 'Stop'; $url = [System.Uri]::new($env:MOCK_TEST_PAGE).AbsoluteUri; & $env:MOCK_TEST_EDGE --kiosk $url --edge-kiosk-type=fullscreen --no-first-run ('--user-data-dir=' + (Join-Path $env:LOCALAPPDATA 'JFT Mock Test Edge'))"
if errorlevel 1 pause
