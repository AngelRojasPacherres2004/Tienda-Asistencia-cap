import json
import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'piplines'))
import corte_comercial_automatico as cutoff


class SparseMovementsTest(unittest.TestCase):
    def validate(self, income='2026-12-10', transfers='2026-12-26', sales='2026-12-27'):
        with tempfile.TemporaryDirectory() as directory:
            coverage = Path(directory) / 'coverage.json'
            web = Path(directory) / 'dashboard.json'
            coverage.write_text(json.dumps({'selectedCutoff': '2026-12-27', 'sources': [
                {'source': 'Ventas', 'dataThrough': sales},
                {'source': 'Ingresos', 'dataThrough': income, 'status': 'warning'},
                {'source': 'Transferencias', 'dataThrough': transfers, 'status': 'ok'},
                {'source': 'Stock', 'dataThrough': '2026-12-27'},
            ]}), encoding='utf-8')
            web.write_text(json.dumps({'metadata': {'selectedCutoff': '2026-12-27',
                                                    'stockCutoff': '2026-12-27'}}), encoding='utf-8')
            with patch.object(cutoff, 'COBERTURA', coverage), patch.object(cutoff, 'DATOS_WEB', web):
                cutoff.validar(date(2026, 12, 27))

    def test_sparse_movements_warn_without_blocking(self):
        self.validate()

    def test_missing_movements_still_block(self):
        for kwargs in ({'income': None}, {'transfers': None}):
            with self.subTest(kwargs=kwargs), self.assertRaises(RuntimeError):
                self.validate(**kwargs)

    def test_invalid_and_future_dates_still_block(self):
        for value in ('incorrecta', '2026-12-28'):
            with self.subTest(value=value), self.assertRaises(RuntimeError):
                self.validate(income=value)

    def test_sales_must_still_reach_cutoff(self):
        with self.assertRaises(RuntimeError):
            self.validate(sales='2026-12-26')


if __name__ == '__main__':
    unittest.main()
