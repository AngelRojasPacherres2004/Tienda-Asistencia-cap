import {createHash, randomBytes, timingSafeEqual} from 'node:crypto';

export const TIKTOK_SCOPES = ['user.info.basic', 'user.info.stats', 'video.list'];
export function createTikTokAttempt(clientKey, redirectUri, now = Date.now()) {
  const uri = new URL(redirectUri);
  if (uri.origin !== 'http://127.0.0.1:8789' || uri.pathname !== '/callback' || uri.search || uri.hash) {
    throw new Error('El retorno local de TikTok no es válido.');
  }
  if (!/^[a-zA-Z0-9_-]{10,200}$/.test(clientKey || '')) throw new Error('Falta la clave de la aplicación de pruebas.');
  const state = randomBytes(32).toString('hex');
  const verifier = randomBytes(48).toString('base64url');
  const auth = new URL('https://www.tiktok.com/v2/auth/authorize/');
  auth.search = new URLSearchParams({client_key: clientKey, response_type: 'code',
    scope: TIKTOK_SCOPES.join(','), redirect_uri: redirectUri, state,
    code_challenge: createHash('sha256').update(verifier).digest('hex'), code_challenge_method: 'S256'}).toString();
  return {state, verifier, redirectUri, expiresAt: now + 10 * 60 * 1000, used: false, authorizationUrl: auth.href};
}

export function consumeTikTokState(attempt, state, now = Date.now()) {
  if (!attempt || attempt.used || now >= attempt.expiresAt || typeof state !== 'string') return false;
  const expected = Buffer.from(attempt.state), received = Buffer.from(state);
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) return false;
  attempt.used = true;
  return true;
}

export async function exchangeTikTokCode({clientKey, clientSecret, code, attempt, fetchImpl = fetch}) {
  const response = await fetchImpl('https://open.tiktokapis.com/v2/oauth/token/', {
    method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'},
    body: new URLSearchParams({client_key: clientKey, client_secret: clientSecret, code,
      grant_type: 'authorization_code', redirect_uri: attempt.redirectUri, code_verifier: attempt.verifier}),
    signal: AbortSignal.timeout(15000),
  });
  const data = await response.json();
  if (!response.ok || data.error || typeof data.access_token !== 'string' || !data.access_token || typeof data.open_id !== 'string') {
    throw new Error('TikTok no entregó un token válido. Revisa la autorización de la cuenta de pruebas.');
  }
  const granted = new Set(String(data.scope || '').split(',').map(x => x.trim()));
  if (TIKTOK_SCOPES.some(scope => !granted.has(scope))) throw new Error('No se concedieron todos los permisos de lectura solicitados.');
  return data;
}

export async function fetchTikTokProfile(accessToken, fetchImpl = fetch) {
  const url = new URL('https://open.tiktokapis.com/v2/user/info/');
  url.searchParams.set('fields', 'open_id,display_name,avatar_url,follower_count,following_count,likes_count,video_count');
  const response = await fetchImpl(url, {headers: {Authorization: `Bearer ${accessToken}`}, signal: AbortSignal.timeout(15000)});
  const data = await response.json();
  if (!response.ok || (data.error?.code && data.error.code !== 'ok') || !data.data?.user?.open_id) {
    throw new Error('No se pudo consultar el perfil de TikTok con los permisos concedidos.');
  }
  const source = data.data.user;
  const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
  return {id: source.open_id, name: source.display_name || 'TikTok',
    followers: count(source.follower_count), following: count(source.following_count),
    likes: count(source.likes_count), videos: count(source.video_count)};
}
