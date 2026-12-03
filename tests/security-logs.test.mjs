import test from 'node:test';
import assert from 'node:assert/strict';
import { createSecurityLogsDomain } from '../netlify/domains/security-logs.js';
import { securityIncidentLabels, isSecurityIncident } from '../shared/securityIncidents.js';
import { allowsSectionRequest } from '../shared/section-api-access.js';
import { allowedSections } from '../shared/section-catalog.js';

const user = { id: 7, rol: 'seguridad', tienda_id: 3 };
const timestamp = '2026-11-20T10:30:00-05:00';
function fixture() {
  const calls = [], writes = [];
  const supabase = { from(table) {
    const query = {
      select() { return this; }, eq(key, value) { calls.push([table, key, value]); return this; },
      gte(key, value) { calls.push([table, key, value]); return this; }, lte() { return this; }, order() { return this; },
      insert(value) { writes.push({ table, value }); return this; }, single: async () => ({ data: { id: 1, ...writes.at(-1).value } }),
      then(resolve, reject) { return Promise.resolve({ data: [] }).then(resolve, reject); },
    }; return query;
  } };
  const domain = createSecurityLogsDomain({ supabase, bodyOf: event => event.body, cleanText: value => String(value ?? '').trim(), httpError: (message, status) => Object.assign(new Error(message), { status }), dbError: error => error, readAllResult: value => value, todayISO: () => '2026-11-29' });
  return { domain, calls, writes };
}
test('personnel entry and exit record a manual name and authoritative server timestamp', async () => {
  for (const movimiento of ['ingreso', 'salida']) {
    const { domain } = fixture(), start = Date.now();
    const result = await domain.createSecurityLog({ body: { movimiento, nombre_trabajador: ' Ana Perez ', cargo: ' Vendedora ', fecha: '1990-01-01', registrado_por: 100, tienda_id: 3 } }, user, 'personal');
    assert.equal(result.cargo, 'Vendedora');
    assert.equal(result.nombre_trabajador, 'Ana Perez'); assert.equal(result.movimiento, movimiento);
    assert.equal(result.registrado_por, user.id); assert.equal(result.tienda_id, user.tienda_id);
    assert.ok(Date.parse(result.fecha) >= start && Date.parse(result.fecha) <= Date.now());
  }
});
test('personnel cargo is required and limited before writing', async () => {
  for (const cargo of [undefined, '', '   ', 'a'.repeat(201)]) {
    const { domain, writes } = fixture();
    await assert.rejects(domain.createSecurityLog({ body: { movimiento: 'ingreso', nombre_trabajador: 'Ana', cargo } }, user, 'personal'), /cargo del trabajador/);
    assert.equal(writes.length, 0);
  }
});

test('observations save request or alert with area, timestamp and free text only', async () => {
  for (const tipo of ['requerimiento', 'alerta']) {
    const { domain } = fixture();
    const result = await domain.createSecurityLog({ body: { tipo, area: 'almacen', observacion: ' Revisar puerta\nAntes del cierre ', fecha: timestamp, gravedad: 'alta', productos: [{}], personas: [{}] } }, { ...user, rol: 'jefe_seguridad' }, 'observaciones');
    assert.equal(result.tipo, tipo); assert.equal(result.fecha, timestamp); assert.equal(result.observacion, 'Revisar puerta\nAntes del cierre');
    for (const field of ['gravedad', 'productos', 'personas']) assert.equal(Object.hasOwn(result, field), false);
  }
});
test('transport entry and exit save carrier, packages and normalized plate', async () => {
  for (const movimiento of ['ingreso', 'salida']) {
    const result = await fixture().domain.createSecurityLog({ body: { movimiento, fecha: timestamp, nombre_transportista: 'Transportista', bultos: '4', placa: 'abc-123' } }, user, 'transporte');
    assert.equal(result.bultos, 4); assert.equal(result.placa, 'ABC-123'); assert.equal(result.movimiento, movimiento);
  }
});
test('all log reads and writes reject foreign stores, missing assignments and unrelated roles', async () => {
  for (const kind of ['personal', 'observaciones', 'transporte']) {
    const { domain, writes } = fixture();
    await assert.rejects(domain.listSecurityLogs({ queryStringParameters: { tienda_id: '4' } }, user, kind), { status: 403 });
    await assert.rejects(domain.createSecurityLog({ body: { tienda_id: 4 } }, user, kind), { status: 403 });
    await assert.rejects(domain.createSecurityLog({ body: {} }, { ...user, tienda_id: null }, kind), { status: 403 });
    await assert.rejects(domain.createSecurityLog({ body: {} }, { ...user, rol: 'marketing' }, kind), { status: 403 });
    assert.equal(writes.length, 0);
  }
});
test('logs validate required fields, dates, types, packages and plates before writing', async () => {
  const valid = { movimiento: 'ingreso', fecha: timestamp, nombre_transportista: 'Transportista', bultos: 2, placa: 'ABC-123' };
  for (const patch of [{ bultos: 0 }, { bultos: null }, { bultos: 1.5 }, { placa: '..' }, { nombre_transportista: ' ' }, { fecha: '2026-02-30T10:30:00-05:00' }, { movimiento: 'otro' }]) {
    const { domain, writes } = fixture();
    await assert.rejects(domain.createSecurityLog({ body: { ...valid, ...patch } }, user, 'transporte'), { status: 400 });
    assert.equal(writes.length, 0);
  }
  await assert.rejects(fixture().domain.createSecurityLog({ body: { tipo: 'alerta', area: 'caja', observacion: ' ', fecha: timestamp } }, user, 'observaciones'), { status: 400 });
  await assert.rejects(fixture().domain.createSecurityLog({ body: { movimiento: 'ingreso', nombre_trabajador: '' } }, user, 'personal'), { status: 400 });
});
test('lists are scoped by assigned store and Lima dates', async () => {
  const { domain, calls } = fixture();
  await domain.listSecurityLogs({ queryStringParameters: { desde: '2026-11-01', hasta: '2026-11-29' } }, user, 'personal');
  assert.ok(calls.some(([, key, value]) => key === 'tienda_id' && value === 3));
  assert.ok(calls.some(([, key, value]) => key === 'fecha' && value === '2026-11-01T00:00:00-05:00'));
  await assert.rejects(domain.listSecurityLogs({ queryStringParameters: { desde: '2026-02-30' } }, user, 'personal'), { status: 400 });
});
test('new security sections enforce individual permissions for guards and security chiefs', () => {
  const sections = { personal: 'seguridad-control-personal', observaciones: 'seguridad-observaciones', transporte: 'seguridad-transporte' };
  for (const rol of ['seguridad', 'jefe_seguridad']) for (const [kind, section] of Object.entries(sections)) {
    assert.ok(allowedSections({ rol }).includes(section));
    for (const method of ['GET', 'POST']) {
      assert.equal(allowsSectionRequest({ rol, secciones_permitidas: [section] }, method, `/seguridad/${kind}`), true);
      assert.equal(allowsSectionRequest({ rol, secciones_permitidas: ['seguridad-trafico'] }, method, `/seguridad/${kind}`), false);
    }
  }
});
test('accusation labels use presumed wording without changing stored incident types', () => {
  for (const type of ['robo', 'robo_frustrado', 'robo_interno', 'estafa', 'asalto']) {
    assert.match(securityIncidentLabels[type], /^Presunt[oa] /); assert.equal(isSecurityIncident({ tipo: type }), true);
  }
});
