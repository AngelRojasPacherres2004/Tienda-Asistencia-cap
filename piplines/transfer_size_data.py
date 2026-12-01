"""Size-level transfer data, built from facts before series aggregation."""
from __future__ import annotations

import argparse
import json
from datetime import date
from pathlib import Path

import duckdb

from maestros import sql_clave


def valid_series(expression: str) -> str:
    return f"{sql_clave(expression)} NOT IN ('', 'S C', 'S S', 'S M', 'M V', 'SIN CODIGO', 'SIN SERIE', 'N A', 'NA', 'NO APLICA', '0')"


def transfer_size_data(connection, stock: str, sales: str, cutoff: date,
                       sales_cutoff: date, series_source: str | None = None) -> dict:
    """Group by series AND suffix, never by the series-level product_id.

    Older facts lack serie. Only an unambiguous exact-SKU mapping can supply
    it; ambiguous/missing mappings are excluded rather than guessed.
    """
    columns = {row[0] for row in connection.execute(f'DESCRIBE SELECT * FROM {sales}').fetchall()}
    bridge = f"SELECT codigo_nissei, serie FROM {stock}"
    if series_source:
        bridge += f" UNION ALL SELECT codigo_nissei, serie FROM {series_source}"
    if 'serie' in columns:
        sales_rows = f"SELECT v.* FROM {sales} v"
    else:
        sales_rows = f"SELECT v.*, b.serie FROM {sales} v LEFT JOIN bridge b ON TRIM(CAST(v.codigo_nissei AS VARCHAR)) = b.code"
    cursor = connection.execute(f"""
        WITH bridge_candidates AS ({bridge}), bridge AS (
            SELECT TRIM(CAST(codigo_nissei AS VARCHAR)) code,
                MIN(UPPER(TRIM(serie))) serie
            FROM bridge_candidates WHERE {valid_series('serie')}
            GROUP BY 1 HAVING COUNT(DISTINCT {sql_clave('serie')}) = 1
        ), sales_rows AS ({sales_rows}), st AS (
            SELECT tienda_id, {sql_clave('serie')} series_key,
                RIGHT(TRIM(CAST(codigo_nissei AS VARCHAR)), 3) size,
                MIN(UPPER(TRIM(serie))) serie, MAX(descripcion) product,
                MAX(marca) brand, MAX(linea) line, MIN(TRIM(CAST(codigo_nissei AS VARCHAR))) product_code,
                SUM(cantidad) stock_units,
                SUM(CASE WHEN estado_grupo = 'BUENO' THEN cantidad ELSE 0 END) good_units,
                SUM(CASE WHEN estado_grupo = 'MERMA' THEN cantidad ELSE 0 END) merma_units,
                SUM(CASE WHEN estado_grupo = 'DESMEDRO' THEN cantidad ELSE 0 END) desmedro_units
            FROM {stock}
            WHERE UPPER(TRIM(rubro)) = 'CALZADO'
                AND LENGTH(TRIM(CAST(codigo_nissei AS VARCHAR))) = 14
                AND {valid_series('serie')}
            GROUP BY 1, 2, 3
        ), v AS (
            SELECT tienda_id, {sql_clave('serie')} series_key,
                RIGHT(TRIM(CAST(codigo_nissei AS VARCHAR)), 3) size,
                MIN(UPPER(TRIM(serie))) serie, MAX(descripcion) product,
                MAX(marca) brand, MAX(linea) line, MIN(TRIM(CAST(codigo_nissei AS VARCHAR))) product_code, SUM(cantidad) units90
            FROM sales_rows
            WHERE UPPER(TRIM(rubro)) = 'CALZADO'
                AND LENGTH(TRIM(CAST(codigo_nissei AS VARCHAR))) = 14
                AND {valid_series('serie')} AND cantidad > 0 AND total_venta >= 0
                AND fecha_venta BETWEEN DATE '{cutoff.isoformat()}' - INTERVAL 89 DAY
                    AND DATE '{min(cutoff, sales_cutoff).isoformat()}'
            GROUP BY 1, 2, 3
        ), merged AS (
            SELECT COALESCE(st.tienda_id, v.tienda_id) AS "storeId",
                COALESCE(st.series_key, v.series_key) series_key,
                COALESCE(st.size, v.size) size, COALESCE(st.serie, v.serie) serie,
                COALESCE(st.product, v.product) product, COALESCE(st.brand, v.brand) brand,
                COALESCE(st.line, v.line) line, COALESCE(st.product_code, v.product_code) AS "productCode",
                COALESCE(st.stock_units, 0)::DOUBLE AS "stockUnits",
                COALESCE(st.good_units, 0)::DOUBLE AS "goodUnits",
                COALESCE(st.merma_units, 0)::DOUBLE AS "mermaStockUnits",
                COALESCE(st.desmedro_units, 0)::DOUBLE AS "desmedroStockUnits",
                COALESCE(v.units90, 0)::DOUBLE AS "units90"
            FROM st FULL OUTER JOIN v USING (tienda_id, series_key, size)
        )
        SELECT series_key, "storeId", MIN(serie) OVER (PARTITION BY series_key) serie,
            size, product, brand, line, "productCode", "stockUnits", "goodUnits", "mermaStockUnits", "desmedroStockUnits", "units90"
        FROM merged ORDER BY 2, 3, 1
    """)
    names = [column[0] for column in cursor.description]
    rows = [dict(zip(names, row)) for row in cursor.fetchall()]
    stock_columns = {row[0] for row in connection.execute(f'DESCRIBE SELECT * FROM {stock}').fetchall()}
    if 'fecha_origen' in stock_columns:
        details = connection.execute(f"""
            SELECT tienda_id, {sql_clave('serie')} series_key,
                RIGHT(TRIM(CAST(codigo_nissei AS VARCHAR)), 3) size,
                estado_grupo, strftime(fecha_origen, '%Y-%m') origin,
                CASE WHEN fecha_origen <= DATE '{cutoff.isoformat()}'
                    THEN date_diff('month', fecha_origen, DATE '{cutoff.isoformat()}') END age,
                SUM(cantidad)::DOUBLE units
            FROM {stock}
            WHERE UPPER(TRIM(rubro)) = 'CALZADO'
                AND LENGTH(TRIM(CAST(codigo_nissei AS VARCHAR))) = 14
                AND {valid_series('serie')}
            GROUP BY 1, 2, 3, 4, 5, 6 ORDER BY 5 NULLS LAST, 4
        """).fetchall()
        grouped = {}
        for store, series_key, size, state, origin, age, units in details:
            grouped.setdefault((store, series_key, size), []).append(
                {'state': state, 'originMonth': origin, 'ageMonths': age, 'units': units})
        for row in rows:
            row['stockOrigins'] = grouped.get((row['storeId'], row['series_key'], row['size']), [])
    for row in rows:
        row.pop('series_key', None)
    return {'metadata': {'stockCutoff': cutoff.isoformat(),
                         'salesCutoff': min(cutoff, sales_cutoff).isoformat(),
                         'grain': 'series-size-store'}, 'rows': rows}


