import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { createSecurityEdgeHandler } from '../supabase/functions/security-admin/handler.js';
import { SECURITY_APP_ID } from '../shared/security-app.js';

function fixture() {
  const account = { id: 316, usuario: 'administradorseguridad', password: '$2b$12$test', nombres: 'Administrador', rol: 'administrador_seguridad', estado: 'activo', credenciales_actualizadas_en: null };
  const calls = [];
  const db = {
    storage: { from() { return { download: async () => ({ data: { text: async () => JSON.stringify({ application_id: SECURITY_APP_ID, version_code: 3, min_version_code: 3, version_name: '1.0.2', apk_path: 'android/3/seguridad.apk', sha256: 'a'.repeat(64), size_bytes: 100 }) } }), createSignedUrl: async () => ({ data: { signedUrl: 'https://example.invalid/app.apk' } }) }; } },
    from(table) { return { select() { return this; }, eq(key, value) { calls.push([table, key, value]); return this; },
      gte() { return this; }, lte() { return this; }, gt() { return this; }, order() { return this; }, limit() { return this; },
      maybeSingle: async () => ({ data: account }), range: async () => ({ data: [], count: 0 }),
      then(resolve, reject) { return Promise.resolve({ data: [], count: 0 }).then(resolve, reject); } }; },
  };
  const handler = createSecurityEdgeHandler({ db, jwt, signingKey: 'test-only-signing-key-never-a-production-key', comparePassword: async value => value === '123' });
  const call = (path, { token, method = 'GET', body, version = '3', origin } = {}) => handler(new Request(`https://example.supabase.co/functions/v1/security-admin${path}`, {
    method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(version ? { 'X-Security-App-Version': version } : {}), ...(origin ? { Origin: origin } : {}) }, body: body == null ? undefined : JSON.stringify(body),
  }));
  const login = async () => { const response = await call('/auth/login', { method: 'POST', body: { usuario: account.usuario, password: '123' } }); assert.equal(response.status, 200); return (await response.json()).token; };
  return { account, calls, call, login };
}

test('Edge login issues its own app session without exposing hashes or server keys', async () => {
  const { call } = fixture();
  const response = await call('/auth/login', { method: 'POST', body: { usuario: 'administradorseguridad', password: '123' } });
  assert.equal(response.status, 200); const result = await response.json();
  assert.ok(result.token); assert.equal(result.user.id, 316); assert.equal(result.user.password, undefined);
  assert.equal(jwt.decode(result.token).exp, undefined, 'La sesión Android no vence por tiempo');
  assert.equal((await call('/auth/me', { token: result.token })).status, 200);
});

test('anonymous, forged and revoked sessions cannot read the admin panel', async () => {
  const { call, login, account } = fixture();
  assert.equal((await call('/seguridad-central')).status, 401);
  assert.equal((await call('/auth/me', { token: 'forged' })).status, 401);
  const token = await login(); account.estado = 'inactivo';
  assert.equal((await call('/security-app/notifications', { token })).status, 401);
  account.estado = 'activo'; account.credenciales_actualizadas_en = '2026-12-02';
  assert.equal((await call('/auth/me', { token })).status, 401);
});

test('wrong roles, passwords and removed section permissions cannot sign in', async () => {
  const { call, account } = fixture();
  const login = password => call('/auth/login', { method: 'POST', body: { usuario: account.usuario, password } });
  assert.equal((await login('wrong')).status, 401);
  account.rol = 'seguridad'; assert.equal((await login('123')).status, 401);
  account.rol = 'administrador_seguridad'; account.secciones_permitidas = [];
  assert.equal((await login('123')).status, 401);
});

test('versions block old apps and the matrix uses only the requested store', async () => {
  const { call, login, calls } = fixture(); const token = await login();
  assert.equal((await call('/trafico/matriz', { token, version: '2' })).status, 426);
  assert.equal((await call('/trafico/matriz?tienda_id=3&desde=2026-12-01&hasta=2026-12-02', { token })).status, 200);
  assert.ok(calls.some(value => value[0] === 'trafico_tienda' && value[1] === 'tienda_id' && value[2] === 3));
  assert.equal((await call('/trafico/matriz?tienda_id=NaN', { token })).status, 400);
  assert.equal((await call('/seguridad-central', { token, method: 'POST', body: {} })).status, 405);
});

test('packaged APK origin can call Edge while unrelated browser origins are rejected', async () => {
  const { call } = fixture();
  const response = await call('/security-app/release?version_code=3', { origin: 'https://appassets.androidplatform.net' });
  assert.equal(response.status, 200); assert.equal(response.headers.get('access-control-allow-origin'), 'https://appassets.androidplatform.net');
  assert.equal((await call('/security-app/release?version_code=3', { origin: 'https://unrelated.invalid' })).status, 403);
  const download = await call('/security-app/download');
  assert.equal(download.status, 302);
  assert.equal(download.headers.get('location'), 'https://example.invalid/app.apk');
});

test('repeated incorrect logins are throttled before further password checks', async () => {
  const { call } = fixture();
  for (let i = 0; i < 8; i++) assert.equal((await call('/auth/login', { method: 'POST', body: { usuario: 'administradorseguridad', password: 'wrong' } })).status, 401);
  assert.equal((await call('/auth/login', { method: 'POST', body: { usuario: 'administradorseguridad', password: 'wrong' } })).status, 429);
});
