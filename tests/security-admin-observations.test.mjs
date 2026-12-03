import test from 'node:test';
import assert from 'node:assert/strict';
import { createSecurityDomain } from '../netlify/domains/security.js';
import { csvLine } from '../shared/annualReports.js';
import { allowsSectionRequest } from '../shared/section-api-access.js';

function fixture() {
  const calls = [];
  const observations = [
    { id: 1, tienda_id: 3, fecha: '2026-11-20T15:30:00Z', tipo: 'alerta', area: 'caja', observacion: 'Revisar, puerta\nAntes del cierre' },
    { id: 2, tienda_id: 4, fecha: '2026-11-20T16:30:00Z', tipo: 'requerimiento', area: 'almacen', observacion: 'Reponer material' },
  ];
  const stores = [{ id: 3, nombre: 'Tienda A' }, { id: 4, nombre: 'Tienda B' }];
  const supabase = { from(table) {
    const filters = [];
    const result = () => ({ data: table === 'tiendas' ? stores : observations.filter(row => filters.every(([key, value]) => row[key] === value)), count: 2 });
    return {
      select() { return this; }, order() { return this; },
      eq(key, value) { filters.push([key, value]); calls.push([key, value]); return this; },
      gte(key, value) { calls.push(['gte', key, value]); return this; },
      lte(key, value) { calls.push(['lte', key, value]); return this; },
      range(first, last) { calls.push(['range', first, last]); return Promise.resolve(result()); },
      then(resolve, reject) { return Promise.resolve(result()).then(resolve, reject); },
    };
  } };
  const domain = createSecurityDomain({ supabase, csvLine,
    todayISO: () => '2026-11-21', isISODate: value => /^\d{4}-\d{2}-\d{2}$/.test(value),
    dbError: error => error, httpError: (message, status) => Object.assign(new Error(message), { status }),
    fetchAllReportPages: async query => (await query).data,
  });
  const read = patch => domain.securityAdminReport({ queryStringParameters: { tipo: 'observaciones', desde: '2026-11-17', hasta: '2026-11-21', ...patch } });
  return { calls, read };
}

test('central observations retain distinct request/alert labels and store names', async () => {
  const report = await fixture().read();
  assert.deepEqual(report.rows.map(row => [row.tienda, row.tipo, row.area]), [
    ['Tienda A', 'Alerta', 'Caja'], ['Tienda B', 'Requerimiento', 'Almacén'],
  ]);
  assert.equal(report.rows[0].descripcion, 'Revisar, puerta\nAntes del cierre');
  assert.equal(report.total, 2);
});

test('store/type filters and Lima date boundaries apply before pagination', async () => {
  const { read, calls } = fixture();
  const result = await read({ tienda_id: '3', observacion_tipo: 'alerta', page: '2' });
  assert.deepEqual(result.rows.map(row => row.id), [1]);
  for (const expected of [['tienda_id', 3], ['tipo', 'alerta'], ['gte', 'fecha', '2026-11-17T00:00:00-05:00'], ['lte', 'fecha', '2026-11-21T23:59:59.999-05:00'], ['range', 100, 199]]) {
    assert.ok(calls.some(call => JSON.stringify(call) === JSON.stringify(expected)));
  }
});

test('observation export preserves filtering and escapes commas and multiline descriptions', async () => {
  const report = await fixture().read({ export: '1', tienda_id: '3', observacion_tipo: 'alerta' });
  assert.equal(report.statusCode, 200);
  assert.match(report.headers['Content-Type'], /text\/csv/);
  assert.match(report.body, /Fecha,Tienda,Tipo,Área,Observación/);
  assert.ok(report.body.includes('"Revisar, puerta\nAntes del cierre"'));
  assert.ok(!report.body.includes('Reponer material'));
});

test('invalid observation type, store and date range fail without querying records', async () => {
  for (const [patch, status] of [[{ observacion_tipo: 'otro' }, 400], [{ tienda_id: '999' }, 404], [{ tienda_id: '-1' }, 400], [{ desde: '2026-01-01' }, 400]]) {
    await assert.rejects(fixture().read(patch), { status });
  }
});

test('security administrator matrix is read-only and respects section restrictions', () => {
  const user = { rol: 'administrador_seguridad', secciones_permitidas: ['seguridad-central'] };
  assert.equal(allowsSectionRequest(user, 'GET', '/trafico/matriz'), true);
  for (const method of ['POST', 'PUT', 'DELETE']) assert.equal(allowsSectionRequest(user, method, '/trafico/matriz'), false);
  assert.equal(allowsSectionRequest({ ...user, secciones_permitidas: [] }, 'GET', '/trafico/matriz'), false);
  assert.equal(allowsSectionRequest(user, 'POST', '/trafico'), false);
});
