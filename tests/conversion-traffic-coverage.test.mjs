import test from 'node:test';
import assert from 'node:assert/strict';
import { conversionTrafficComplete } from '../src/lib/commercialTraffic.js';

const stores = [{ storeId: 'A' }, { storeId: 'B' }];
const daily = stores.flatMap(store => [1, 2, 3].map(day => ({ storeId: store.storeId, date: `2026-12-0${day}`, traffic: day === 2 ? 0 : 100 })));
test('requires every store and day, including gaps before a shared closing date', () => {
  assert.equal(conversionTrafficComplete(daily, stores, [202612], '2026-12-03'), true);
  const incomplete = daily.filter(row => !(row.storeId === 'A' && row.date === '2026-12-02'));
  assert.equal(conversionTrafficComplete(incomplete, stores, [202612], '2026-12-03'), false);
  assert.equal(conversionTrafficComplete(daily.filter(row => row.storeId === 'A'), stores, [202612], '2026-12-03'), false);
});
test('respects selected dates, opening and closing dates and sales cutoff', () => {
  assert.equal(conversionTrafficComplete(daily.filter(row => row.date === '2026-12-02'), stores, [202612], '2026-12-03', '2026-12-02', '2026-12-02'), true);
  const active = [{ storeId: 'A', openingDate: '2026-12-02' }, { storeId: 'B', closingDate: '2026-12-02' }];
  assert.equal(conversionTrafficComplete(daily.filter(row => !(row.storeId === 'A' && row.date === '2026-12-01') && !(row.storeId === 'B' && row.date === '2026-12-03')), active, [202612], '2026-12-03'), true);
  assert.equal(conversionTrafficComplete([], stores, [202612], '2026-12-03'), false);
});
