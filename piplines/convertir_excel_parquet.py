"""Herramienta RMS: convertir Excel y publicar lotes recibidos desde la página."""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
from datetime import date
from pathlib import Path

from operacion_mensual import DIARIOS, STOCK, ejecutar, limpiar_pies_rms, validar_corte_parquet, validar_parquet
from project_paths import PROJECT_ROOT


def convertir(archivo: Path, tipo: str, corte: date, destino: Path) -> Path:
    if not archivo.is_file() or archivo.suffix.lower() != '.xlsx':
        raise ValueError('Selecciona un archivo .xlsx existente.')
    if corte > date.today():
        raise ValueError('El corte no puede estar en el futuro.')
    spec = STOCK if tipo == 'stock' else DIARIOS[tipo]
    _, nombre, script, raw, output = spec
    destino.mkdir(parents=True, exist_ok=True)
    target = destino / output
    if target.exists():
        raise FileExistsError(f'Ya existe {target}. Elige otra carpeta para conservarlo.')
    # El archivo final solo aparece después de completar las validaciones.
    with tempfile.TemporaryDirectory(prefix='conversion_rms_') as temp:
        workspace = Path(temp)
        entrada = workspace / 'entrada'
        entrada.mkdir()
        shutil.copy2(archivo, entrada / nombre)
        ejecutar(script, workspace, entrada, corte, corte.strftime('%Y%m'))
        source = workspace / 'capa1' / raw
        staged = workspace / output
        if tipo == 'stock':
            shutil.copy2(source, staged)
        else:
            limpiar_pies_rms(source, staged, tipo)
            validar_corte_parquet(staged, tipo, corte)
        validar_parquet(staged)
        # Creación exclusiva: nunca reemplaza una salida anterior.
        try:
            with target.open('xb') as writer, staged.open('rb') as reader:
                shutil.copyfileobj(reader, writer)
        except FileExistsError:
            raise
        except BaseException:
            target.unlink(missing_ok=True)
            raise
    return target


