import test from 'node:test';
import assert from 'node:assert/strict';
import { createSecurityAppDomain } from '../netlify/domains/security-app.js';
import { SECURITY_APP_ID, validateSecurityRelease, requiresSecurityUpdate } from '../shared/security-app.js';
import { allowsSectionRequest } from '../shared/section-api-access.js';

const release = { application_id: SECURITY_APP_ID, version_code: 2, version_name: '1.0.1', min_version_code: 2,
  sha256: 'a'.repeat(64), apk_path: 'android/2/seguridad.apk', size_bytes: 12345 };
const admin = { id: 316, rol: 'administrador_seguridad', secciones_permitidas: ['seguridad-central'] };

function fixture({ rows = [], manifest = release, storageError, databaseError } = {}) {
  const calls = [];
  const supabase = {
    storage: { from() { return {
      download: async () => ({ data: { text: async () => JSON.stringify(manifest) }, error: storageError }),
      createSignedUrl: async (path, seconds) => { calls.push(['signed', path, seconds]); return { data: { signedUrl: 'https://example.invalid/temporary.apk' } }; },
    }; } },
    from(table) {
      const query = {
        select() { return this; }, order(key, options) { calls.push(['order', key, options.ascending]); return this; },
        gt(key, value) { calls.push(['gt', key, value]); return this; },
        in(key, value) { calls.push(['in', table, key, value]); return this; },
        limit(value) { calls.push(['limit', value]); return this; },
        then(resolve, reject) { return Promise.resolve({ data: table === 'tiendas' ? [{ id: 3, nombre: 'ALIPIO' }]
          : table === 'usuarios' ? [{ id: 7, nombres: 'Personal', apellidos: 'Seguridad' }] : rows, error: databaseError }).then(resolve, reject); },
      }; return query;
    },
  };
  return { calls, domain: createSecurityAppDomain({ supabase, dbError: error => error, httpError: (message, status) => Object.assign(new Error(message), { status }) }) };
}

test('mandatory version gate accepts current/newer builds and rejects old or malformed builds', async () => {
  assert.equal(requiresSecurityUpdate(release, 1), true);
  assert.equal(requiresSecurityUpdate(release, 2), false);
  assert.equal(requiresSecurityUpdate(release, 3), false);
  const { domain } = fixture();
  await assert.rejects(domain.enforceVersion('1'), { status: 426, code: 'SECURITY_APP_UPDATE_REQUIRED' });
  await domain.enforceVersion('2');
  for (const value of ['', 'NaN', '-1', '0', '2.1']) await assert.rejects(domain.enforceVersion(value), { status: 400 });
});

test('release rejects unsafe paths, inconsistent minimums, large APKs and corrupted hashes', () => {
  for (const patch of [{ apk_path: '../otra.apk' }, { application_id: 'otra.app' }, { min_version_code: 3 }, { size_bytes: 999999999 }, { sha256: 'corrupto' }])
    assert.throws(() => validateSecurityRelease({ ...release, ...patch }));
});

test('release downloads expire and missing/corrupted publication fails closed', async () => {
  const { domain, calls } = fixture();
  const result = await domain.releaseInfo('1');
  assert.equal(result.required, true); assert.match(result.apk_url, /^https:/);
  assert.deepEqual(calls, [['signed', 'android/2/seguridad.apk', 600]]);
  await assert.rejects(fixture({ storageError: new Error('storage down') }).domain.releaseInfo('1'), { status: 503 });
  await assert.rejects(fixture({ manifest: { ...release, sha256: null } }).domain.enforceVersion('2'), { status: 503 });
});

test('first monitoring activation establishes a baseline without replaying historical observations', async () => {
  const { domain, calls } = fixture({ rows: [{ id: 25 }] });
  assert.deepEqual(await domain.notifications({}, admin), { events: [], cursor: '25', more: false });
  assert.ok(calls.some(call => call[0] === 'order' && call[2] === false));
  assert.equal((await fixture().domain.notifications({}, admin)).cursor, '0');
});

test('notifications include origin, author and type even when the submitted event date was backdated', async () => {
  const rows = [{ id: 26, tienda_id: 3, registrado_por: 7, fecha: '2026-10-01T09:00:00Z', tipo: 'requerimiento', area: 'caja', observacion: 'Revisar puerta' }];
  const { domain, calls } = fixture({ rows });
  const result = await domain.notifications({ queryStringParameters: { after: '25' } }, admin);
  assert.equal(result.cursor, '26'); assert.equal(result.events[0].store, 'ALIPIO');
  assert.equal(result.events[0].author, 'Personal Seguridad'); assert.equal(result.events[0].type_label, 'Requerimiento');
  assert.equal(result.events[0].description, 'Revisar puerta');
  assert.ok(calls.some(call => call[0] === 'gt' && call[1] === 'id' && call[2] === '25'));
});

test('feed keeps the cursor on empty reads and marks full batches for subsequent delivery', async () => {
  assert.deepEqual(await fixture().domain.notifications({ queryStringParameters: { after: '26' } }, admin), { events: [], cursor: '26', more: false });
  const rows = Array.from({ length: 50 }, (_, i) => ({ id: i + 27, tienda_id: 3, registrado_por: 7, tipo: 'alerta', area: 'caja' }));
  const result = await fixture({ rows }).domain.notifications({ queryStringParameters: { after: '26' } }, admin);
  assert.equal(result.more, true); assert.equal(result.cursor, '76'); assert.equal(result.events.length, 50);
});

test('notifications reject other roles, invalid cursors and database errors', async () => {
  const { domain } = fixture();
  await assert.rejects(domain.notifications({}, { rol: 'seguridad' }), { status: 403 });
  for (const after of ['NaN', '-1', '1.5', '9007199254740993']) await assert.rejects(domain.notifications({ queryStringParameters: { after } }, admin), { status: 400 });
  await assert.rejects(fixture({ databaseError: new Error('database unavailable') }).domain.notifications({}, admin), /database unavailable/);
  assert.equal(allowsSectionRequest(admin, 'GET', '/security-app/notifications'), true);
  assert.equal(allowsSectionRequest({ ...admin, secciones_permitidas: [] }, 'GET', '/security-app/notifications'), false);
  assert.equal(allowsSectionRequest(admin, 'POST', '/security-app/notifications'), false);
});