def main():
    from project_paths import PROJECT_ROOT, CAPA2_DIR, CAPA1_DIR
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=PROJECT_ROOT / 'dashboard-data/dashboard-transfer-sizes.json')
    args = parser.parse_args()
    dashboard = json.loads((PROJECT_ROOT / 'dashboard-data/dashboard.json').read_text(encoding='utf-8'))
    cutoff = date.fromisoformat(dashboard['metadata']['stockCutoff'])
    sales_cutoff = date.fromisoformat(dashboard['metadata']['salesCutoff'])
    def parquet(path):
        return "read_parquet('" + path.resolve().as_posix().replace("'", "''") + "')"
    connection = duckdb.connect()
    stock = f"(SELECT * FROM {parquet(CAPA2_DIR / 'FactStock.parquet')} WHERE fecha_corte = DATE '{cutoff.isoformat()}')"
    raw_sales = CAPA1_DIR / 'Fact_Ventas.parquet'
    series_source = (f'(SELECT "CODIGO NISSEI" codigo_nissei, "DESC3" serie FROM {parquet(raw_sales)})'
                     if raw_sales.is_file() else None)
    data = transfer_size_data(connection, stock, parquet(CAPA2_DIR / 'FactVentas.parquet'), cutoff, sales_cutoff, series_source)
    data['stores'] = dashboard['stores']
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f"Generated {len(data['rows'])} series/size/store positions; stock {cutoff}; sales {sales_cutoff}.")
    connection.close()


if __name__ == '__main__':
    main()
