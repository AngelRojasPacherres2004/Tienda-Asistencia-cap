import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

import duckdb
from openpyxl import Workbook

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'piplines'))
import _base_ingresos as income
import _base_transferencias as transfers
from operacion_mensual import limpiar_pies_rms


class AlignedHeadersTest(unittest.TestCase):
    def test_transfer_date_beyond_old_column_limit_and_serie_are_preserved(self):
        headers = ['F.CREACION', 'ESTADO', 'SERIE Y NRO GUIA', 'TDA ORIGEN', 'TDA\nDESTINO',
                   'CODIGO NISSEI', 'PROVEEDOR', 'LOTE', 'DEP', 'LINEA', 'SUB LINEA', 'MARCA',
                   'MODELO', 'DESCRIPCION', 'SERIE', 'CANT', 'PRECIO SUGERIDO', 'TOTAL',
                   'ESTADO', 'MES', 'AÑO', 'FECHA']
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'TRANSFERENCIAS2026.xlsx'
            wb = Workbook()
            ws = wb.active
            ws.append(headers)
            ws.append(['46383'] * len(headers))
            wb.save(path)
            sheet, last, count, final = transfers.obtener_hojas_desde_xlsx(path)[0]
            self.assertEqual((count, final), (22, 'V'))
            detected, names = transfers.detectar_encabezado(None, path, sheet, count)
            self.assertTrue(detected)
            values = ['value' + str(i) for i in range(count)]
            row = transfers.HojaExcel(path, sheet, last, True, 2026, datetime(2026, 12, 28),
                                     tuple(names), final)
            result = self.select_row(transfers, row, values)
            self.assertEqual(result['FECHA'], 'value21')
            self.assertEqual(result['F.CREACION'], 'value0')
            self.assertEqual(result['MODELO CODIGO'], 'value14')
            self.assertEqual(result['CANT'], 'value15')
            self.assertEqual(result['TOTAL'], 'value17')
            self.assertEqual(result['ESTADO'], 'value1')

    def select_row(self, module, row, values):
        literals = ', '.join("'" + v.replace("'", "''") + "'" for v in values)
        with patch.object(module, 'consulta_read_xlsx', return_value=f'(SELECT * FROM (VALUES ({literals})))'):
            sql = module.construir_select_hoja(None, row, datetime(2026, 12, 28))
        con = duckdb.connect()
        try:
            cursor = con.execute(sql)
            return dict(zip([c[0] for c in cursor.description], cursor.fetchone()))
        finally:
            con.close()

    def test_income_aligned_header_preserves_rubro_description_and_serie(self):
        headers = ('FECHA \nINGRESO', 'TIENDA', 'CODIGO NISSEI', 'PROVEEDOR', 'LOTE\n',
                   'RUBRO', 'LINEA', 'SUB LINEA', 'MARCA', 'MODELO', 'DESCRIPCION', 'SERIE',
                   'CANTIDAD RECIBIDA', 'PRECIO SUGERIDO', 'TOTAL', 'ESTADO', 'MES', 'AÑO',
                   'PERSONAL', 'DAM COMP', 'DAM')
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'INGRESO2026.xlsx'
            wb = Workbook()
            ws = wb.active
            ws.append(['REPORTE RMS'])
            ws.append(headers)
            ws.append(['46383', 'PU', '00123', 'PROVEEDOR'] + ['value' + str(i) for i in range(4, 21)])
            wb.save(path)
            row = income.inspeccionar_fuentes(None, [path])[0]
            self.assertEqual(row.rango_datos, 'A3:U3')
            result = self.select_row(income, row, ['value' + str(i) for i in range(21)])
            for name, index in [('TIENDA', 1), ('CODIGO NISSEI', 2), ('RUBRO', 5),
                                ('MODELO', 9), ('DESCRIPCION', 10), ('MODELO CODIGO', 11),
                                ('CANTIDAD RECIBIDA', 12), ('TOTAL', 14), ('PERSONAL', 18)]:
                self.assertEqual(result[name], 'value' + str(index))
            self.assertIsNone(result['DEP'])
            for rubro, expected in [('CALZADO', '2'), ('TEXTIL', '1'), ('TECNOLOGÍA', '23'),
                                    ('CAMPING', '7'), ('HOGAR', '6'), ('DESCONOCIDO', None)]:
                values = ['value' + str(i) for i in range(21)]
                values[5] = rubro
                with self.subTest(rubro=rubro):
                    self.assertEqual(self.select_row(income, row, values)['DEP'], expected)

    def test_income_known_summary_excluded_but_actual_missing_date_retained(self):
        with tempfile.TemporaryDirectory() as directory:
            raw, clean = [Path(directory) / name for name in ['raw.parquet', 'clean.parquet']]
            con = duckdb.connect()
            try:
                con.execute('CREATE TABLE rows ("FECHA INGRESO" VARCHAR, "TIENDA" VARCHAR, '
                            '"CODIGO NISSEI" VARCHAR, "MODELO" VARCHAR, "DESCRIPCION" VARCHAR)')
                con.execute("INSERT INTO rows VALUES (NULL,NULL,NULL,NULL,'Totales:'),"
                            "(NULL,'ALIPIO','00123',NULL,'Producto real')")
                con.execute('COPY rows TO ? (FORMAT PARQUET)', [str(raw)])
            finally:
                con.close()
            self.assertEqual(limpiar_pies_rms(raw, clean, 'ingresos')['publishedRows'], 1)

    def test_transfer_summary_and_page_in_creation_column_are_excluded(self):
        columns = ['FECHA', 'F.CREACION', 'SERIE Y NRO GUIA', 'TDA ORIGEN',
                   'TDA DESTINO', 'CODIGO NISSEI', 'DESCRIPCION']
        with tempfile.TemporaryDirectory() as directory:
            raw, clean = [Path(directory) / name for name in ['raw.parquet', 'clean.parquet']]
            con = duckdb.connect()
            try:
                con.execute('CREATE TABLE rows (' + ','.join('"'+c+'" VARCHAR' for c in columns) + ')')
                con.executemany('INSERT INTO rows VALUES (?,?,?,?,?,?,?)', [
                    ['46383', '46383', 'T001-01', 'CD', 'ALIPIO', '00123', 'Producto'],
                    [None, 'VARIOS', None, None, None, None, 'Totals:'],
                    [None, 'Página -1 de 1', None, None, None, None, None],
                    [None, 'VARIOS', 'T001-02', 'CD', 'ALIPIO', '00124', 'Producto real'],
                ])
                con.execute('COPY rows TO ? (FORMAT PARQUET)', [str(raw)])
            finally:
                con.close()
            result = limpiar_pies_rms(raw, clean, 'transferencias')
            self.assertEqual(result['publishedRows'], 2)
            self.assertEqual(result['discardedReportFooters'], 2)


if __name__ == '__main__':
    unittest.main()
