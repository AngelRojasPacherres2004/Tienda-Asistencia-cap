import test from 'node:test';
import assert from 'node:assert/strict';
import { createIntakeDomain } from '../netlify/domains/intake.js';

test('el historial distingue archivos de estado de las publicaciones de la BD', async () => {
  const release = { published_at: '2026-12-04T12:00:00Z', sales_cutoff: '2026-11-30', version: 'version-publicada' };
  const objects = {
    'commercial-intake/lote.json': { id: 'lote', cutoff: '2026-11-30', receivedAt: '2026-12-04T11:00:00Z', status: 'queued', files: [{ source: 'ventas', fileName: 'Ventas.parquet', fileSize: 100 }] },
    'commercial-batch-status/lote.json': { batchId: 'lote', state: 'published', message: 'Terminado' },
  };
  const storage = {
    list: async prefix => ({ data: [{ name: 'lote.json' }], error: null }),
    download: async path => ({ data: { text: async () => JSON.stringify(objects[path]) }, error: null }),
  };
  const query = {
    select() { return this; }, eq() { return this; }, order() { return this; },
    maybeSingle: async () => ({ data: { rol: 'sistemas', estado: 'activo' }, error: null }),
    limit: async () => ({ data: [release], error: null }),
  };
  const domain = createIntakeDomain({
    supabase: { from: () => query, storage: { from: () => storage } },
    httpError: message => new Error(message),
  });
  const result = await domain.commercialBatchesList({ id: 1, rol: 'sistemas' });
  assert.equal(result.lastProcessedAt, release.published_at);
  assert.equal(result.lastProcessedCutoff, '2026-11-30');
  assert.equal(result.lastProcessedVersion, 'version-publicada');
  assert.equal(result.batches.length, 1);
  assert.equal(result.batches[0].status, 'published');
  assert.equal(result.batches[0].message, 'Terminado');
});
