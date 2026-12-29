import test from 'node:test';
import assert from 'node:assert/strict';
import { commercialAdviceCompletion } from '../netlify/lib/commercial-ai-fallback.js';
const prompt = [{ role: 'user', content: 'CONFIDENCIAL ventas S/ 987654 tienda PRIVADA' }];
const okChat = text => ({ ok: true, json: async () => ({ choices: [{ message: { content: text } }] }) });

test('Groq normal no llama respaldos', async () => {
  const calls = [];
  const result = await commercialAdviceCompletion({ prompt, groqKey: 'fake', env: { GEMINI_API_KEY: 'fake' }, now: () => 1e15,
    fetcher: async (url, args) => { calls.push(url); assert.deepEqual(JSON.parse(args.body).messages, prompt); return okChat('Consejo'); } });
  assert.equal(result.provider, 'groq'); assert.equal(calls.length, 1);
});

test('429 activa Gemini sin contexto privado ni historial y sin guardar interacción', async () => {
  const calls = [];
  const result = await commercialAdviceCompletion({ prompt, groqKey: 'fake', env: { GEMINI_API_KEY: 'fake' }, now: () => 2e15,
    fetcher: async (url, args) => {
      calls.push(url);
      if (url.includes('groq.com')) return { ok: false, status: 429, headers: new Headers() };
      const body = JSON.parse(args.body);
      assert.equal(body.store, false); assert.equal(body.model, 'gemini-3.5-flash-lite');
      assert.doesNotMatch(args.body, /CONFIDENCIAL|987654|PRIVADA/);
      return { ok: true, json: async () => ({ steps: [{ type: 'thought', summary: [{ type: 'text', text: 'NEVER SHOW' }] },
        { type: 'model_output', content: [{ type: 'text', text: 'Orientación' }] }] }) };
    } });
  assert.equal(result.provider, 'gemini'); assert.equal(result.generalOnly, true); assert.equal(calls.length, 2);
  assert.match(result.answer, /no se han enviado/); assert.doesNotMatch(result.answer, /NEVER SHOW/);
});

test('Gemini agotado pasa solo al router gratuito, sin datos internos', async () => {
  const calls = [];
  const result = await commercialAdviceCompletion({ prompt, env: { GEMINI_API_KEY: 'fake', OPENROUTER_API_KEY: 'fake', OPENAI_API_KEY: 'must-not-use' },
    fetcher: async (url, args) => {
      calls.push(url); assert.doesNotMatch(args.body, /CONFIDENCIAL|987654|PRIVADA/);
      if (url.includes('googleapis')) return { ok: false, status: 429 };
      const body = JSON.parse(args.body); assert.equal(body.model, 'openrouter/free'); assert.equal(body.models, undefined);
      assert.equal(body.plugins, undefined); return okChat('Consejo general');
    } });
  assert.equal(result.provider, 'openrouter'); assert.equal(calls.length, 2);
});

test('ambos respaldos agotados pausa sin llamadas de pago', async () => {
  let calls = 0;
  await assert.rejects(() => commercialAdviceCompletion({ prompt, env: { GEMINI_API_KEY: 'fake', OPENROUTER_API_KEY: 'fake' },
    fetcher: async url => { calls++; assert.ok(!url.includes('openai.com')); return { ok: false, status: 429 }; } }), /servicios gratuitos/);
  assert.equal(calls, 2);
});

test('clave OpenAI no permite gasto ni se utiliza como respaldo', async () => {
  await assert.rejects(() => commercialAdviceCompletion({ prompt, env: { OPENAI_API_KEY: 'ignored' },
    fetcher: async () => { assert.fail('No debe llamar proveedor de pago'); } }), /faltan las claves/);
});
