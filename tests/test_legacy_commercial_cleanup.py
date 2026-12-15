import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'piplines'))
import nombres_modelo as model


class LegacyCommercialCleanupTest(unittest.TestCase):
    def test_archives_retired_sources_and_preserves_current_and_unknown_files(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            c2 = root / 'capa2'
            c2.mkdir()
            for name in model.FUENTES_RETIRADAS_CAPA2:
                (c2 / name).write_bytes(b'legacy-data')
            (c2 / 'FactVentas.parquet').write_bytes(b'current-sales')
            (c2 / 'Desconocido.parquet').write_bytes(b'unknown')
            with patch.object(model, 'CAPA2_DIR', c2), patch.object(model, 'WORK_DIR', root / 'work'), patch.object(model, 'preparar_directorios'):
                archive = model.archivar_fuentes_retiradas()
                self.assertIsNotNone(archive)
                for name in model.FUENTES_RETIRADAS_CAPA2:
                    self.assertEqual((archive / name).read_bytes(), b'legacy-data')
                    self.assertFalse((c2 / name).exists())
                self.assertEqual((c2 / 'FactVentas.parquet').read_bytes(), b'current-sales')
                self.assertEqual(model.validar_contenido_capa2()[1], ['Desconocido.parquet'])
                self.assertIsNone(model.archivar_fuentes_retiradas())


if __name__ == '__main__':
    unittest.main()
