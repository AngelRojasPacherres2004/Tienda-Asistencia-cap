import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createTikTokAttempt, consumeTikTokState, exchangeTikTokCode, fetchTikTokProfile, TIKTOK_SCOPES} from '../netlify/lib/tiktok-oauth.js';
const attempt = () => createTikTokAttempt('sandbox_example_key', 'http://127.0.0.1:8789/callback', 100);
test('OAuth limita el retorno a loopback, solicita lectura y usa PKCE de TikTok', () => {
  assert.throws(() => createTikTokAttempt('sandbox_example_key', 'https://otro.example/callback'));
  const a = attempt(), url = new URL(a.authorizationUrl);
  assert.deepEqual(url.searchParams.get('scope').split(','), TIKTOK_SCOPES);
  assert.equal(url.searchParams.get('code_challenge'), createHash('sha256').update(a.verifier).digest('hex'));
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.notEqual(a.state, attempt().state);
});
test('el estado rechaza falsificaciones, vencimiento y reutilización', () => {
  const a = attempt();
  assert.equal(consumeTikTokState(a, 'otro', 101), false);
  assert.equal(consumeTikTokState(a, a.state, 102), true);
  assert.equal(consumeTikTokState(a, a.state, 103), false);
  const b = attempt();
  assert.equal(consumeTikTokState(b, b.state, b.expiresAt), false);
});
test('el intercambio conserva PKCE y no muestra secretos en errores de TikTok', async () => {
  let options;
  await assert.rejects(exchangeTikTokCode({clientKey:'key', clientSecret:'secret-private', code:'code-private', attempt:attempt(),
    fetchImpl:async (_url, opts) => {options = opts; return new Response(JSON.stringify({error:'secret-private code-private'}), {status:400});}}),
    error => !error.message.includes('secret-private') && !error.message.includes('code-private'));
  assert.ok(options.body.get('code_verifier'));
  assert.equal(options.body.get('redirect_uri'), 'http://127.0.0.1:8789/callback');
});
test('los datos ausentes no se convierten en cero y errores no simulan perfiles válidos', async () => {
  const profile = await fetchTikTokProfile('test', async () => Response.json({data:{user:{open_id:'account',follower_count:0}},error:{code:'ok'}}));
  assert.equal(profile.followers, 0);
  assert.equal(profile.likes, null);
  await assert.rejects(fetchTikTokProfile('test', async () => Response.json({error:{code:'access_token_invalid'}})));
});
