import test from 'node:test';
import assert from 'node:assert/strict';
import { interannualDailySales } from '../src/lib/interannualDailySales.js';
const row = (date, net, storeId = 'A') => ({ date, net, storeId });
test('shows every day, sums daily detail and resets accumulated sales at month start', () => {
  const rows = interannualDailySales({ year: 2026, month: 12, salesCutoff: '2026-12-03', storeIds: ['A'], currentRows: [row('2026-11-30', 999), row('2026-12-01', 100), row('2026-12-01', 20), row('2026-12-02', -10), row('2026-12-01', 888, 'B')], previousRows: [row('2025-12-01', 50), row('2025-12-31', 100)] });
  assert.equal(rows.length, 31);
  assert.deepEqual(rows.slice(0, 4).map(r => r.current), [120, 110, 110, null]);
  assert.equal(rows[0].variation, 1.4);
  assert.equal(rows[30].previous, 150);
  assert.equal(rows[30].variation, null);
});
test('leap day is unavailable in the non-leap year, rather than carrying a fake value', () => {
  const rows = interannualDailySales({ year: 2025, month: 2, salesCutoff: '2026-12-03', storeIds: ['A'], currentRows: [row('2025-02-28', 20)], previousRows: [row('2024-02-29', 10)] });
  assert.equal(rows.length, 29);
  assert.equal(rows[27].current, 20);
  assert.equal(rows[28].current, null);
  assert.equal(rows[28].previous, 10);
});
test('missing file stays unavailable while an empty successfully loaded month sums zero', () => {
  const rows = interannualDailySales({ year: 2026, month: 4, salesCutoff: '2026-12-03', storeIds: ['A'], currentRows: null, previousRows: [] });
  assert.equal(rows.length, 30);
  assert.ok(rows.every(row => row.current === null && row.previous === 0 && row.variation === null));
});
