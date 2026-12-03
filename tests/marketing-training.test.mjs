import test from 'node:test';
import assert from 'node:assert/strict';
import { createMarketingDomain } from '../netlify/domains/marketing.js';
import { marketingTrainingAssignments } from '../src/lib/marketingTraining.js';

function fixture() {
  let saved;
  const courses = [{ id: 2, nombre: 'Inducción', activo: true, competencia: 'OBLIGATORIO' }, { id: 8, nombre: 'Ventas', activo: true, competencia: 'COMERCIAL' }, { id: 9, activo: false, competencia: 'OBLIGATORIO' }];
  const people = [{ id: 4, creado_por: 7 }, { id: 5, creado_por: 8 }];
  const domain = createMarketingDomain({
    supabase: { from(table) {
      const filters = [];
      return {
        select() { return this; },
        eq(key, value) { filters.push(row => row[key] === value); return this; },
        insert(payload) { saved = payload; return this; },
        async maybeSingle() { return { data: (table === 'cursos' ? courses : people).find(row => filters.every(filter => filter(row))) || null }; },
        async single() { return { data: saved }; },
      };
    } },
    bodyOf: event => event, cleanText: value => String(value || '').trim(), todayISO: () => '2026-12-03',
    requireFields(data, keys) { if (keys.some(key => !data[key])) throw Object.assign(new Error('Required'), { status: 400 }); },
    httpError: (message, status) => Object.assign(new Error(message), { status }), dbError: error => error,
  });
  return { domain, saved: () => saved };
}

const details = { curso_id: 2, fecha: '2026-12-03', estado: 'realizada', personal_ids: [4] };

test('Marketing registers only a mandatory catalog course and uses its canonical name', async () => {
  const { domain } = fixture();
  const record = await domain.createMarketingRecord({ ...details, titulo: 'Forged', personal_ids: [4, 4] }, { id: 7 }, 'trainings');
  assert.equal(record.curso_id, 2);
  assert.equal(record.titulo, 'Inducción');
  assert.deepEqual(record.personal_ids, [4]);
  assert.equal(record.creado_por, 7);
});

test('rejects commercial/inactive courses, other teams, invalid dates and missing participants', async () => {
  for (const [patch, status] of [[{ curso_id: 8 }, 400], [{ curso_id: 9 }, 400], [{ curso_id: 99 }, 400], [{ personal_ids: [5] }, 403], [{ personal_ids: [] }, 400], [{ personal_ids: '4' }, 400], [{ personal_ids: [-1] }, 400], [{ fecha: '2026-02-30' }, 400], [{ fecha: '2026-12-04' }, 400], [{ estado: 'unknown' }, 400]]) {
    const { domain, saved } = fixture();
    await assert.rejects(domain.createMarketingRecord({ ...details, ...patch }, { id: 7 }, 'trainings'), { status });
    assert.equal(saved(), undefined);
  }
});

test('allows scheduling a mandatory course for a future date', async () => {
  const { domain } = fixture();
  const record = await domain.createMarketingRecord({ ...details, fecha: '2026-12-05', estado: 'programada' }, { id: 7 }, 'trainings');
  assert.equal(record.estado, 'programada');
});

test('all active Marketing staff receive each mandatory course with individual progress', () => {
  const people = [{ id: 4, estado: 'activo' }, { id: 6, estado: 'activo' }, { id: 7, estado: 'inactivo' }];
  const courses = [{ id: 2 }, { id: 3 }];
  const history = [{ id: 1, curso_id: 2, personal_ids: [4], fecha: '2026-12-01', estado: 'realizada' }, { id: 2, curso_id: 2, personal_ids: [6], fecha: '2026-12-02', estado: 'programada' }, { id: 3, curso_id: 2, personal_ids: [4], fecha: '2026-12-03', estado: 'cancelada' }, { id: 4, titulo: 'Old record', personal_ids: [6], estado: 'realizada' }];
  const rows = marketingTrainingAssignments(people, courses, history);
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.map(row => row.estado), ['realizada', 'pendiente', 'programada', 'pendiente']);
});
