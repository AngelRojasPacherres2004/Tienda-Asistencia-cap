import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'piplines'))
import publicar_reportes_directo as directo


class DirectPublicationTest(unittest.TestCase):
    def test_stock_conflict_is_not_hidden_by_generic_publication_failure(self):
        message = directo.explicar_error(['Error: El stock del 2026-11-30 ya esta publicado con 242199 filas, pero el recalculo contiene 161930 filas.',
                                         'ERROR DE PUBLICACION: La publicacion web fallo; el dashboard anterior sigue activo.'])
        self.assertIn('2026-11-30', message)
        self.assertIn('242199', message)
        self.assertIn('161930', message)

    def test_memory_error_is_shown_instead_of_generic_failure(self):
        message = directo.explicar_error(['Out of Memory Error: Allocation failure',
                                          'ERROR DE PUBLICACION: La actualizacion de Capa 2 fallo.'])
        self.assertIn('memoria disponible', message)
        self.assertIn('RAM', message)

    def test_new_pc_defaults_limit_memory_and_parallel_work(self):
        import os
        with patch.dict(os.environ, {}, clear=True):
            environment = directo.entorno_proceso()
        self.assertEqual(environment['ETL_DUCKDB_THREADS'], '1')
        self.assertEqual(environment['ETL_DUCKDB_MEMORY_LIMIT'], '1GB')
        self.assertEqual(environment['ETL_PIPELINE_PARALLELISM'], '1')

    def test_parallel_stages_respect_explicit_thread_cap(self):
        import os
        import ejecutar_todo
        with patch.dict(os.environ, {'ETL_DUCKDB_THREADS': '1'}), patch.object(os, 'cpu_count', return_value=16):
            self.assertEqual(ejecutar_todo._entorno_paralelo(1)['ETL_DUCKDB_THREADS'], '1')

    def test_income_dates_explained_in_popup(self):
        message = directo.explicar_error(['ERROR: Ingresos.parquet no coincide con el corte 2026-12-03: contiene 12 despues del 2026-12-03 (rango detectado 2026-12-01 a 2026-12-04).'])
        self.assertIn('Excel de Ingresos', message)
        self.assertIn('03/12/2026', message)
        self.assertIn('04/12/2026', message)
        self.assertIn('posteriores', message)

    def test_short_sales_report_explained_in_popup(self):
        message = directo.explicar_error(['ERROR DE PUBLICACION: Ventas.parquet no coincide con 2026-12-04: rango 2026-12-01 a 2026-12-03; fuera del periodo=0'])
        self.assertIn('Ventas termina antes', message)
        self.assertIn('04/12/2026', message)

    def test_real_error_is_not_hidden_by_subprocess_command(self):
        message = directo.explicar_error(['ERROR: Falta el respaldo remoto.', "ERROR: Command '['python']' returned non-zero exit status 1."])
        self.assertIn('Falta el respaldo remoto', message)
        self.assertNotIn('Command', message)

    def test_short_sales_is_rejected_during_conversion_validation(self):
        import duckdb
        from datetime import date
        from operacion_mensual import validar_corte_parquet
        path = self.folder / 'Ventas.parquet'
        con = duckdb.connect()
        try:
            con.execute('CREATE TABLE rows ("FECHA Y HORA VENTA" VARCHAR)')
            con.execute("INSERT INTO rows VALUES ('2026-12-01'), ('2026-12-03')")
            con.execute('COPY rows TO ? (FORMAT PARQUET)', [str(path)])
        finally:
            con.close()
        with self.assertRaisesRegex(ValueError, 'Ventas termina antes'):
            validar_corte_parquet(path, 'ventas', date(2026, 12, 4))
        self.assertEqual(validar_corte_parquet(path, 'ventas', date(2026, 12, 3))['maxDate'], '2026-12-03')

    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.folder = Path(self.temporary.name)
        for name in ('VENTA reporte.xlsx', 'INGRESO.xlsx', 'TRANSFERENCIA.xlsx'):
            (self.folder / name).write_bytes(b'original')

    def test_converts_before_publishing_without_uploading_intake(self):
        commands = []

        def run(command, **kwargs):
            commands.append(command)
            if len(commands) == 1:
                staged = Path(kwargs['env']['DASHBOARD_ENTRADA_ROOT']) / '202601'
                self.assertEqual((staged / 'VENTAS.xlsx').read_bytes(), b'original')
                self.assertTrue((staged / 'TRANSFERENCIAS.xlsx').is_file())
            return subprocess.CompletedProcess(command, 0)

        with patch('publicar_web_local.read_env'), \
             patch.object(directo.shutil, 'disk_usage', return_value=type('Disk', (), {'free': 10 * 1024 ** 3})()), \
             patch.object(directo.subprocess, 'run', side_effect=run):
            directo.publicar_carpeta(self.folder, '2026-01-15')
        self.assertEqual(len(commands), 2)
        self.assertTrue(commands[0][1].endswith('operacion_mensual.py'))
        self.assertTrue(commands[1][1].endswith('publicar_web_local.py'))
        self.assertEqual((self.folder / 'VENTA reporte.xlsx').read_bytes(), b'original')

    def test_conversion_failure_never_starts_publication(self):
        with patch('publicar_web_local.read_env'), \
             patch.object(directo.shutil, 'disk_usage', return_value=type('Disk', (), {'free': 10 * 1024 ** 3})()), \
             patch.object(directo.subprocess, 'run', side_effect=subprocess.CalledProcessError(1, 'convert')) as run:
            with self.assertRaises(subprocess.CalledProcessError):
                directo.publicar_carpeta(self.folder, '2026-01-15')
            self.assertEqual(run.call_count, 1)

    def test_month_end_requires_stock_before_starting_work(self):
        with patch.object(directo.subprocess, 'run') as run:
            with self.assertRaisesRegex(ValueError, 'STOCK'):
                directo.publicar_carpeta(self.folder, '2026-01-31')
            run.assert_not_called()

    def test_missing_source_never_starts_work(self):
        (self.folder / 'INGRESO.xlsx').unlink()
        with patch.object(directo.subprocess, 'run') as run:
            with self.assertRaises(FileNotFoundError):
                directo.publicar_carpeta(self.folder, '2026-01-15')
            run.assert_not_called()

    def test_individual_files_do_not_depend_on_names(self):
        files = {}
        for index, source in enumerate(('ventas', 'ingresos', 'transferencias')):
            path = self.folder / f'reporte {index}.xlsx'
            path.write_bytes(b'original')
            files[source] = path
        self.assertEqual(directo.validar_seleccion(files, '2026-01-15').isoformat(), '2026-01-15')

    def test_daily_cut_accepts_current_stock_with_other_reports(self):
        files = {}
        for source in ('ventas', 'ingresos', 'transferencias', 'stock'):
            path = self.folder / f'{source}.xlsx'
            path.write_bytes(b'original')
            files[source] = path
        self.assertEqual(directo.validar_seleccion(files, '2026-12-03').isoformat(), '2026-12-03')

    def test_same_file_cannot_fill_multiple_reports(self):
        path = self.folder / 'INGRESO.xlsx'
        with self.assertRaisesRegex(ValueError, 'mismo archivo'):
            directo.validar_seleccion(dict.fromkeys(('ventas', 'ingresos', 'transferencias'), path), '2026-01-15')


if __name__ == '__main__':
    unittest.main()
