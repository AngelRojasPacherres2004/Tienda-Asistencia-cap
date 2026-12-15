import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest.mock import patch

import duckdb

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'piplines'))
import modelo_relacional as model
import operacion_mensual as monthly
from generar_datos_web import ultimo_stock_por_mes
import json
from procesar_cola_comercial import stage_merge


class DailyStockTest(unittest.TestCase):
    def test_monthly_chart_uses_latest_snapshot_without_adding_previous_days(self):
        con = duckdb.connect()
        try:
            con.execute("CREATE TABLE snapshots AS SELECT * FROM (VALUES (202611, DATE '2026-11-30', 'A', 10), (202612, DATE '2026-12-01', 'A', 20), (202612, DATE '2026-12-01', 'B', 9), (202612, DATE '2026-12-03', 'A', 5), (202612, DATE '2026-12-03', 'C', 7)) t(periodo_corte_id, fecha_corte, tienda_id, cantidad)")
            rows = con.execute(f'SELECT periodo_corte_id, SUM(cantidad) FROM {ultimo_stock_por_mes("snapshots")} GROUP BY 1 ORDER BY 1').fetchall()
            self.assertEqual(rows, [(202611, 10), (202612, 12)])
        finally:
            con.close()

    def test_monthly_preparation_includes_daily_stock_without_marking_month_closed(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / 'entrada' / '202612'
            source.mkdir(parents=True)
            for name in ('VENTA.xlsx', 'INGRESO.xlsx', 'TRANSFERENCIA.xlsx', 'STOCK.xlsx'):
                (source / name).write_bytes(b'fixture')

            def process(script, workspace, _input, cutoff, _period):
                spec = monthly.STOCK if script == 'stock_pipeline.py' else next(spec for spec in monthly.DIARIOS.values() if spec[2] == script)
                target = workspace / 'capa1' / spec[3]
                target.parent.mkdir(exist_ok=True)
                target.write_bytes(b'PAR1fixturePAR1')

            def cleanup(raw, output, _source):
                output.write_bytes(raw.read_bytes())
                return {}

            with patch.object(monthly, 'ENTRADA', root / 'entrada'), patch.object(monthly, 'SALIDA', root / 'salida'), \
                 patch.object(monthly, 'TEMPORAL', root / 'temp'), patch.object(monthly, 'RESPALDOS', root / 'backups'), \
                 patch.object(monthly, 'ejecutar', side_effect=process), patch.object(monthly, 'limpiar_pies_rms', side_effect=cleanup), \
                 patch.object(monthly, 'validar_corte_parquet', return_value={}):
                output = monthly.procesar('202612', '2026-12-03')
            manifest = json.loads((output / 'manifiesto.json').read_text(encoding='utf-8'))
            self.assertTrue(manifest['stockIncluido'])
            self.assertEqual(manifest['estado'], 'ABIERTO')
            self.assertTrue((output / 'Stock.parquet').is_file())

    def test_merge_replaces_only_same_day_and_keeps_previous_snapshots(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            old, incoming, merged = [root / name for name in ('old.parquet', 'new.parquet', 'merged.parquet')]
            con = duckdb.connect()
            try:
                con.execute("COPY (SELECT * FROM (VALUES (DATE '2026-11-30', 10), (DATE '2026-12-01', 8), (DATE '2026-12-03', 7)) t(fecha_corte,cantidad)) TO ? (FORMAT PARQUET)", [str(old)])
                con.execute("COPY (SELECT DATE '2026-12-03' fecha_corte, 5 cantidad) TO ? (FORMAT PARQUET)", [str(incoming)])
                stage_merge(old, incoming, 'stock', '2026-12-03', merged)
                self.assertEqual(con.execute('SELECT * FROM read_parquet(?) ORDER BY fecha_corte', [str(merged)]).fetchall(),
                                 [(date(2026, 11, 30), 10), (date(2026, 12, 1), 8), (date(2026, 12, 3), 5)])
                with self.assertRaises(RuntimeError):
                    stage_merge(old, incoming, 'stock', '2026-12-04', root / 'invalid.parquet')
            finally:
                con.close()

    def test_capa2_preserves_each_stock_date_in_same_month(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name in ('capa1', 'capa2', 'temp'):
                (root / name).mkdir()
            fields = {
                'tienda': "'ALIPIO'", 'codigo_nissei': "'10001'", 'proveedor': "'NISSEI'",
                'lote': "'1'", 'rubro': "'CALZADO'", 'linea': "'ZAPATILLAS'", 'sub_linea': "'URBANO'",
                'marca': "'MARCA'", 'modelo': "'MODELO'", 'descripcion': "'PRODUCTO'", 'serie': "'SERIE'",
                'cantidad': '5::BIGINT', 'precio_sugerido': '10::DOUBLE', 'total_fuente': '50::DOUBLE',
                'estado': "'BUENO'", 'mes': "'NOVIEMBRE'", 'anio': "'2026'",
                'es_fecha_corte_inferida': 'FALSE', 'archivo_origen': "'STOCK.xlsx'",
            }
            con = duckdb.connect()
            try:
                projection = ', '.join(f'{value} AS {column}' for column, value in fields.items())
                con.execute(f"COPY (SELECT {projection}, d AS fecha_corte FROM (VALUES (DATE '2026-12-01'), (DATE '2026-12-03')) t(d)) TO ? (FORMAT PARQUET)", [str(root / 'capa1' / 'Fact_Stock.parquet')])
            finally:
                con.close()
            with patch.object(model, 'CAPA1_DIR', root / 'capa1'), patch.object(model, 'CAPA2_DIR', root / 'capa2'), patch.object(model, 'WORK_TEMP_DIR', root / 'temp'):
                output = model.transformar_stock(date(2026, 12, 3))
            con = duckdb.connect()
            try:
                rows = con.execute('SELECT fecha_corte, sum(cantidad) FROM read_parquet(?) GROUP BY 1 ORDER BY 1', [str(output)]).fetchall()
                self.assertEqual(rows, [(date(2026, 12, 1), 5), (date(2026, 12, 3), 5)])
            finally:
                con.close()


if __name__ == '__main__':
    unittest.main()
