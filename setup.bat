@echo off
cd /d "%~dp0"
echo Memasang konektor komentar, suara, dan pembaca skor game...
call npm install --omit=dev
if errorlevel 1 (
  echo Instalasi gagal. Periksa internet lalu kirim pesan kesalahan ke pendamping.
  pause
  exit /b 1
)
echo Konektor terpasang. Sekarang jalankan start-host.bat.
pause
