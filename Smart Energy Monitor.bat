@echo off
echo Starting Smart Energy Monitor...
start /B "" node server.js
timeout /t 3 /nobreak >nul
start "" http://localhost:3000
echo Server is running at http://localhost:3000
echo Close this window to stop the server.
pause >nul