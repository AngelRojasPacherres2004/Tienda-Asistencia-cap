import test from 'node:test';
import assert from 'node:assert/strict';
import { createMarketingServicesDomain } from '../netlify/domains/marketing-services.js';
import { createMarketingDomain } from '../netlify/domains/marketing.js';
import { allowsSectionRequest } from '../shared/section-api-access.js';
import { selectedCampaignCategories } from '../shared/marketing-options.js';

const service = { nombre_razon_social: 'Prensa Local', telefono: '+51 999 888 777', tipo_servicio: 'Prensa', tipo_medio: 'Radio', descripcion: 'Entrevista de lanzamiento.', fecha_inicio: '2026-12-01', fecha_fin: '2026-12-03', estado: 'pendiente', campana_id: '' };
function fixture() {
  const records = [{ ...service, id: '1', registrado_por: 7 }, { ...service, id: '2', registrado_por: 8 }];
  const campaigns = [{ id: 4, creado_por: 7, registro_completado: true }, { id: 5, creado_por: 8, registro_completado: true }];
  const supabase = { from(table) {
    const filters = []; let insert; let update;
    const result = () => {
      const source = table === 'campanas_marketing' ? campaigns : records;
      if (insert) { const row = { id: '3', ...insert }; records.push(row); return { data: [row] }; }
      const matches = source.filter(row => filters.every(([key, value]) => String(row[key]) === String(value)));
      if (update) matches.forEach(row => Object.assign(row, update));
      return { data: matches };
    };
    const query = { select() { return this; }, eq(key, value) { filters.push([key, value]); return this; }, order() { return this; },
      insert(value) { insert = value; return this; }, update(value) { update = value; return this; },
      maybeSingle() { return Promise.resolve({ data: result().data[0] || null }); }, single() { return this.maybeSingle(); },
      then(resolve, reject) { return Promise.resolve(result()).then(resolve, reject); },
    };
    return query;
  } };
  return { domain: createMarketingServicesDomain({ supabase, bodyOf: event => event, cleanText: value => String(value || '').trim(), httpError: (message, status) => Object.assign(new Error(message), { status }), dbError: error => error, readAllResult: request => request }), records };
}

test('services save all details, accept custom types and can be linked to an owned campaign', async () => {
  const { domain } = fixture();
  const saved = await domain.saveMarketingService({ ...service, tipo_servicio: 'Locución', campana_id: 4, registrado_por: 8 }, { id: 7 });
  assert.equal(saved.tipo_servicio, 'Locución'); assert.equal(saved.campana_id, 4);
  assert.equal(saved.telefono, service.telefono); assert.equal(saved.fecha_fin, service.fecha_fin);
  assert.equal(saved.registrado_por, 7);
});
test('services list and updates remain scoped to their owner', async () => {
  const { domain, records } = fixture();
  assert.deepEqual((await domain.listMarketingServices({ id: 7 })).map(row => row.id), ['1']);
  for (const estado of ['en_curso', 'completado', 'cancelado', 'pendiente']) {
    const row = await domain.saveMarketingService({ ...service, estado }, { id: 7 }, '1');
    assert.equal(row.estado, estado);
  }
  await assert.rejects(domain.saveMarketingService(service, { id: 7 }, '2'), { status: 404 });
  assert.equal(records.find(row => row.id === '2').estado, 'pendiente');
});
test('services reject invalid dates, missing fields, invalid phones/status and foreign campaigns', async () => {
  for (const [patch, status] of [[{ fecha_inicio: '2026-02-30' }, 400], [{ fecha_fin: '2026-11-30' }, 400], [{ telefono: 'abc123456789' }, 400], [{ telefono: '12' }, 400], [{ nombre_razon_social: '   ' }, 400], [{ tipo_servicio: '' }, 400], [{ estado: 'desconocido' }, 400], [{ campana_id: 5 }, 403]]) {
    await assert.rejects(fixture().domain.saveMarketingService({ ...service, ...patch }, { id: 7 }), { status });
  }
});
test('services routes require the services section, including edit routes', () => {
  const user = { rol: 'marketing', secciones_permitidas: ['marketing-servicios'] };
  for (const [method, path] of [['GET', '/marketing/services'], ['POST', '/marketing/services'], ['PUT', '/marketing/services/1']]) {
    assert.equal(allowsSectionRequest(user, method, path), true);
    assert.equal(allowsSectionRequest({ ...user, secciones_permitidas: ['marketing-personal'] }, method, path), false);
  }
});