def ventana() -> None:
    import threading
    import queue
    import tkinter as tk
    from tkinter import filedialog, messagebox, ttk

    root = tk.Tk()
    root.title('Reportes comerciales · Convertir y publicar')
    root.geometry('820x690')
    tabs = ttk.Notebook(root)
    tabs.pack(fill='both', expand=True, padx=12, pady=12)
    frame = ttk.Frame(tabs, padding=16)
    publication = ttk.Frame(tabs, padding=16)
    tabs.add(frame, text='1. Convertir Excel a Parquet')
    tabs.add(publication, text='2. Publicar cargas de la página')
    archivo = tk.StringVar()
    tipo = tk.StringVar(value='ventas')
    corte = tk.StringVar(value=date.today().isoformat())
    salida = tk.StringVar()
    estado = tk.StringVar(value='Elige una opción. Convertir no publica datos.')
    busy = False
    batches = []
    selected_batch = tk.StringVar()
    results = queue.Queue()
    controls = []
    def elegir_archivo():
        value = filedialog.askopenfilename(filetypes=[('Excel', '*.xlsx')])
        if value:
            archivo.set(value)
    def elegir_salida():
        value = filedialog.askdirectory()
        if value:
            salida.set(value)
    for label, variable, action in [('Excel', archivo, elegir_archivo), ('Carpeta de salida', salida, elegir_salida)]:
        ttk.Label(frame, text=label).pack(anchor='w')
        row = ttk.Frame(frame)
        row.pack(fill='x', pady=4)
        ttk.Entry(row, textvariable=variable).pack(side='left', fill='x', expand=True)
        ttk.Button(row, text='Seleccionar', command=action).pack(side='right')
    ttk.Label(frame, text='Tipo de reporte').pack(anchor='w')
    ttk.Combobox(frame, textvariable=tipo, values=[*DIARIOS, 'stock'], state='readonly').pack(fill='x')
    ttk.Label(frame, text='Fecha de corte (AAAA-MM-DD). Stock: confirma la fecha real del saldo.').pack(anchor='w', pady=(8, 0))
    ttk.Entry(frame, textvariable=corte).pack(fill='x')
    def comenzar(action, message):
        nonlocal busy
        if busy:
            return
        busy = True
        for control in controls:
            control.config(state='disabled')
        estado.set(message)
        def trabajo():
            try:
                results.put(('done', action()))
            except Exception as exc:
                results.put(('error', str(exc)))
        threading.Thread(target=trabajo, daemon=True).start()

    def iniciar():
        try:
            fecha = date.fromisoformat(corte.get())
            if not archivo.get() or not salida.get():
                raise ValueError('Selecciona el Excel y la carpeta de salida.')
        except ValueError as exc:
            messagebox.showerror('Revisar datos', str(exc))
            return
        args = (Path(archivo.get()), tipo.get(), fecha, Path(salida.get()))
        comenzar(lambda: ('converted', str(convertir(*args))), 'Convirtiendo Excel…')

    def comando_worker(*args):
        return [sys.executable, '-u', str(PROJECT_ROOT / 'piplines' / 'procesar_cola_comercial.py'), *args]

    def entorno_worker():
        return {**os.environ, 'PYTHONIOENCODING': 'utf-8', 'PYTHONUNBUFFERED': '1'}

    def consultar():
        def trabajo():
            result = subprocess.run(comando_worker('--listar'), cwd=PROJECT_ROOT, env=entorno_worker(),
                                    capture_output=True, text=True, encoding='utf-8', errors='replace',
                                    creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
            if result.returncode:
                raise RuntimeError(result.stderr.strip() or result.stdout.strip() or 'No se pudo consultar Supabase.')
            return ('batches', json.loads(result.stdout))
        comenzar(trabajo, 'Consultando cargas pendientes en Supabase…')

    def publicar():
        index = selector.current()
        if index < 0 or index >= len(batches):
            messagebox.showerror('Seleccionar lote', 'Consulta los pendientes y selecciona un lote.')
            return
        batch = dict(batches[index])
        def trabajo():
            with subprocess.Popen(comando_worker('--lote', batch['id']), cwd=PROJECT_ROOT,
                                  env=entorno_worker(), stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                  text=True, encoding='utf-8', errors='replace',
                                  creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0)) as process:
                last_lines = []
                for line in process.stdout:
                    results.put(('log', line))
                    last_lines = (last_lines + [line])[-12:]
                if process.wait():
                    raise RuntimeError('No se completó la publicación.\n' + ''.join(last_lines))
            return ('published', batch['cutoff'])
        comenzar(trabajo, f"Procesando y publicando el corte {batch['cutoff']}. Mantén esta ventana abierta.")

    def revisar():
        nonlocal busy, batches
        try:
            while True:
                kind, resultado = results.get_nowait()
                if kind == 'log':
                    log.config(state='normal')
                    log.insert('end', resultado)
                    log.see('end')
                    log.config(state='disabled')
                    continue
                busy = False
                for control in controls:
                    control.config(state='normal')
                if kind == 'error':
                    estado.set('Operación detenida. Revisa el detalle del error.')
                    messagebox.showerror('No se completó la operación', resultado)
                    continue
                action, value = resultado
                if action == 'converted':
                    estado.set('Parquet generado. Puedes adjuntarlo en la página.')
                    messagebox.showinfo('Parquet generado', value + '\n\nEn la página selecciona el corte y los cuatro reportes. No necesitas adjuntar un manifiesto.')
                elif action == 'batches':
                    batches = value
                    selector['values'] = [f"{b['cutoff']} · {', '.join(b['sources'])} · {'Completar reportes' if b.get('resumePublished') else 'Reintentar' if b.get('state') == 'failed' else 'Pendiente'} · {b['id'][:8]}" for b in batches]
                    if batches:
                        selector.current(0)
                    else:
                        selected_batch.set('')
                    estado.set(f'{len(batches)} lote(s) pendiente(s). Consultar no publica información.')
                elif action == 'published':
                    batches = [b for b in batches if b['cutoff'] != value]
                    selector['values'] = []
                    selected_batch.set('')
                    estado.set(f'Corte {value} publicado. Actualiza la página para comprobarlo.')
                    messagebox.showinfo('Publicación completada', f'Corte {value} publicado. Actualiza el dashboard.')
        except queue.Empty:
            pass
        root.after(250, revisar)
    boton = ttk.Button(frame, text='Convertir a Parquet', command=iniciar)
    boton.pack(pady=12)
    controls.append(boton)
    ttk.Label(frame, text='No necesita el histórico ni conexión a Supabase para convertir.', wraplength=730).pack(anchor='w')
    ttk.Label(publication, text='Publicar reportes ya cargados desde la página', font=('Segoe UI', 12, 'bold')).pack(anchor='w')
    ttk.Label(publication, text='Consulta los pendientes, selecciona el corte y pulsa Procesar y publicar. La PC descarga el lote, valida los datos, sincroniza el histórico y actualiza el dashboard. No vuelvas a adjuntar los archivos.', wraplength=730).pack(anchor='w', pady=10)
    refresh = ttk.Button(publication, text='Consultar lotes pendientes', command=consultar)
    refresh.pack(anchor='w', pady=6)
    selector = ttk.Combobox(publication, textvariable=selected_batch, state='readonly', width=95)
    selector.pack(fill='x', pady=6)
    publish_button = ttk.Button(publication, text='Procesar y publicar el lote seleccionado', command=publicar)
    publish_button.pack(anchor='w', pady=8)
    controls.extend([refresh, publish_button])
    ttk.Label(publication, text='Necesita Internet, configuración .env y espacio local para el histórico. El plan de Supabase y sus límites siguen aplicándose.', wraplength=730).pack(anchor='w', pady=6)
    log = tk.Text(publication, height=16, wrap='word', state='disabled')
    log.pack(fill='both', expand=True, pady=8)
    ttk.Label(root, textvariable=estado, wraplength=780, padding=12).pack(fill='x')
    def cerrar():
        if busy:
            messagebox.showinfo('Operación en curso', 'Espera a que termine antes de cerrar esta ventana.')
        else:
            root.destroy()
    root.protocol('WM_DELETE_WINDOW', cerrar)
    revisar()
    root.mainloop()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--archivo', type=Path)
    parser.add_argument('--tipo', choices=[*DIARIOS, 'stock'])
    parser.add_argument('--corte', type=date.fromisoformat)
    parser.add_argument('--salida', type=Path)
    args = parser.parse_args()
    if args.archivo:
        if not all((args.tipo, args.corte, args.salida)):
            parser.error('Indica --tipo, --corte y --salida junto con --archivo.')
        print(convertir(args.archivo, args.tipo, args.corte, args.salida))
    else:
        ventana()
