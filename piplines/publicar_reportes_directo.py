"""Convierte y publica reportes RMS locales sin pasar por el portal."""
from __future__ import annotations

import argparse
import os
import queue
import re
import shutil
import subprocess
import sys
import tempfile
import threading
from calendar import monthrange
from collections import deque
from datetime import date
from pathlib import Path

from project_paths import PROJECT_ROOT


def explicar_error(lines: list[str]) -> str:
    text = '\n'.join(lines)
    stock_conflict = re.search(r'Error: (El stock del [^\n]+)', text)
    if stock_conflict:
        return stock_conflict.group(1)
    if 'out of memory' in text.lower() or 'allocation failure' in text.lower():
        return ('No alcanzo la memoria disponible para procesar el historico.\n\n'
                'No es un error de fechas ni de espacio libre del disco.\n'
                'Cierra otros programas y vuelve a intentar con el paquete actualizado, '
                'que limita el uso de memoria y procesa una tarea a la vez.\n\n'
                'Si vuelve a ocurrir, comparte el registro y la cantidad de RAM del equipo. '
                'Todavia no se completo la publicacion.')
    mismatch = re.search(
        r'(Ventas|Ingresos|Transferencias|Stock)\.parquet no coincide con (?:el corte )?(\d{4}-\d{2}-\d{2}):'
        r'[^\n]*?(?:rango detectado |rango )(\d{4}-\d{2}-\d{2}) a (\d{4}-\d{2}-\d{2})', text)
    if mismatch:
        source, cutoff, first, last = mismatch.groups()
        fmt = lambda value: date.fromisoformat(value).strftime('%d/%m/%Y')
        start = cutoff[:8] + '01'
        if last > cutoff:
            reason = 'Tiene movimientos posteriores al corte seleccionado.'
        elif first < start:
            reason = 'Incluye movimientos de un mes anterior al seleccionado.'
        elif source == 'Ventas' and last < cutoff:
            reason = 'Ventas termina antes del corte seleccionado.'
        else:
            reason = 'Las fechas del reporte no corresponden al corte seleccionado.'
        return (f'Revisa el Excel de {source}.\n\nCorte seleccionado: {fmt(cutoff)}\n'
                f'Fechas encontradas: {fmt(first)} al {fmt(last)}\n\n{reason}\n\n'
                f'Para mantener este corte, vuelve a exportar {source} del {fmt(start)} al {fmt(cutoff)} '
                'y selecciona el archivo corregido.\n'
                'Si cambias el corte, verifica que todos los reportes correspondan a la nueva fecha.\n\n'
                'La operacion se detuvo por este reporte; los siguientes pueden estar pendientes de validacion.')
    errors = [line.strip() for line in lines if line.strip().startswith(('ERROR:', 'ERROR DE PUBLICACI'))
              and 'Command ' not in line and 'returned non-zero exit status' not in line]
    if errors:
        return 'La operacion se detuvo:\n\n' + errors[-1] + '\n\nRevisa este detalle y vuelve a intentar.'
    return 'La operacion se detuvo. Copia las ultimas lineas del registro para revisar el motivo.'


def entorno_proceso() -> dict[str, str]:
    environment = {**os.environ, 'PYTHONIOENCODING': 'utf-8', 'PYTHONUNBUFFERED': '1'}
    # El paquete se usa en PCs de distinta capacidad. Limitar las consultas
    # permite que DuckDB derrame a disco y reduce las asignaciones por hilo.
    environment.setdefault('ETL_DUCKDB_THREADS', '1')
    environment.setdefault('ETL_DUCKDB_MEMORY_LIMIT', '1GB')
    environment.setdefault('ETL_PIPELINE_PARALLELISM', '1')
    return environment


def publicar_carpeta(folder: Path, cutoff_text: str) -> None:
    from operacion_mensual import descubrir_archivos

    publicar_archivos(descubrir_archivos(folder.resolve()), cutoff_text)


def validar_seleccion(files: dict[str, Path], cutoff_text: str) -> date:

    cutoff = date.fromisoformat(cutoff_text)
    if cutoff > date.today():
        raise ValueError('La fecha de corte no puede estar en el futuro.')
    required = {'ventas', 'ingresos', 'transferencias'}
    missing = required - files.keys()
    if missing:
        raise ValueError('Selecciona los reportes: ' + ', '.join(sorted(missing)))
    if files.keys() - (required | {'stock'}):
        raise ValueError('Hay tipos de reporte desconocidos.')
    paths = []
    for source, path in files.items():
        if not path.is_file() or path.suffix.lower() != '.xlsx':
            raise ValueError(f'{source}: selecciona un Excel .xlsx existente.')
        paths.append(path.resolve())
    if len(set(paths)) != len(paths):
        raise ValueError('No puedes usar el mismo archivo para dos tipos de reporte.')
    closing = cutoff.day == monthrange(cutoff.year, cutoff.month)[1]
    if closing and 'stock' not in files:
        raise ValueError('El cierre mensual requiere seleccionar el Excel de STOCK.')
    return cutoff


