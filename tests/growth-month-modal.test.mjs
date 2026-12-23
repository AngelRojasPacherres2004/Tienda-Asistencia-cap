import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { interannualDailySales } from '../src/lib/interannualDailySales.js';
const source = fs.readFileSync(new URL('../src/commercial/dashboard-controller.ts', import.meta.url), 'utf8');
const tree = ts.createSourceFile('controller.ts', source, ts.ScriptTarget.Latest, true);
const controller = tree.statements.find(n => ts.isClassDeclaration(n) && n.name.text === 'CommercialDashboardController');
const names = ['growthModalModel', 'growthDailyEffect'];
const code = ts.transpileModule(`export class Subject {${controller.members.filter(n => names.includes(n.name?.getText(tree))).map(n => n.getText(tree)).join('\n')}}`, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const state = initial => { let value = initial; const read = () => value; read.set = next => { value = next; }; return read; };
const exports = {};
vm.runInNewContext(code, { exports, computed: fn => fn, effect: run => ({ run }), interannualDailySales, AbortController, Promise, String, Set, Number, Array, blackChartText: v => v, C: { blue: 'blue', slate: 'gray' } });
function subject() {
  const s = new exports.Subject();
  Object.assign(s, {
    year: () => 2026, yearOnlyMonthLimit: () => 12, historicalYearStoreIds: () => new Set(['A']),
    growthDetailMonth: state(12), growthAccumulated: state(true), growthDailyLoading: state(false), growthDailyRetry: () => 0,
    growthDailyData: state({ key: '2026-12', current: [{ storeId: 'A', date: '2026-12-01', category: 'TEXTIL', net: 100 }, { storeId: 'A', date: '2026-12-01', category: 'HOGAR', net: 999 }, { storeId: 'B', date: '2026-12-01', category: 'TEXTIL', net: 999 }], previous: [{ storeId: 'A', date: '2025-12-01', category: 'TEXTIL', net: 50 }], error: false }),
    data: () => ({ metadata: { salesCutoff: '2026-12-03' } }), expandedChart: () => 'growth-detail',
    categoryMatches: category => category === 'TEXTIL', genderMatches: () => true, lineMatches: () => true, sublineMatches: () => true,
    monthNamesFull: Array.from({ length: 12 }, (_, i) => `Mes ${i + 1}`), money: v => v == null ? 'N/A' : String(v), percent: v => v == null ? 'N/A' : String(v), zoomHierarchyFilters: () => ({}),
    growthDailyOption: rows => ({ daily: rows }), growthOption: () => ({ annual: true }), zoomSalesNet: () => 1,
  });
  return s;
}
test('daily modal respects store and hierarchy, keeps 31 rows and leaves future values unavailable', () => {
  const m = subject().growthModalModel();
  assert.equal(m.headers[0], 'Día');
  assert.equal(m.monthOptions.length, 12);
  assert.equal(m.rows.length, 31);
  assert.equal(m.rows[0].cells[0].value, 100);
  assert.equal(m.rows[0].cells[1].value, 50);
  assert.equal(m.rows[3].cells[0].text, 'N/A');
});
test('annual view is preserved and a failed daily load is never presented as zero', () => {
  const s = subject();
  s.growthDailyData.set({ key: '2026-12', current: null, previous: [], error: true });
  const error = s.growthModalModel();
  assert.equal(error.retryGrowth, true);
  assert.equal(error.rows[0].cells[0].text, 'N/A');
  s.growthDetailMonth.set(0);
  const annual = s.growthModalModel();
  assert.equal(annual.headers[0], 'Mes');
  assert.equal(annual.rows.length, 12);
  assert.equal(annual.rows[11].cells[0].value, 12);
  assert.equal(annual.option.annual, true);
});
test('aborting an obsolete month prevents its response from overwriting the new selection', async () => {
  const s = subject();
  let cleanup;
  const releases = [];
  s.loadPriceRangeDailyFile = () => new Promise(resolve => releases.push(resolve));
  s.growthDailyEffect.run(fn => { cleanup = fn; });
  assert.equal(s.growthDailyLoading(), true);
  cleanup();
  s.growthDailyData.set({ key: '2026-11', current: [], previous: [], error: false });
  releases.forEach(resolve => resolve([]));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(s.growthDailyData().key, '2026-11');
});
test('sin acumular compara únicamente cada mes y conserva acumulado al volver',()=>{const s=subject();s.growthDetailMonth.set(0);s.zoomSalesNet=p=>Math.floor(p/100)===2026?(p%100)*100:(p%100)*50;s.growthAccumulated.set(false);let m=s.growthModalModel();assert.equal(m.rows[1].cells[0].value,200);assert.equal(m.rows[1].cells[1].value,100);assert.equal(m.rows[1].cells[2].value,1);assert.equal(m.headers[1],'Venta 2026');s.growthAccumulated.set(true);m=s.growthModalModel();assert.equal(m.rows[1].cells[0].value,300);assert.equal(m.rows[1].cells[1].value,150);});
test('sin acumular en un mes muestra días individuales sin inventar días futuros',()=>{const s=subject();s.growthAccumulated.set(false);const m=s.growthModalModel();assert.equal(m.rows[0].cells[0].value,100);assert.equal(m.rows[1].cells[0].value,0);assert.equal(m.rows[3].cells[0].text,'N/A');});