test('influencer and press details persist and switching type clears irrelevant details', async () => {
  const { domain } = fixture();
  const influencer = await domain.saveMarketingService({ ...service, tipo_servicio: 'Influencer', link: 'https://example.com/perfil', alcance: '12000' }, { id: 7 }, '1');
  assert.equal(influencer.link, 'https://example.com/perfil');
  assert.equal(influencer.alcance, 12000);
  assert.equal(influencer.tipo_medio, null);
  assert.equal(influencer.descripcion, null);
  const press = await domain.saveMarketingService({ ...influencer, ...service }, { id: 7 }, '1');
  assert.equal(press.tipo_medio, 'Radio');
  assert.equal(press.descripcion, service.descripcion);
  assert.equal(press.link, null);
  assert.equal(press.alcance, null);
  const custom = await domain.saveMarketingService({ ...press, tipo_servicio: 'Locución' }, { id: 7 }, '1');
  assert.equal(custom.tipo_medio, null);
  assert.equal(custom.descripcion, null);
});

test('rejects unsafe links, invalid reach and incomplete press details before saving', async () => {
  const influencer = { ...service, tipo_servicio: 'Influencer', link: 'https://example.com/perfil', alcance: 0 };
  assert.equal((await fixture().domain.saveMarketingService(influencer, { id: 7 })).alcance, 0);
  for (const patch of [{ link: '' }, { link: 'javascript:alert(1)' }, { link: 'ftp://example.com' }, { link: 'https://user:password@example.com' }, { alcance: '' }, { alcance: null }, { alcance: -1 }, { alcance: 1.5 }, { alcance: 'abc' }, { alcance: Number.MAX_SAFE_INTEGER + 1 }]) {
    const { domain, records } = fixture();
    await assert.rejects(domain.saveMarketingService({ ...influencer, ...patch }, { id: 7 }), { status: 400 });
    assert.equal(records.length, 2);
  }
  for (const patch of [{ tipo_medio: '' }, { tipo_medio: 'Inventado' }, { descripcion: '   ' }, { descripcion: 'a'.repeat(4001) }]) {
    await assert.rejects(fixture().domain.saveMarketingService({ ...service, ...patch }, { id: 7 }), { status: 400 });
  }
});
test('campaigns save multiple categories in the existing text field and accept legacy values', async () => {
  let saved;
  const query = { insert(value) { saved = value; return this; }, select() { return this; }, single: async () => ({ data: saved }) };
  const domain = createMarketingDomain({ supabase: { from: () => query }, bodyOf: event => event, requireFields: () => {}, cleanText: value => String(value || '').trim(), httpError: (message, status) => Object.assign(new Error(message), { status }) });
  const campaign = { nombre: 'Navidad', fecha_inicio: '2026-12-01', fecha_fin: '2026-12-03', presupuesto_previsto: 50, presupuesto_real: 20, rubros: ['Textil', 'Hogar', 'Textil'] };
  const row = await domain.createMarketingRecord(campaign, { id: 7 }, 'campaigns');
  assert.equal(row.rubros, 'Textil, Hogar'); assert.equal(row.presupuesto_real, 20);
  assert.deepEqual(selectedCampaignCategories('Textil, Hogar'), ['Textil', 'Hogar']);
  for (const rubros of [[], ['Inventado']]) await assert.rejects(domain.createMarketingRecord({ ...campaign, rubros }, { id: 7 }, 'campaigns'), { status: 400 });
});
