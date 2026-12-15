"""Reutiliza el stock de una version publicada sin modificar su instantanea."""
from __future__ import annotations

import gzip
import hashlib
import json
import re
import shutil
import urllib.parse
from pathlib import Path

from procesar_cola_comercial import download_object, request


def stock_asset(name: str) -> bool:
    return bool(re.fullmatch(r'dashboard-(?:stock-[a-z0-9-]+|predictive(?:-compact)?|transfer-sizes)\.json', name))


def inside(root: Path, relative: str) -> Path:
    path = (root / relative).resolve()
    if not path.is_relative_to(root.resolve()):
        raise RuntimeError('Ruta de respaldo de stock invalida.')
    return path


def json_file(path: Path) -> dict:
    return json.loads(path.read_text(encoding='utf-8'))


def save_json(path: Path, value: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


def download_dashboard_file(url: str, key: str, item: dict, destination: Path) -> None:
    def verified(path):
        return (path.is_file() and path.stat().st_size == item['byte_size']
                and hashlib.sha256(path.read_bytes()).hexdigest() == item['checksum_sha256'])
    if verified(destination):
        return
    parts = item.get('parts') or []
    if not parts:
        raise RuntimeError('El archivo de stock publicado no tiene partes.')
    payload = bytearray()
    encodings = set()
    for part in parts:
        block = download_object(url, key, part['path'])
        if len(block) != part['bytes'] or hashlib.sha256(block).hexdigest() != part['sha256']:
            raise RuntimeError('Descarga de stock incompleta o con firma incorrecta.')
        payload.extend(block)
        encodings.add(part.get('encoding', 'identity'))
    if encodings == {'gzip'}:
        content = gzip.decompress(payload)
    elif encodings == {'identity'}:
        content = bytes(payload)
    else:
        raise RuntimeError('Codificacion de stock publicado no reconocida.')
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_suffix('.descargando')
    temporary.write_bytes(content)
    if not verified(temporary):
        temporary.unlink(missing_ok=True)
        raise RuntimeError('El archivo de stock descargado no coincide con el publicado.')
    temporary.replace(destination)


def prepare(url: str, key: str, release: dict, work: Path) -> Path:
    if not release.get('id') or not re.fullmatch(r'\d{8}T\d{6}Z-[a-f0-9]{12}', release.get('version', '')):
        raise RuntimeError('No existe una version publicada valida para conservar Stock.')
    query = urllib.parse.urlencode({'select': 'stock_cutoff,row_count,status',
                                   'stock_cutoff': 'eq.' + release['stock_cutoff'], 'status': 'eq.ready'})
    snapshots = json.loads(request(url, key, 'GET', '/rest/v1/dashboard_stock_snapshots?' + query))
    if len(snapshots) != 1 or snapshots[0]['row_count'] <= 0:
        raise RuntimeError('El Stock publicado no esta listo; no se conserva una instantanea incompleta.')
    cache = work / 'stock_publicado' / release['version']
    query = urllib.parse.urlencode({'select': 'logical_name,byte_size,checksum_sha256,parts',
                                   'release_id': 'eq.' + str(release['id']), 'limit': '1000'})
    files = json.loads(request(url, key, 'GET', '/rest/v1/dashboard_files?' + query))
    selected = [item for item in files if item['logical_name'] == 'dashboard.json' or stock_asset(item['logical_name'])]
    # El detalle por producto puede servirse solo desde la instantanea en BD;
    # las versiones actuales no publican dashboard-stock-products.json.
    required = {'dashboard.json', 'dashboard-stock-origin.json',
                'dashboard-stock-hierarchy.json', 'dashboard-predictive-compact.json',
                'dashboard-stock-transfers.json', 'dashboard-transfer-sizes.json',
                'dashboard-stock-sizes-textil.json', 'dashboard-stock-sizes-calzado.json'}
    if not required.issubset({item['logical_name'] for item in selected}):
        raise RuntimeError('La version publicada no contiene los archivos necesarios para conservar Stock.')
    for item in selected:
        print('[STOCK CONSERVADO] Verificando ' + item['logical_name'] + '...', flush=True)
        download_dashboard_file(url, key, item, inside(cache, 'dashboard-data/' + item['logical_name']))
    metadata = json_file(cache / 'dashboard-data/dashboard.json')['metadata']
    if metadata['stockCutoff'] != release['stock_cutoff']:
        raise RuntimeError('El respaldo de Stock no corresponde al corte publicado.')
    save_json(cache / 'origen.json', release)
    print('[STOCK CONSERVADO] Graficos listos; se conserva el corte ' + release['stock_cutoff'] + '.', flush=True)
    return cache


def apply_dashboard(cache: Path, destination: Path) -> None:
    old = json_file(cache / 'dashboard-data/dashboard.json')
    current = json_file(destination / 'dashboard.json')
    for key, value in old.items():
        if key.startswith(('stock', 'predictive')) or key == 'inferredReceivedDaily':
            current[key] = value
    for key, value in old['metadata'].items():
        if key.startswith('stock'):
            current['metadata'][key] = value
    current['metadata']['preservedStockRelease'] = json_file(cache / 'origen.json')['version']
    warnings = current['metadata'].setdefault('dataWarnings', [])
    note = {'source': 'Stock', 'message': 'Sin Excel de Stock nuevo: se conserva el stock de la version publicada al ' + old['metadata']['stockCutoff'] + '.'}
    if note not in warnings:
        warnings.append(note)
    for path in destination.glob('*.json'):
        if stock_asset(path.name):
            path.unlink()
    for path in (cache / 'dashboard-data').glob('*.json'):
        if stock_asset(path.name):
            shutil.copy2(path, destination / path.name)
    save_json(destination / 'dashboard.json', current)
