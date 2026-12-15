import hashlib
import sys
import tempfile
import unittest
from types import SimpleNamespace
from pathlib import Path
from unittest.mock import patch

import duckdb

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'piplines'))
import procesar_cola_comercial as worker


def parquet(path, column, values):
    con = duckdb.connect()
    try:
        con.execute(f'CREATE TABLE rows ("{column}" VARCHAR, cantidad INTEGER)')
        con.executemany('INSERT INTO rows VALUES (?, ?)', values)
        con.execute('COPY rows TO ? (FORMAT PARQUET)', [str(path)])
    finally:
        con.close()


class CommercialIntakeTest(unittest.TestCase):
    def test_failed_batch_at_published_cutoff_can_complete_baseline(self):
        import json
        batch = {'id': 'partial', 'cutoff': '2026-11-30', 'receivedAt': '2026-12-04', 'status': 'queued'}
        with patch.object(worker, 'list_objects', return_value=[{'name': 'partial.json'}]), \
             patch.object(worker, 'download_object', return_value=json.dumps(batch).encode()), \
             patch.object(worker, 'read_status', return_value={'state': 'failed'}), \
             patch.object(worker, 'write_status') as write:
            rows = worker.pending_batches('url', 'key', '2026-11-30', mark_obsolete=False, include_failed=True)
            self.assertTrue(rows[0]['resumePublished'])
            write.assert_not_called()

    @patch.object(worker.shutil, 'disk_usage', return_value=SimpleNamespace(free=10 * 1024 ** 3))
    def test_recovery_does_not_reimport_or_rebuild_the_dashboard(self, _disk):
        import publicar_web_local as publisher
        with patch.object(publisher, 'acquire_lock', return_value={'computer': 'pc'}), \
             patch.object(worker, 'latest_published_cutoff', return_value='2026-11-30'), \
             patch.object(worker, '_complete_published_dashboard') as complete, \
             patch.object(worker, '_integrate_and_publish_locked') as integrate, \
             patch.object(publisher, 'synchronize_baseline') as synchronize, \
             patch.object(publisher, 'delete_object'):
            worker.integrate_and_publish('url', 'key', {'id': 'partial', 'cutoff': '2026-11-30', 'resumePublished': True})
            complete.assert_called_once()
            integrate.assert_not_called()
            synchronize.assert_not_called()

    def test_failed_publication_restores_local_data_without_activating_remote_history(self):
        import publicar_web_local as publisher
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            c1 = root / 'capa1'
            c1.mkdir()
            target = c1 / 'Fact_Ventas.parquet'
            target.write_bytes(b'old-history')
            incoming = root / 'Ventas.parquet'
            incoming.write_bytes(b'new-data')
            def stage(_old, _new, _source, _cutoff, destination):
                destination.write_bytes(b'merged-history')
            with patch.object(worker, 'WORK_DIR', root / 'work'), \
                 patch.object(worker, 'CAPA1_DIR', c1), \
                 patch.object(worker, 'download_files', return_value={'ventas': incoming}), \
                 patch.object(worker, 'verify_baseline'), \
                 patch.object(worker, 'stage_merge', side_effect=stage), \
                 patch.object(worker, 'run', side_effect=[None, RuntimeError('publicacion fallida')]), \
                 patch.object(publisher, 'upload_baseline', return_value={'id': 'new-base'}), \
                 patch.object(publisher, 'activate_baseline') as activate:
                with self.assertRaisesRegex(RuntimeError, 'publicacion fallida'):
                    worker._integrate_and_publish_locked('url', 'key', {'id': 'batch', 'cutoff': '2026-11-30'}, {'computer': 'pc'})
                self.assertEqual(target.read_bytes(), b'old-history')
                activate.assert_not_called()

    def test_consulting_pending_batches_does_not_write_statuses(self):
        import json
        batch = {'id': 'old', 'cutoff': '2026-11-09', 'receivedAt': '2026-11-10', 'status': 'queued'}
        with patch.object(worker, 'list_objects', return_value=[{'name': 'old.json'}]), \
             patch.object(worker, 'download_object', return_value=json.dumps(batch).encode()), \
             patch.object(worker, 'read_status', return_value=None), \
             patch.object(worker, 'write_status') as write:
            self.assertEqual(worker.pending_batches('url', 'key', '2026-11-30', mark_obsolete=False), [])
            write.assert_not_called()

    def test_missing_worker_status_is_pending_even_with_storage_400_nosuchkey(self):
        with patch.object(worker, 'download_object', side_effect=worker.StorageError(400, 'NoSuchKey')):
            self.assertIsNone(worker.read_status('url', 'key', 'batch'))

    def test_selected_batch_failure_is_reported_to_the_desktop_program(self):
        batch = {'id': 'new', 'cutoff': '2026-11-30'}
        with patch.object(worker, 'latest_published_cutoff', return_value='2026-11-09'), \
             patch.object(worker, 'pending_batches', return_value=[batch]), \
             patch.object(worker, 'claim_batch', return_value=True), \
             patch.object(worker, 'integrate_and_publish', side_effect=RuntimeError('fallo de prueba')), \
             patch.object(worker, 'write_status') as status, \
             patch.object(worker, 'remove_object') as remove:
            with self.assertRaisesRegex(RuntimeError, 'fallo de prueba'):
                worker.process_once({'SUPABASE_URL': 'url', 'SUPABASE_SECRET_KEY': 'key'}, 'pc', batch_id='new', raise_on_error=True)
            self.assertEqual(status.call_args.args[3], 'failed')
            remove.assert_called_once()

    @patch.object(worker.shutil, 'disk_usage', return_value=SimpleNamespace(free=10 * 1024 ** 3))
    def test_publication_synchronizes_history_under_global_lock(self, _disk):
        import publicar_web_local as publisher
        events = []
        with patch.object(publisher, 'acquire_lock', side_effect=lambda *a: events.append('lock') or {'computer': 'pc'}), \
             patch.object(worker, 'latest_published_cutoff', return_value='2026-11-09'), \
             patch.object(publisher, 'synchronize_baseline', side_effect=lambda *a: events.append('sync')), \
             patch.object(worker, '_integrate_and_publish_locked', side_effect=lambda *a: events.append('publish')), \
             patch.object(publisher, 'delete_object', side_effect=lambda *a: events.append('unlock')):
            worker.integrate_and_publish('url', 'key', {'id': 'new', 'cutoff': '2026-11-30'})
        self.assertEqual(events, ['lock', 'sync', 'publish', 'unlock'])

    @patch.object(worker.shutil, 'disk_usage', return_value=SimpleNamespace(free=10 * 1024 ** 3))
    def test_global_lock_is_released_when_synchronization_fails(self, _disk):
        import publicar_web_local as publisher
        with patch.object(publisher, 'acquire_lock', return_value={'computer': 'pc'}), \
             patch.object(worker, 'latest_published_cutoff', return_value='2026-11-09'), \
             patch.object(publisher, 'synchronize_baseline', side_effect=RuntimeError('sin espacio')), \
             patch.object(worker, '_integrate_and_publish_locked') as publish, \
             patch.object(publisher, 'delete_object') as unlock:
            with self.assertRaisesRegex(RuntimeError, 'sin espacio'):
                worker.integrate_and_publish('url', 'key', {'id': 'new', 'cutoff': '2026-11-30'})
            publish.assert_not_called()
            unlock.assert_called_once()

    def test_low_disk_space_is_reported_before_acquiring_publication_lock(self):
        import publicar_web_local as publisher
        with patch.object(worker.shutil, 'disk_usage', return_value=SimpleNamespace(free=2 * 1024 ** 3)), \
             patch.object(publisher, 'acquire_lock') as lock:
            with self.assertRaisesRegex(RuntimeError, 'Espacio insuficiente'):
                worker.integrate_and_publish('url', 'key', {'id': 'new', 'cutoff': '2026-11-30'})
            lock.assert_not_called()

    def test_subprocess_failure_includes_cause_and_writes_log(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(worker, 'WORK_DIR', Path(tmp)):
            process = unittest.mock.MagicMock()
            process.__enter__.return_value = process
            process.stdout = iter(['ERROR: espacio insuficiente\n'])
            process.wait.return_value = 1
            with patch.object(worker.subprocess, 'Popen', return_value=process):
                with self.assertRaisesRegex(RuntimeError, 'espacio insuficiente'):
                    worker.run(['python', 'ejecutar_todo.py'])
            logs = list((Path(tmp) / 'logs_publicacion').glob('*.log'))
            self.assertEqual(len(logs), 1)
            self.assertIn('espacio insuficiente', logs[0].read_text(encoding='utf-8'))

    def test_stock_replaces_same_day_and_keeps_other_snapshots(self):
        with tempfile.TemporaryDirectory() as tmp:
            old, new, out = [Path(tmp) / f'{name}.parquet' for name in ('old', 'new', 'out')]
            parquet(old, 'fecha_corte', [('2026-10-31', 10), ('2026-11-05', 15), ('2026-11-12', 20)])
            parquet(new, 'fecha_corte', [('2026-11-12', 25)])
            worker.stage_merge(old, new, 'stock', '2026-11-12', out)
            con = duckdb.connect()
            try:
                self.assertEqual(con.execute('SELECT * FROM read_parquet(?) ORDER BY 1', [str(out)]).fetchall(),
                                 [('2026-10-31', 10), ('2026-11-05', 15), ('2026-11-12', 25)])
            finally:
                con.close()

    def test_wrong_stock_cutoff_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            old, new, out = [Path(tmp) / f'{name}.parquet' for name in ('old', 'new', 'out')]
            parquet(old, 'fecha_corte', [('2026-10-31', 10)])
            parquet(new, 'fecha_corte', [('2026-11-11', 25)])
            with self.assertRaises(RuntimeError):
                worker.stage_merge(old, new, 'stock', '2026-11-12', out)
            self.assertFalse(out.exists())

    def test_monthly_accumulation_replaces_previous_rows_without_duplicates(self):
        with tempfile.TemporaryDirectory() as tmp:
            old, new, out = [Path(tmp) / f'{name}.parquet' for name in ('old', 'new', 'out')]
            parquet(old, 'FECHA Y HORA VENTA', [('2026-10-31', 1), ('2026-11-12', 2)])
            parquet(new, 'FECHA Y HORA VENTA', [('2026-11-12', 3), ('2026-11-30', 4)])
            worker.stage_merge(old, new, 'ventas', '2026-11-30', out)
            con = duckdb.connect()
            try:
                self.assertEqual(con.execute('SELECT cantidad FROM read_parquet(?) ORDER BY 1', [str(out)]).fetchall(), [(1,), (3,), (4,)])
            finally:
                con.close()

    def test_later_or_unrecognized_movement_dates_are_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            old, new, out = [Path(tmp) / f'{name}.parquet' for name in ('old', 'new', 'out')]
            parquet(old, 'FECHA INGRESO', [('2026-10-31', 1)])
            parquet(new, 'FECHA INGRESO', [('2026-11-12', 3), ('2026-11-13', 4), ('error', 2)])
            with self.assertRaises(RuntimeError):
                worker.stage_merge(old, new, 'ingresos', '2026-11-12', out)
            self.assertFalse(out.exists())

    def test_download_converts_excel_and_checks_its_integrity(self):
        import io
        import zipfile
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, 'w') as archive:
            archive.writestr('xl/workbook.xml', '<workbook/>')
        payload = buffer.getvalue()
        files = [{'source': source, 'fileName': f'{source} NOV.xlsx', 'parts': ['part'],
                  'fileSize': len(payload), 'sha256': hashlib.sha256(payload).hexdigest(),
                  'stockCutoffConfirmed': True} for source in worker.SOURCE_FILES]
        with tempfile.TemporaryDirectory() as tmp, \
             patch.object(worker, 'download_object', return_value=payload), \
             patch('convertir_excel_parquet.convertir', side_effect=lambda path, source, cutoff, destination: destination / worker.SOURCE_FILES[source][0]) as convert:
            result = worker.download_files('url', 'key', {'cutoff': '2026-11-12', 'files': files}, Path(tmp))
            self.assertEqual(set(result), set(worker.SOURCE_FILES))
            self.assertEqual(convert.call_count, 4)
            files[0]['sha256'] = '0' * 64
            with self.assertRaisesRegex(RuntimeError, 'integridad'):
                worker.download_files('url', 'key', {'cutoff': '2026-11-12', 'files': files}, Path(tmp))


if __name__ == '__main__':
    unittest.main()
