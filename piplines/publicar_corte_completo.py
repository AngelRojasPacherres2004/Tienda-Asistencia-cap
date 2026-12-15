from __future__ import annotations

"""Publica el modelo validado y los graficos del mismo corte en bd-app."""

import argparse
import json
import os
import shutil
import subprocess
import sys
import urllib.parse
import urllib.request
from datetime import date, datetime, timezone
from pathlib import Path

from corte_comercial_automatico import COBERTURA, DATOS_WEB, validar
from project_paths import PROJECT_ROOT


EXPECTED_URL = "https://xtnihjzqnxozbotymoma.supabase.co"
MODEL_FACTS = (
    "FactVentas.parquet", "FactIngresos.parquet", "FactTransferencias.parquet",
    "FactStock.parquet",
)
def app_environment(app_root: Path) -> dict[str, str]:
    env_path = app_root / ".env"
    if not env_path.is_file():
        raise RuntimeError(f"Falta la conexión privada de Asiste: {env_path}")
    values = {}
    for line in env_path.read_text(encoding="utf-8-sig").splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            key, value = line.split("=", 1)
            values[key.strip()] = value.strip().strip('"')
    if values.get("SUPABASE_URL", "").rstrip("/") != EXPECTED_URL:
        raise RuntimeError("La conexión apunta a otro proyecto; se detiene la publicación.")
    if not values.get("SUPABASE_SECRET_KEY"):
        raise RuntimeError("Falta SUPABASE_SECRET_KEY en la configuración privada de Asiste.")
    return values


def rest_json(url: str, key: str) -> object:
    request = urllib.request.Request(url, headers={
        "apikey": key, "Authorization": f"Bearer {key}", "Accept": "application/json",
    })
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)


def published_release(key: str) -> dict:
    query = urllib.parse.urlencode({
        "select": "id,version,status,sales_cutoff,stock_cutoff,generated_at",
        "status": "eq.published", "order": "published_at.desc", "limit": "1",
    })
    releases = rest_json(f"{EXPECTED_URL}/rest/v1/dashboard_releases?{query}", key)
    return releases[0] if releases else {}


def run(command: list[str], *, cwd: Path, env: dict[str, str] | None = None) -> None:
    print("Ejecutando:", Path(command[0]).name, Path(command[1]).name, flush=True)
    result = subprocess.run(command, cwd=cwd, env=env, check=False)
    if result.returncode:
        raise RuntimeError(f"Falló {Path(command[1]).name} (código {result.returncode}).")


def same_instant(first: str | None, second: str | None) -> bool:
    if not first or not second:
        return False
    try:
        return (datetime.fromisoformat(first.replace("Z", "+00:00")).astimezone(timezone.utc)
                == datetime.fromisoformat(second.replace("Z", "+00:00")).astimezone(timezone.utc))
    except ValueError:
        return False


def validate_cutoff_progression(previous: dict, sales: str, stock: str) -> None:
    for field, value in (('sales_cutoff', sales), ('stock_cutoff', stock)):
        if previous.get(field) and date.fromisoformat(value) < date.fromisoformat(previous[field]):
            raise RuntimeError(f'El corte {field} {value} es anterior al publicado {previous[field]}; no se reemplaza por datos más antiguos.')


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--app-root", type=Path, default=PROJECT_ROOT)
    parser.add_argument('--conservar-stock-publicado', action='store_true',
                        help='Sin Excel de Stock nuevo: reutiliza instantanea y graficos ya publicados.')
    args = parser.parse_args()
    app_root = args.app_root.resolve()
    values = app_environment(app_root)
    previous = published_release(values['SUPABASE_SECRET_KEY'])
    preserved_stock = None
    if args.conservar_stock_publicado and previous:
        from conservar_stock_publicado import prepare
        print('[STOCK] Sin Stock nuevo: conservando la instantanea y los graficos publicados...', flush=True)
        preserved_stock = prepare(values['SUPABASE_URL'], values['SUPABASE_SECRET_KEY'], previous,
                                  PROJECT_ROOT / '.etl_work')
    if not COBERTURA.is_file():
        raise RuntimeError("Falta Capa 2; ejecuta primero 2_ACTUALIZAR_DATOS.bat.")
    newest_model = max((PROJECT_ROOT / "capa2" / name).stat().st_mtime for name in MODEL_FACTS)
    if not DATOS_WEB.is_file() or DATOS_WEB.stat().st_mtime < max(newest_model, COBERTURA.stat().st_mtime):
        run([sys.executable, str(PROJECT_ROOT / "piplines" / "generar_datos_web.py")],
            cwd=PROJECT_ROOT)
    if preserved_stock:
        from conservar_stock_publicado import apply_dashboard
        apply_dashboard(preserved_stock, DATOS_WEB.parent)
    cutoff = json.loads(COBERTURA.read_text(encoding="utf-8"))["selectedCutoff"]
    validar(date.fromisoformat(cutoff))
    metadata = json.loads(DATOS_WEB.read_text(encoding="utf-8"))["metadata"]
    stock = metadata["stockCutoff"]

    node = shutil.which("node")
    if not node:
        raise RuntimeError("Node.js no está instalado; hace falta para importar el stock.")
    if not (app_root / "node_modules" / "@supabase" / "supabase-js").exists():
        npm = shutil.which("npm.cmd") or shutil.which("npm")
        if not npm:
            raise RuntimeError("Falta npm para preparar el importador de stock.")
        run([npm, "ci"], cwd=app_root)

    environment = os.environ.copy()
    environment.update({
        "SUPABASE_URL": values["SUPABASE_URL"],
        "SUPABASE_SERVICE_ROLE_KEY": values["SUPABASE_SECRET_KEY"],
        "SUPABASE_SECRET_KEY": values["SUPABASE_SECRET_KEY"],
        "DASHBOARD_RELEASES_TO_KEEP": "2",
        "PYTHONUNBUFFERED": "1",
    })
    validate_cutoff_progression(previous, cutoff, stock)
    if preserved_stock:
        print(f'[STOCK] Se conserva {stock}; no se vuelve a importar ni se reemplaza su contenido.', flush=True)
    else:
        run([node, str(app_root / 'scripts' / 'import-dashboard-stock-rest.mjs'), '--apply'], cwd=app_root, env=environment)
    if (same_instant(previous.get("generated_at"), metadata["generatedAt"])
        and previous.get("sales_cutoff") == cutoff
        and previous.get("stock_cutoff") == stock):
        print(f"Dashboard ya publicado: {previous['version']}")
    else:
        run([sys.executable, str(PROJECT_ROOT / "piplines" / "publicar_supabase.py"),
             "--env", str(PROJECT_ROOT / ".etl_work" / "no-env-file")],
            cwd=PROJECT_ROOT, env=environment)
    release = published_release(values["SUPABASE_SECRET_KEY"])
    if release.get("sales_cutoff") != cutoff or release.get("stock_cutoff") != stock:
        raise RuntimeError("La publicación no quedó con los cortes esperados.")
    print(f"Dashboard activo: {release['version']}")

    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"ERROR DE PUBLICACIÓN: {exc}", file=sys.stderr)
        raise SystemExit(1)