def publicar_archivos(files: dict[str, Path], cutoff_text: str) -> None:
    from operacion_mensual import DIARIOS, STOCK
    from publicar_web_local import read_env

    cutoff = validar_seleccion(files, cutoff_text)
    read_env(PROJECT_ROOT / '.env')
    if shutil.disk_usage(PROJECT_ROOT).free < 3 * 1024 ** 3:
        raise ValueError('Se requieren al menos 3 GB libres para procesar; el volumen de datos puede requerir mas.')
    period = cutoff.strftime('%Y%m')
    environment = entorno_proceso()
    print(f"[RECURSOS] Memoria DuckDB: {environment['ETL_DUCKDB_MEMORY_LIMIT']}; "
          f"hilos: {environment['ETL_DUCKDB_THREADS']}; "
          f"procesos simultaneos: {environment['ETL_PIPELINE_PARALLELISM']}. Temporales en disco.", flush=True)
    # Una copia aislada permite elegir cualquier carpeta sin cambiar los originales.
    with tempfile.TemporaryDirectory(prefix='reportes_directos_') as temporary:
        input_root = Path(temporary)
        destination = input_root / period
        destination.mkdir()
        for source, path in files.items():
            name = STOCK[1] if source == 'stock' else DIARIOS[source][1]
            shutil.copy2(path, destination / name)
        conversion_env = {**environment, 'DASHBOARD_ENTRADA_ROOT': str(input_root)}
        print('[1/2] Convirtiendo y validando los Excel del periodo...', flush=True)
        subprocess.run([sys.executable, str(PROJECT_ROOT / 'piplines' / 'operacion_mensual.py'),
                        '--periodo', period, '--fecha-corte', cutoff.isoformat()],
                       cwd=PROJECT_ROOT, env=conversion_env, check=True)
    print('[2/2] Sincronizando historico, integrando y publicando...', flush=True)
    subprocess.run([sys.executable, str(PROJECT_ROOT / 'piplines' / 'publicar_web_local.py'),
                    '--periodo', period, '--fecha-corte', cutoff.isoformat()],
                   cwd=PROJECT_ROOT, env=environment, check=True)
    print(f'[COMPLETADO] Corte {cutoff.isoformat()} publicado. No necesitas cargar archivos en la pagina.', flush=True)


