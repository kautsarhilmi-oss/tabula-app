@echo off
title Server AI Data Analyst (Tesis Hybrid LLM + DuckDB-WASM)
cd /d "%~dp0"

echo ====================================================================
echo   MENJALANKAN SERVER AI DATA ANALYST (IN-BROWSER DUCKDB-WASM)
echo ====================================================================
echo.

set "PATH=%PATH%;C:\Program Files\nodejs"

if not exist "node_modules\" (
    echo [1/2] Folder node_modules belum ada. Menginstal library terlebih dahulu...
    call "C:\Program Files\nodejs\npm.cmd" install
    echo.
)

echo [2/2] Menyalakan server aplikasi dan membuka browser otomatis...
echo (Jangan tutup jendela hitam ini selama Anda sedang menggunakan aplikasi)
echo.

"C:\Program Files\nodejs\node.exe" ".\node_modules\vite\bin\vite.js" --open
pause
