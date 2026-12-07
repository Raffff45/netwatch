@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>&1
if errorlevel 1 (
 echo Node.js 22.13+ is required. Install it from https://nodejs.org/
 pause
 exit /b 1
)
if not exist node_modules (
 call npm.cmd ci
 if errorlevel 1 goto fail
)
call npm.cmd run build
if errorlevel 1 goto fail
echo Open http://127.0.0.1:3000 after the server starts.
node.exe local-server.mjs
if errorlevel 1 goto fail
exit /b 0
:fail
echo NetWatch could not start. Check the error above.
pause
exit /b 1
