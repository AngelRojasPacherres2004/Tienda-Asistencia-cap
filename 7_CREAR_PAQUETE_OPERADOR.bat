@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
if not exist "piplines\VERSION.txt" (
    echo Falta piplines\VERSION.txt.
    pause
    exit /b 1
)
set /p "VERSION=" < "piplines\VERSION.txt"
for %%F in ("6_CONVERTIR_EXCEL_PARQUET.bat" "piplines\publicar_reportes_directo.py" "piplines\publicar_web_local.py" "piplines\operacion_mensual.py" "piplines\generar_datos_web.py" "piplines\conservar_stock_publicado.py") do (
    if not exist "%%~F" (
        echo ERROR: falta %%~F. No se puede generar el paquete actualizado.
        pause
        exit /b 1
    )
)
echo Creando paquete para PC nueva SIN historico, con configuracion y carpeta capa1.
echo El historico se descarga en capa1 al publicar, o puedes colocar alli los cuatro Parquet.
echo El operador convierte y publica desde el BAT 6, sin entrar a la pagina.
echo Incluye seleccion individual de Excel y Stock para cualquier fecha de corte.
echo Los graficos mensuales usan la ultima foto de Stock de cada mes.
echo Sin Excel de Stock nuevo: se conserva el stock publicado, sus tarjetas y reportes.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "piplines\crear_paquete_portable.ps1" -Root "%CD%" -Version "%VERSION%" -SinHistorico
if errorlevel 1 (
    echo No se pudo crear el paquete. Revisa el error anterior.
) else (
    echo Paquete del operador creado en paquetes_portables.
    echo Entrega el ZIP completo, no solo este BAT.
)
pause
