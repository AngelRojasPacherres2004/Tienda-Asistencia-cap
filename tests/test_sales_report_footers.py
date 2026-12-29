import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path

import duckdb

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'piplines'))
from _base_ventas import COLUMNAS_VENTAS
from operacion_mensual import limpiar_pies_rms, validar_corte_parquet


class SalesReportFooterTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.raw = Path(self.temporary.name) / 'raw.parquet'
        self.clean = Path(self.temporary.name) / 'Ventas.parquet'

    def write_rows(self, rows):
        con = duckdb.connect()
        try:
            schema = ', '.join('"' + name + '" VARCHAR' for name in COLUMNAS_VENTAS)
            con.execute('CREATE TABLE detail (' + schema + ')')
            con.executemany('INSERT INTO detail VALUES (' + ','.join('?' for _ in COLUMNAS_VENTAS) + ')',
                            [[row.get(name) for name in COLUMNAS_VENTAS] for row in rows])
            con.execute('COPY detail TO ? (FORMAT PARQUET)', [str(self.raw)])
        finally:
            con.close()

    def sale(self, value):
        return {'FECHA Y HORA VENTA': value, 'TIENDA': 'ALIPIO', 'CODIGO NISSEI': '00123',
                'PROVEEDOR': 'PROVEEDOR', 'NRO VTA': '42', 'CANT': '1', 'TOTAL VENTA': '25'}

    def test_unlabelled_rms_totals_and_page_are_excluded_without_losing_sales(self):
        self.write_rows([
            self.sale('2026-12-01 09:14:01'), self.sale('46383.9214699074'),
            {'FECHA Y HORA VENTA': '189590', 'TIENDA': '7648075.81214',
             'CODIGO NISSEI': '6525442.26531', 'PROVEEDOR': '6324271.67113'},
            {'FECHA Y HORA VENTA': 'Página -1 de 1'},
        ])
        result = limpiar_pies_rms(self.raw, self.clean, 'ventas')
        self.assertEqual(result, {'sourceRows': 4, 'publishedRows': 2, 'discardedReportFooters': 2})
        dates = validar_corte_parquet(self.clean, 'ventas', date(2026, 12, 27))
        self.assertEqual(dates['minDate'], '2026-12-01')
        self.assertEqual(dates['maxDate'], '2026-12-27')
        con = duckdb.connect()
        try:
            self.assertEqual(con.execute('SELECT sum(cast("TOTAL VENTA" AS DOUBLE)) FROM read_parquet(?)',
                                         [str(self.clean)]).fetchone()[0], 50)
        finally:
            con.close()

    def test_invalid_actual_sale_is_preserved_and_rejected(self):
        bad = self.sale('189590')
        bad.update({'TIENDA': '10', 'CODIGO NISSEI': '20', 'PROVEEDOR': '30'})
        self.write_rows([self.sale('2026-12-27'), bad])
        self.assertEqual(limpiar_pies_rms(self.raw, self.clean, 'ventas')['publishedRows'], 2)
        with self.assertRaisesRegex(ValueError, '1 fecha'):
            validar_corte_parquet(self.clean, 'ventas', date(2026, 12, 27))

    def test_unknown_or_blank_dates_are_not_silently_removed_as_footers(self):
        self.write_rows([self.sale('2026-12-27'), self.sale('fecha incorrecta'), self.sale(None)])
        self.assertEqual(limpiar_pies_rms(self.raw, self.clean, 'ventas')['publishedRows'], 3)
        with self.assertRaisesRegex(ValueError, 'fecha'):
            validar_corte_parquet(self.clean, 'ventas', date(2026, 12, 27))

    def test_blank_date_in_actual_sale_blocks_publication(self):
        self.write_rows([self.sale('2026-12-27'), self.sale(None)])
        limpiar_pies_rms(self.raw, self.clean, 'ventas')
        with self.assertRaisesRegex(ValueError, '1 fecha'):
            validar_corte_parquet(self.clean, 'ventas', date(2026, 12, 27))


if __name__ == '__main__':
    unittest.main()
