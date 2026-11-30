import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateDailySales, salesPeriod, summarizeMarketingSales } from '../shared/marketing-sales.js';
import { createMarketingSalesDomain } from '../netlify/domains/marketing-sales.js';
import { allowsSectionRequest } from '../shared/section-api-access.js';

const period = salesPeriod({ desde: '2026-11-01', hasta: '2026-11-02' }, '2026-11-09', '2024-01-01');
const rows = [
  { date: '2026-11-01', storeId: 'T001', category: 'TEXTIL', brand: 'A', cents: 10000 },
  { date: '2026-11-02', storeId: 'T001', category: 'TEXTIL', brand: 'A', cents: -1000 },
  { date: '2026-10-30', storeId: 'T001', category: 'TEXTIL', brand: 'A', cents: 5000 },
  { date: '2026-11-01', storeId: 'T002', category: 'CALZADO', brand: 'PRIVATE', cents: 999999 },
];
const options = { storeIds: ['T001'], availableMonths: new Set(['2026-10', '2026-11']) };
test('sales periods include only the requested dates and validate the published range', () => {
  assert.deepEqual(period, { start: '2026-11-01', end: '2026-11-02', days: 2, dates: ['2026-11-01', '2026-11-02'] });
  for (const query of [{ desde: '2026-02-30' }, { desde: '2023-01-01' }, { hasta: '2026-11-10' }, { desde: '2024-01-01' }, { desde: '2026-11-02', hasta: '2026-11-01' }]) assert.throws(() => salesPeriod(query, '2026-11-09', '2024-01-01'));
});
test('sales aggregate net returns within the selected period and respect store and product filters', () => {
  const result = summarizeMarketingSales(rows, period, { ...options, category: 'TEXTIL', brand: 'A' });
  assert.deepEqual(result.summary, { sales: 90 });
  assert.deepEqual(result.brands, ['A']); assert.deepEqual(result.categories, ['TEXTIL']);
  assert.deepEqual(result.series, [{ date: '2026-11-01', sales: 100 }, { date: '2026-11-02', sales: -10 }]);
});
test('missing data and zero sales are distinguished', () => {
  const missing = summarizeMarketingSales(rows, period, { ...options, availableMonths: new Set(['2026-10']) });
  assert.equal(missing.summary.sales, null); assert.equal(missing.series[0].sales, null); assert.equal(missing.incomplete, true);
  const zero = summarizeMarketingSales([], period, options);
  assert.equal(zero.summary.sales, 0); assert.equal(zero.incomplete, false);
});
test('sales date ranges include leap days without adding other periods', () => {
  const leap = salesPeriod({ desde: '2024-02-28', hasta: '2024-02-29' }, '2024-03-01', '2023-01-01');
  assert.deepEqual(leap.dates, ['2024-02-28', '2024-02-29']);
});
test('daily sales format decodes explicit net values and sums bands without double-counting dimensions', () => {
  const dictionary = { date: ['2026-11-01'], storeId: ['T001'], category: ['TEXTIL'], brand: ['A'] };
  const record = [0, 0, 0, 0, 0, 0, 0, 100, 90, 0, 10, 1, 2, 1, 80];
  const decoded = aggregateDailySales({ dailyCompact: { encoding: 'daily-v1', dictionary, dailyStore: [record, [...record.slice(0, 13), 0]] } });
  assert.equal(decoded.length, 1); assert.equal(decoded[0].cents, 17000);
  assert.throws(() => aggregateDailySales({ dailyCompact: { encoding: 'daily-v1', dictionary, dailyStore: [[999, ...record.slice(1)]] } }));
});
test('sales API rejects unassigned stores before accessing raw data', async () => {
  let downloads = 0;
  const query = table => ({ select() { return this; }, eq() { return this; }, in() { return this; }, order() { return this; }, limit() { return this; }, like() { return this; },
    maybeSingle: async () => ({ data: { id: 'release', sales_cutoff: '2026-11-09' } }),
    then(resolve, reject) { return Promise.resolve({ data: table === 'commercial_store_map' ? [{ dashboard_store_id: 'T001', tienda_id: 1 }] : [{ logical_name: 'dashboard-daily-compact-2026-11.json' }] }).then(resolve, reject); },
  });
  const domain = createMarketingSalesDomain({ supabase: { from: query, storage: { from: () => ({ download: () => { downloads++; } }) } }, readAllResult: value => value, getMarketingStoreIds: async () => [1], dbError: error => error, httpError: (message, status) => Object.assign(new Error(message), { status }) });
  await assert.rejects(domain.marketingSales({ queryStringParameters: { tienda_id: '2' } }, { id: 7 }), { status: 403 });
  assert.equal(downloads, 0);
});
test('only Marketing Inicio permits reading the sales reference endpoint', () => {
  const user = { rol: 'marketing', secciones_permitidas: ['marketing-inicio'] };
  assert.equal(allowsSectionRequest(user, 'GET', '/marketing/sales'), true);
  assert.equal(allowsSectionRequest(user, 'POST', '/marketing/sales'), false);
  assert.equal(allowsSectionRequest({ ...user, secciones_permitidas: ['marketing-personal'] }, 'GET', '/marketing/sales'), false);
});
