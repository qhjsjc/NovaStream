@echo off
setlocal
cd /d "%~dp0"
echo ========================================
echo          NOVASTREAM STARTER
echo ========================================
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 20 or newer is required.
  echo Install Node.js, then run this file again.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Installing server dependencies...
  call npm install
  if errorlevel 1 (pause & exit /b 1)
)
echo.
echo PC sender: http://localhost:8080/
for /f "tokens=*" %%i in ('powershell -NoProfile -Command "Get-NetIPConfiguration ^| Where-Object { $_.IPv4DefaultGateway -ne $null } ^| Select-Object -First 1 -ExpandProperty IPv4Address ^| Select-Object -First 1 -ExpandProperty IPAddress"') do set LAN_IP=%%i
if defined LAN_IP (
  echo Phone receiver: http://%LAN_IP%:8080/pc/receiver.html
) else (
  echo Could not detect the PC Wi-Fi address. Run ipconfig to find it.
)
echo.
echo Keep the PC and phone on the same Wi-Fi for the first test.
echo If Windows Firewall asks, allow Node.js on Private networks only.
echo Press Ctrl+C to stop the server.
echo.
call npm run dev
pause