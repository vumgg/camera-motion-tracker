@echo off
setlocal DisableDelayedExpansion
set "DUNES_PICKER=1"
node "%~dp0scripts\track.cjs" "%~1"
set "TRACK_STATUS=%errorlevel%"
if "%TRACK_STATUS%"=="1223" exit /b 0
echo(
pause
exit /b %TRACK_STATUS%
