// Read-only integration check against bd-app using the changed local API handler.
import assert from 'node:assert/strict';
import { loadEnv } from 'vite';
import jwt from 'jsonwebtoken';
import { allowedSections, sectionsForRole } from '../shared/section-catalog.js';

Object.assign(process.env, loadEnv('development', process.cwd(), ''));
assert.equal(process.env.SUPABASE_URL.replace(/\/$/, ''), 'https://xtnihjzqnxozbotymoma.supabase.co');
const originalFetch = globalThis.fetch;
globalThis.fetch = (url, options = {}) => {
  const method = options.method || 'GET';
  const pathname = new URL(url instanceof Request ? url.url : String(url)).pathname;
  const readRpc = method === 'POST' && pathname === '/rest/v1/rpc/dashboard_stock_insights';
  if (!['GET', 'HEAD'].includes(method) && !readRpc) throw new Error(`Read-only verification blocked ${method} ${pathname}`);
  return originalFetch(url, { ...options, signal: options.signal || AbortSignal.timeout(60000) });
};
const { handler } = await import('../netlify/functions/api.js');
const response = await fetch(`${process.env.SUPABASE_URL}/rest/v1/usuarios?select=id,rol,tienda_id,estado,cambio_credenciales_pendiente,secciones_permitidas,acceso_solo_resumen_comercial&rol=eq.gerente_comercial&estado=eq.activo&limit=10`, {
  headers: { apikey: process.env.SUPABASE_SECRET_KEY, Authorization: `Bearer ${process.env.SUPABASE_SECRET_KEY}` },
});
assert.equal(response.status, 200);
const user = (await response.json()).find(row => !row.cambio_credenciales_pendiente && !row.acceso_solo_resumen_comercial && ['reportes', 'dashboard'].every(id => allowedSections(row).includes(id)));
assert.ok(user);
const token = jwt.sign(user, process.env.JWT_SECRET, { expiresIn: '5m' });
async function call(path, method = 'GET', body = null) {
  const url = new URL(path, 'http://local');
  return handler({ httpMethod: method, path: `/api${url.pathname}`, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    queryStringParameters: Object.fromEntries(url.searchParams), body: body ? JSON.stringify(body) : null });
}
for (const suffix of ['', '/dimensions', '/links', '/local-file', '/summary.xlsx']) {
  assert.equal((await call(`/commercial/annual-reports${suffix}`)).statusCode, 410);
}
assert.equal((await call('/commercial/normalized-reports')).statusCode, 410);
assert.equal(sectionsForRole('coach').some(item => item.id === 'reportes'), false);
const personnel = await call('/reportes/personal?estado=activo');
assert.equal(personnel.statusCode, 200);
assert.ok(Array.isArray(JSON.parse(personnel.body).rows));
const excel = await call('/reportes/personal/export.xlsx?estado=activo');
assert.equal(excel.statusCode, 200);
assert.equal(excel.isBase64Encoded, true);
assert.ok(Buffer.from(excel.body, 'base64').length > 1000);
const manifest = await call('/commercial/manifest');
assert.equal(manifest.statusCode, 200);
assert.ok(JSON.parse(manifest.body).files.includes('dashboard.json'));
const access = await call('/commercial/access');
assert.equal(access.statusCode, 200);
const storeIds = JSON.parse(access.body).access.storeIds;
const stock = await call('/commercial/stock-insights', 'POST', {
  storeIds: [storeIds[0]], rubros: ['TEXTIL', 'CALZADO'], lines: [], sublines: [],
  windowDays: 90, movementDays: 90, healthyDays: 90, overstockDays: 120, mermaPct: 2, horizonDays: 0,
});
assert.equal(stock.statusCode, 200);
assert.ok(JSON.parse(stock.body).rowCount > 0);
console.log(JSON.stringify({ retiredEndpoints: 6, personnelQuery: 200, personnelExcel: 200, dashboardManifest: 200, stockInsights: 200, coachReportMenuRemoved: true }));