def ventana() -> None:
    import tkinter as tk
    from tkinter import filedialog, messagebox, ttk

    root = tk.Tk()
    root.title('Reportes comerciales - Publicacion directa')
    root.geometry('850x780')
    frame = ttk.Frame(root, padding=16)
    frame.pack(fill='both', expand=True)
    ttk.Label(frame, text='Convertir Excel y publicar', font=('Segoe UI', 15, 'bold')).pack(anchor='w')
    ttk.Label(frame, text='Selecciona cada Excel en el campo que corresponde, sin importar su nombre.\n'
              'Movimientos: acumulado del mes hasta el corte. Stock: saldo real de esa misma fecha.\n'
              'Stock es opcional en cortes diarios: si lo dejas vacio, se conserva el ya publicado.\n'
              'Puedes incluir Stock en cualquier corte; es obligatorio al cierre mensual.',
              wraplength=790).pack(anchor='w', pady=12)
    selections = {source: tk.StringVar() for source in ('ventas', 'ingresos', 'transferencias', 'stock')}
    cutoff = tk.StringVar(value=date.today().isoformat())
    status = tk.StringVar(value='Listo para seleccionar los reportes. Necesita Internet para publicar.')
    controls = []

    def elegir(source):
        selected = filedialog.askopenfilename(title=f'Seleccionar Excel de {source}', filetypes=[('Excel RMS', '*.xlsx')])
        if selected:
            selections[source].set(selected)

    for source, variable in selections.items():
        ttk.Label(frame, text=source.capitalize() + (' (saldo a la fecha de corte)' if source == 'stock' else '')).pack(anchor='w', pady=(6, 2))
        row = ttk.Frame(frame)
        row.pack(fill='x')
        entry = ttk.Entry(row, textvariable=variable)
        entry.pack(side='left', fill='x', expand=True)
        choose = ttk.Button(row, text='Seleccionar Excel', command=lambda source=source: elegir(source))
        choose.pack(side='right')
        clear = ttk.Button(row, text='Limpiar', command=lambda variable=variable: variable.set(''))
        clear.pack(side='right')
        controls.extend([entry, choose, clear])
    ttk.Label(frame, text='Fecha de corte (AAAA-MM-DD)').pack(anchor='w', pady=(12, 4))
    cutoff_entry = ttk.Entry(frame, textvariable=cutoff)
    cutoff_entry.pack(fill='x')
    events = queue.Queue()
    busy = False

    def iniciar():
        nonlocal busy
        if busy:
            return
        selected = {source: Path(variable.get().strip()) for source, variable in selections.items() if variable.get().strip()}
        text = cutoff.get().strip()
        try:
            parsed = validar_seleccion(selected, text)
        except ValueError as error:
            messagebox.showerror('Revisar datos', str(error))
            return
        busy = True
        for control in controls:
            control.config(state='disabled')
        status.set('Procesando. Mantiene esta ventana abierta hasta finalizar.')

        def trabajo():
            try:
                command = [sys.executable, '-u', str(Path(__file__).resolve()),
                           '--fecha-corte', parsed.isoformat()]
                for source, path in selected.items():
                    command.extend(['--' + source, str(path)])
                environment = {**os.environ, 'PYTHONIOENCODING': 'utf-8', 'PYTHONUNBUFFERED': '1'}
                recent_lines = deque(maxlen=100)
                with subprocess.Popen(command, cwd=PROJECT_ROOT, env=environment, stdout=subprocess.PIPE,
                                      stderr=subprocess.STDOUT, text=True, encoding='utf-8', errors='replace',
                                      creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0)) as process:
                    for line in process.stdout:
                        recent_lines.append(line)
                        events.put(('log', line))
                    if process.wait():
                        raise RuntimeError(explicar_error(list(recent_lines)))
                events.put(('done', f'Corte {parsed.isoformat()} publicado correctamente.'))
            except Exception as error:
                events.put(('error', str(error)))

        threading.Thread(target=trabajo, daemon=True).start()

    publish = ttk.Button(frame, text='Convertir y publicar', command=iniciar)
    publish.pack(anchor='w', pady=12)
    controls.extend([cutoff_entry, publish])
    log = tk.Text(frame, wrap='word', state='disabled')
    log.pack(fill='both', expand=True)
    ttk.Label(frame, textvariable=status, wraplength=790).pack(anchor='w', pady=10)

    def revisar():
        nonlocal busy
        try:
            while True:
                kind, message = events.get_nowait()
                if kind == 'log':
                    log.config(state='normal')
                    log.insert('end', message)
                    log.see('end')
                    log.config(state='disabled')
                else:
                    busy = False
                    for control in controls:
                        control.config(state='normal')
                    status.set(message)
                    if kind == 'done':
                        messagebox.showinfo('Publicacion completada', message)
                    else:
                        messagebox.showerror('Publicacion detenida', message)
        except queue.Empty:
            pass
        root.after(200, revisar)

    def cerrar():
        if busy:
            messagebox.showinfo('Operacion en curso', 'Espera a que termine antes de cerrar.')
        else:
            root.destroy()

    root.protocol('WM_DELETE_WINDOW', cerrar)
    revisar()
    root.mainloop()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--carpeta', type=Path)
    parser.add_argument('--fecha-corte')
    for source in ('ventas', 'ingresos', 'transferencias', 'stock'):
        parser.add_argument('--' + source, type=Path)
    args = parser.parse_args()
    files = {source: getattr(args, source) for source in ('ventas', 'ingresos', 'transferencias', 'stock') if getattr(args, source) is not None}
    if args.carpeta is None and args.fecha_corte is None and not files:
        ventana()
        return 0
    if not args.fecha_corte or (args.carpeta is None and not files) or (args.carpeta and files):
        parser.error('Indica --fecha-corte y los archivos por tipo, o una --carpeta sin archivos individuales.')
    try:
        if files:
            publicar_archivos(files, args.fecha_corte)
        else:
            publicar_carpeta(args.carpeta, args.fecha_corte)
        return 0
    except Exception as error:
        print(f'ERROR: {error}', file=sys.stderr, flush=True)
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
