import test from 'node:test';
import assert from 'node:assert/strict';
import { createMarketingDomain } from '../netlify/domains/marketing.js';

function fixture(rows, error = null) {
  const filters = [];
  const query = {
    delete() { return this; },
    eq(key, value) { filters.push(row => row[key] === value); return this; },
    is(key, value) { filters.push(row => row[key] === value); return this; },
    select() { return this; },
    async maybeSingle() {
      const index = rows.findIndex(row => filters.every(matches => matches(row)));
      return { data: index < 0 || error ? null : rows.splice(index, 1)[0], error };
    },
  };
  return createMarketingDomain({
    supabase: { from(table) { assert.equal(table, 'validaciones_marketing'); return query; } },
    httpError: (message, status) => Object.assign(new Error(message), { status }),
    dbError: error => error,
  });
}

test('deletes only an unregistered project owned by the current team', async () => {
  const rows = [{ id: 3, registrado_por: 7, campana_id: null }];
  const result = await fixture(rows).deleteMarketingValidation({ id: 7 }, '3');
  assert.equal(result.id, 3);
  assert.equal(rows.length, 0);
});

test('keeps projects belonging to another team, registered projects and missing records', async () => {
  for (const row of [{ id: 3, registrado_por: 8, campana_id: null }, { id: 3, registrado_por: 7, campana_id: 12 }, { id: 4, registrado_por: 7, campana_id: null }]) {
    const rows = [row];
    await assert.rejects(fixture(rows).deleteMarketingValidation({ id: 7 }, 3), { status: 409 });
    assert.deepEqual(rows, [row]);
  }
});

test('reports a database failure without claiming deletion succeeded', async () => {
  const rows = [{ id: 3, registrado_por: 7, campana_id: null }];
  const error = new Error('Database unavailable');
  await assert.rejects(fixture(rows, error).deleteMarketingValidation({ id: 7 }, 3), error);
  assert.equal(rows.length, 1);
});
