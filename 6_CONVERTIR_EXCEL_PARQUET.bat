@echo off
setlocal
chcp 65001 >nul
set "PYTHONIOENCODING=utf-8"
title Reportes comerciales - Convertir y publicar
echo Stock opcional en cortes diarios: si no lo seleccionas, se conserva el publicado.
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
    call "1_INSTALAR_REQUISITOS.bat" --sin-pausa
    if errorlevel 1 (
        pause
        exit /b 1
    )
)
".venv\Scripts\python.exe" "piplines\publicar_reportes_directo.py"
if errorlevel 1 pause
