import sys
import unittest
from datetime import date
from pathlib import Path

import duckdb

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'piplines'))
from transfer_size_data import transfer_size_data


class TransferSizeDataTest(unittest.TestCase):
    def setUp(self):
        self.con = duckdb.connect()
        self.con.execute('''CREATE TABLE stock(tienda_id VARCHAR, serie VARCHAR,
            codigo_nissei VARCHAR, descripcion VARCHAR, marca VARCHAR, linea VARCHAR,
            rubro VARCHAR, cantidad DOUBLE, estado_grupo VARCHAR)''')
        self.con.execute("""INSERT INTO stock VALUES
            ('A','VN000EE3W00','00000000000004','Shoe','VANS','CABALLERO','CALZADO',4,'BUENO'),
            ('A','VN000EE3W00','00000000000005','Shoe','VANS','CABALLERO','CALZADO',8,'BUENO'),
            ('A','VN000EE3W00','11111111111005','Shoe','VANS','CABALLERO','CALZADO',2,'MERMA'),
            ('A','S/C','00000000000006','Invalid','VANS','CABALLERO','CALZADO',99,'BUENO')""")
        self.con.execute('''CREATE TABLE sales(tienda_id VARCHAR, serie VARCHAR,
            codigo_nissei VARCHAR, descripcion VARCHAR, marca VARCHAR, linea VARCHAR,
            rubro VARCHAR, cantidad DOUBLE, total_venta DOUBLE, fecha_venta DATE)''')
        self.con.execute("""INSERT INTO sales VALUES
            ('A','VN000EE3W00','00000000000004','Shoe','VANS','CABALLERO','CALZADO',3,100,'2026-10-31'),
            ('A','VN000EE3W00','00000000000005','Shoe','VANS','CABALLERO','CALZADO',7,100,'2026-10-31'),
            ('B','VN000EE3W00','00000000000005','Shoe','VANS','CABALLERO','CALZADO',9,100,'2026-10-31'),
            ('A','VN000EE3W00','00000000000005','Shoe','VANS','CABALLERO','CALZADO',99,100,'2026-01-01'),
            ('A','VN000EE3W00','00000000000005','Shoe','VANS','CABALLERO','CALZADO',-1,-100,'2026-10-31')""")

    def tearDown(self):
        self.con.close()

    def build(self, source='sales', bridge=None):
        data = transfer_size_data(self.con, 'stock', source, date(2026, 11, 1), date(2026, 10, 31), bridge)
        return {(row['storeId'], row['size']): row for row in data['rows']}

    def test_keeps_sizes_separate_and_excludes_unsellable_stock_from_coverage(self):
        rows = self.build()
        self.assertEqual(len(rows), 3)
        self.assertEqual(rows['A', '004']['stockUnits'], 4)
        self.assertEqual(rows['A', '004']['units90'], 3)
        self.assertEqual(rows['A', '005']['stockUnits'], 10)
        self.assertEqual(rows['A', '005']['goodUnits'], 8)
        self.assertEqual(rows['A', '005']['mermaStockUnits'], 2)
        self.assertEqual(rows['A', '005']['desmedroStockUnits'], 0)
        self.assertEqual(rows['A', '005']['units90'], 7)
        self.assertEqual(rows['B', '005']['stockUnits'], 0)
        self.assertEqual(rows['B', '005']['units90'], 9)

    def test_unsellable_only_positions_remain_visible(self):
        self.con.execute("INSERT INTO stock VALUES ('C','VN000EE3W00','00000000000007','Shoe','VANS','CABALLERO','CALZADO',5,'DESMEDRO')")
        row = self.build()['C', '007']
        self.assertEqual(row['stockUnits'], 5)
        self.assertEqual(row['goodUnits'], 0)
        self.assertEqual(row['desmedroStockUnits'], 5)

    def test_origin_months_stay_separate_by_state_and_reconcile_to_total(self):
        self.con.execute('ALTER TABLE stock ADD COLUMN fecha_origen DATE')
        self.con.execute("UPDATE stock SET fecha_origen = CASE WHEN estado_grupo = 'MERMA' THEN DATE '2023-04-01' ELSE DATE '2026-08-01' END")
        row = self.build()['A', '005']
        self.assertEqual(sum(part['units'] for part in row['stockOrigins']), row['stockUnits'])
        self.assertEqual(row['stockOrigins'][0], {'state': 'MERMA', 'originMonth': '2023-04', 'ageMonths': 43, 'units': 2})
        self.assertEqual(row['stockOrigins'][1]['ageMonths'], 3)
        self.assertEqual(self.build()['B', '005']['stockOrigins'], [])

    def test_older_sales_resolve_series_by_exact_code(self):
        self.con.execute('CREATE TABLE legacy AS SELECT * EXCLUDE(serie) FROM sales')
        rows = self.build('legacy')
        self.assertEqual(rows['A', '004']['units90'], 3)
        self.assertEqual(rows['A', '005']['units90'], 7)

    def test_ambiguous_code_is_not_assigned_to_a_guessed_series(self):
        self.con.execute('CREATE TABLE legacy AS SELECT * EXCLUDE(serie) FROM sales')
        self.con.execute("CREATE TABLE mapping AS SELECT '00000000000005' codigo_nissei, 'DIFFERENT' serie")
        rows = self.build('legacy', 'mapping')
        self.assertEqual(rows['A', '005']['units90'], 0)
        self.assertNotIn(('B', '005'), rows)


if __name__ == '__main__':
    unittest.main()
