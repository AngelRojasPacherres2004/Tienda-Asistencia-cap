import test from 'node:test';
import assert from 'node:assert/strict';
import { createMarketingDomain } from '../netlify/domains/marketing.js';
import { approvedValidations, campaignDuration } from '../src/lib/marketingCampaigns.js';

const details = { nombre: 'Campaña', descripcion: 'Descripción', presupuesto: 50, estado: 'pendiente', fecha_inicio: '2026-12-01', fecha_fin: '2026-12-03', tiendas_ids: [2] };
function fixture() {
  let saved;
  const query = table => ({
    select() { return this; }, eq() { return this; }, is() { return this; },
    in() { return Promise.resolve({ data: [{ id: 2 }] }); },
    insert(payload) { saved = payload; return this; }, update(payload) { saved = payload; return this; },
    single() { return Promise.resolve({ data: table === 'usuarios' ? { acceso_todas_tiendas: false } : saved }); },
    maybeSingle() { return Promise.resolve({ data: saved }); },
  });
  const domain = createMarketingDomain({
    supabase: { from: query }, readAllResult: async () => ({ data: [{ tienda_id: 2 }] }),
    bodyOf: event => event, requireFields: (data, fields) => { for (const field of fields) if (!data[field]) throw Object.assign(new Error(field), { status: 400 }); },
    cleanText: value => String(value || '').trim(), httpError: (message, status) => Object.assign(new Error(message), { status }), dbError: error => error,
  });
  return domain;
}
test('validation create and edit save dates and assigned stores', async () => {
  const domain = fixture();
  for (const result of [await domain.createMarketingRecord(details, { id: 1 }, 'validations'), await domain.updateMarketingValidation(details, { id: 1 }, 3)]) {
    assert.equal(result.fecha_inicio, details.fecha_inicio);
    assert.equal(result.fecha_fin, details.fecha_fin);
    assert.deepEqual(result.tiendas_ids, [2]);
  }
});
test('validation rejects reversed or impossible dates, missing stores and unauthorized stores', async () => {
  for (const [patch, status] of [[{ fecha_fin: '2026-11-30' }, 400], [{ fecha_inicio: '2026-02-30' }, 400], [{ tiendas_ids: [] }, 400], [{ tiendas_ids: [3] }, 403]]) {
    await assert.rejects(fixture().createMarketingRecord({ ...details, ...patch }, { id: 1 }, 'validations'), { status });
  }
});

test('projects can be created and edited without a description', async () => {
  for (const descripcion of ['', '   ', undefined]) {
    const domain = fixture();
    const data = { ...details, descripcion };
    const created = await domain.createMarketingRecord(data, { id: 1 }, 'validations');
    const updated = await domain.updateMarketingValidation(data, { id: 1 }, 3);
    assert.equal(created.descripcion, '');
    assert.equal(updated.descripcion, '');
  }
});
test('approved campaign selection carries dates and stores; duration includes both dates', () => {
  const [row] = approvedValidations([{ ...details, id: 1, estado: 'aprobada' }]);
  assert.equal(row.fecha_inicio, details.fecha_inicio);
  assert.deepEqual(row.tiendas_ids, [2]);
  assert.equal(campaignDuration(row.fecha_inicio, row.fecha_fin), 3);
  assert.equal(campaignDuration('2026-12-01', '2026-12-01'), 1);
  assert.equal(campaignDuration(null, null), null);
});
