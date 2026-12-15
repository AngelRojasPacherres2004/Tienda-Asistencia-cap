import gzip
import hashlib
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'piplines'))
import conservar_stock_publicado as preserve
import publicar_corte_completo as complete
import publicar_web_local as publisher


class PreserveStockTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.cache = self.root / 'cache'
        self.release = {'id': 'old-id', 'version': '20261201T120000Z-123456abcdef',
                        'sales_cutoff': '2026-11-30', 'stock_cutoff': '2026-11-30'}

    def test_dashboard_keeps_stock_but_updates_sales(self):
        destination = self.root / 'dashboard-data'
        preserve.save_json(self.cache / 'origen.json', self.release)
        preserve.save_json(self.cache / 'dashboard-data/dashboard.json', {
            'metadata': {'salesCutoff': '2026-11-30', 'stockCutoff': '2026-11-30'},
            'stockStore': [{'units': 2676196}], 'predictiveStore': [{'value': 50}],
        })
        preserve.save_json(destination / 'dashboard.json', {
            'metadata': {'salesCutoff': '2026-12-03', 'stockCutoff': '2026-11-30'},
            'stockStore': [{'units': 746933}], 'predictiveStore': [{'value': 20}],
            'monthlyStore': [{'net': 123}],
        })
        preserve.save_json(self.cache / 'dashboard-data/dashboard-stock-products.json', {'stockProducts': ['published']})
        preserve.save_json(destination / 'dashboard-stock-products.json', {'stockProducts': ['reconstructed']})
        preserve.save_json(destination / 'dashboard-stock-price-range-2026-12.json', {'stockPriceRange': ['incorrect']})
        preserve.apply_dashboard(self.cache, destination)
        result = preserve.json_file(destination / 'dashboard.json')
        self.assertEqual(result['stockStore'], [{'units': 2676196}])
        self.assertEqual(result['monthlyStore'], [{'net': 123}])
        self.assertEqual(result['metadata']['salesCutoff'], '2026-12-03')
        self.assertEqual(result['metadata']['stockCutoff'], '2026-11-30')
        self.assertEqual(preserve.json_file(destination / 'dashboard-stock-products.json')['stockProducts'], ['published'])
        self.assertFalse((destination / 'dashboard-stock-price-range-2026-12.json').exists())

    def test_bad_download_is_rejected_and_valid_cache_is_reused(self):
        content = b'{"stockProducts":[]}'
        compressed = gzip.compress(content)
        item = {'byte_size': len(content), 'checksum_sha256': hashlib.sha256(content).hexdigest(),
                'parts': [{'path': 'published/part-1', 'bytes': len(compressed),
                           'sha256': hashlib.sha256(compressed).hexdigest(), 'encoding': 'gzip'}]}
        target = self.root / 'stock.json'
        with patch.object(preserve, 'download_object', return_value=b'bad'):
            with self.assertRaisesRegex(RuntimeError, 'incompleta'):
                preserve.download_dashboard_file('url', 'key', item, target)
        with patch.object(preserve, 'download_object', return_value=compressed) as download:
            preserve.download_dashboard_file('url', 'key', item, target)
            preserve.download_dashboard_file('url', 'key', item, target)
            self.assertEqual(download.call_count, 1)

    def test_stock_asset_selector_excludes_new_sales_files(self):
        self.assertTrue(preserve.stock_asset('dashboard-transfer-sizes.json'))
        self.assertTrue(preserve.stock_asset('dashboard-stock-price-range-2026-11.json'))
        self.assertFalse(preserve.stock_asset('dashboard-size-sales-2026-12-textil.json'))
        with self.assertRaises(RuntimeError):
            preserve.inside(self.root, '../outside')

    def test_prepares_release_with_product_detail_in_database_only(self):
        names = ['dashboard.json', 'dashboard-stock-origin.json', 'dashboard-stock-hierarchy.json',
                 'dashboard-predictive-compact.json', 'dashboard-stock-transfers.json',
                 'dashboard-transfer-sizes.json', 'dashboard-stock-sizes-textil.json', 'dashboard-stock-sizes-calzado.json']
        files, objects = [], {}
        for index, name in enumerate(names):
            value = {'metadata': {'stockCutoff': '2026-11-30'}} if name == 'dashboard.json' else {}
            raw = json.dumps(value).encode()
            block = gzip.compress(raw)
            path = f'published/part-{index}'
            objects[path] = block
            files.append({'logical_name': name, 'byte_size': len(raw), 'checksum_sha256': hashlib.sha256(raw).hexdigest(),
                          'parts': [{'path': path, 'bytes': len(block), 'sha256': hashlib.sha256(block).hexdigest(), 'encoding': 'gzip'}]})
        def read_request(_url, _key, _method, path):
            return json.dumps([{'row_count': 242199}] if 'snapshots?' in path else files).encode()
        with patch.object(preserve, 'request', side_effect=read_request), \
             patch.object(preserve, 'download_object', side_effect=lambda _u, _k, path: objects[path]):
            cache = preserve.prepare('url', 'key', self.release, self.root / 'work')
        self.assertTrue((cache / 'dashboard-data/dashboard-stock-hierarchy.json').is_file())
        self.assertFalse((cache / 'dashboard-data/dashboard-stock-products.json').exists())

    def test_portable_publisher_passes_preserve_flag_only_without_stock(self):
        for has_stock in (False, True):
            with self.subTest(stock=has_stock), \
                 patch.object(publisher, 'read_env', return_value={'SUPABASE_URL': 'url', 'SUPABASE_SECRET_KEY': 'key'}), \
                 patch.object(publisher, 'output_manifest', return_value={'stockIncluido': has_stock}), \
                 patch.object(publisher, 'get_latest_cutoff', return_value='2026-11-30'), \
                 patch.object(publisher, 'acquire_lock', return_value={'computer': 'PC'}), \
                 patch.object(publisher, 'synchronize_baseline'), patch.object(publisher, 'integrate'), \
                 patch.object(publisher, 'upload_baseline', return_value={'id': 'new'}), \
                 patch.object(publisher, 'activate_baseline'), patch.object(publisher, 'put_object'), \
                 patch.object(publisher, 'delete_object'), patch.object(publisher, 'STATE_FILE', self.root / 'state.json'), \
                 patch.object(publisher.subprocess, 'run') as run:
                run.return_value.returncode = 0
                publisher.publish('202612', '2026-12-03')
                self.assertEqual('--conservar-stock-publicado' in run.call_args.args[0], not has_stock)

    def test_complete_publication_preserves_stock_without_report_generation(self):
        root = self.root
        c2 = root / 'capa2'
        c2.mkdir()
        for name in complete.MODEL_FACTS:
            (c2 / name).write_bytes(b'fixture')
        (root / 'node_modules/@supabase/supabase-js').mkdir(parents=True)
        coverage = c2 / 'Reporte_Cobertura.json'
        preserve.save_json(coverage, {'selectedCutoff': '2026-12-03'})
        dashboard = root / 'dashboard-data/dashboard.json'
        preserve.save_json(dashboard, {'metadata': {'generatedAt': '2026-12-07T10:00:00Z',
                                                  'salesCutoff': '2026-12-03', 'stockCutoff': '2026-11-30'}})
        commands = []

        def execute(command, **_kwargs):
            self.assertNotIn('import-dashboard-stock-rest.mjs', ' '.join(command))
            commands.append(command)

        current_release = {**self.release, 'sales_cutoff': '2026-12-03'}
        with patch.object(sys, 'argv', ['publish', '--app-root', str(root), '--conservar-stock-publicado']), \
             patch.object(complete, 'PROJECT_ROOT', root), patch.object(complete, 'COBERTURA', coverage), \
             patch.object(complete, 'DATOS_WEB', dashboard), patch.object(complete, 'validar'), \
             patch.object(complete, 'app_environment', return_value={'SUPABASE_URL': 'url', 'SUPABASE_SECRET_KEY': 'key'}), \
             patch.object(complete, 'published_release', side_effect=[self.release, current_release]), \
             patch.object(complete.shutil, 'which', return_value='node'), \
             patch.object(complete, 'run', side_effect=execute), \
             patch.object(preserve, 'prepare', return_value=self.cache), \
             patch.object(preserve, 'apply_dashboard') as keep_dashboard:
            self.assertEqual(complete.main(), 0)
            keep_dashboard.assert_called_once_with(self.cache, dashboard.parent)
        self.assertTrue(any('publicar_supabase.py' in ' '.join(command) for command in commands))
        self.assertFalse(any('annual-reports' in ' '.join(command) for command in commands))

    def test_complete_publication_imports_new_stock_without_report_generation(self):
        root = self.root
        c2 = root / 'capa2'
        c2.mkdir()
        for name in complete.MODEL_FACTS:
            (c2 / name).write_bytes(b'fixture')
        (root / 'node_modules/@supabase/supabase-js').mkdir(parents=True)
        coverage = c2 / 'Reporte_Cobertura.json'
        preserve.save_json(coverage, {'selectedCutoff': '2026-11-30'})
        dashboard = root / 'dashboard-data/dashboard.json'
        preserve.save_json(dashboard, {'metadata': {'generatedAt': '2026-12-01T10:00:00Z', 'stockCutoff': '2026-11-30'}})
        commands = []
        with patch.object(sys, 'argv', ['publish', '--app-root', str(root)]), \
             patch.object(complete, 'PROJECT_ROOT', root), patch.object(complete, 'COBERTURA', coverage), \
             patch.object(complete, 'DATOS_WEB', dashboard), patch.object(complete, 'validar'), \
             patch.object(complete, 'app_environment', return_value={'SUPABASE_URL': 'url', 'SUPABASE_SECRET_KEY': 'key'}), \
             patch.object(complete, 'published_release', return_value=self.release), \
             patch.object(complete.shutil, 'which', return_value='node'), \
             patch.object(complete, 'run', side_effect=lambda command, **kw: commands.append(Path(command[1]).name)), \
             patch.object(preserve, 'prepare') as prepare:
            self.assertEqual(complete.main(), 0)
        prepare.assert_not_called()
        self.assertEqual(commands, ['import-dashboard-stock-rest.mjs', 'publicar_supabase.py'])


if __name__ == '__main__':
    unittest.main()
