import test from 'node:test';
import assert from 'node:assert/strict';
import { api, clearApiCache, setStoreContext } from '../src/lib/api.js';

test('un fallo de conexión al guardar explica cómo evitar un registro duplicado', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  try {
    await assert.rejects(api('/incidencias', { method: 'POST', body: {} }), /Revisa la lista antes de volver a enviarlo/);
  } finally {
    globalThis.fetch = originalFetch;
    clearApiCache();
  }
});

const jsonResponse = (payload, status = 200) => new Response(JSON.stringify(payload), {
  status,
  headers: { 'Content-Type': 'application/json' },
});

test('agrupa consultas GET iguales mientras la primera sigue cargando', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    await new Promise(resolve => setTimeout(resolve, 20));
    return jsonResponse({ rows: [1, 2, 3] });
  };
  clearApiCache();
  setStoreContext(null);
  try {
    const [first, second] = await Promise.all([
      api('/catalogo', { cacheTtlMs: 0 }),
      api('/catalogo', { cacheTtlMs: 0 }),
    ]);
    assert.equal(calls, 1);
    assert.deepEqual(first, second);
  } finally {
    globalThis.fetch = originalFetch;
    clearApiCache();
  }
});

test('reutiliza lecturas recientes e invalida la caché después de una escritura', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (_url, options = {}) => {
    calls += 1;
    return jsonResponse({ call: calls, method: options.method || 'GET' });
  };
  clearApiCache();
  setStoreContext(null);
  try {
    const first = await api('/tiendas');
    const cached = await api('/tiendas');
    assert.equal(calls, 1);
    assert.equal(cached.call, first.call);
    await api('/tiendas', { method: 'POST', body: { nombre: 'Nueva' } });
    const refreshed = await api('/tiendas');
    assert.equal(calls, 3);
    assert.notEqual(refreshed.call, first.call);
  } finally {
    globalThis.fetch = originalFetch;
    clearApiCache();
  }
});

test('reintenta una lectura ante un fallo transitorio del servidor', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return calls === 1 ? jsonResponse({ error: 'Temporal' }, 503) : jsonResponse({ ok: true });
  };
  clearApiCache();
  setStoreContext(null);
  try {
    assert.deepEqual(await api('/resumen', { cacheTtlMs: 0 }), { ok: true });
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
    clearApiCache();
  }
});

test('la app envía su versión y abre la actualización cuando el servidor exige una nueva', async () => {
  const originalFetch = globalThis.fetch, originalWindow = globalThis.window;
  let checked = 0, version;
  globalThis.window = { AsisteSecurity: { versionCode: () => 2, checkVersion: () => checked++ } };
  globalThis.fetch = async (_url, options) => {
    version = options.headers['X-Security-App-Version'];
    return jsonResponse({ code: 'SECURITY_APP_UPDATE_REQUIRED', error: 'Actualiza la app' }, 426);
  };
  clearApiCache(); setStoreContext(null);
  try {
    await assert.rejects(api('/seguridad-central', { retry: false }), { status: 426 });
    assert.equal(version, '2'); assert.equal(checked, 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) delete globalThis.window; else globalThis.window = originalWindow;
    clearApiCache();
  }
});
