import test from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { commercialJsonResponse } from '../netlify/lib/commercial-json-response.js';

test('large transfer matrices fit in a function response without losing stock or sales', () => {
  const value = {
    metadata: { stockCutoff: '2026-11-30', salesCutoff: '2026-12-03', grain: 'series-size-store' },
    rows: Array.from({ length: 70000 }, (_, index) => ({
      storeId: `STORE-${index % 30}`, serie: `SERIE-${index % 1000}`,
      size: '006', product: 'Zapatilla de prueba', brand: 'Marca', line: 'CALZADO',
      stockUnits: index % 80, goodUnits: index % 70, units90: index % 100,
      stockOrigins: [{ state: 'BUENO', originMonth: '2026-11', units: index % 70 }],
    })),
  };
  assert.ok(Buffer.byteLength(JSON.stringify(value)) > 6 * 1024 * 1024);
  const result = commercialJsonResponse(value, { 'Cache-Control': 'no-store' });
  assert.equal(result.statusCode, 200);
  assert.equal(result.isBase64Encoded, true);
  assert.equal(result.headers['Content-Encoding'], 'gzip');
  assert.equal(result.headers['Cache-Control'], 'no-store');
  assert.ok(Buffer.byteLength(JSON.stringify(result)) < 6 * 1024 * 1024);
  assert.deepEqual(JSON.parse(gunzipSync(Buffer.from(result.body, 'base64'))), value);
});

test('small and empty transfer responses remain valid JSON', () => {
  const value = { routes: [], products: [], stores: [] };
  const result = commercialJsonResponse(value);
  assert.equal(result.isBase64Encoded, undefined);
  assert.equal(result.headers['Content-Encoding'], undefined);
  assert.deepEqual(JSON.parse(result.body), value);
});
