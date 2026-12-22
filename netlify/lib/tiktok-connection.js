import {randomUUID} from 'node:crypto';
import {encryptMetaToken, decryptMetaToken} from './meta-connection.js';
import {TIKTOK_SCOPES} from './tiktok-oauth.js';
const failure = (message, status = 503) => Object.assign(new Error(message), {status});

export async function refreshTikTokToken(connection, fetchImpl = fetch, now = Date.now()) {
  if (!connection.refreshToken || connection.refreshExpiresAt <= now) throw failure('La autorización de TikTok venció. Vuelve a conectar la cuenta.', 401);
  const response = await fetchImpl('https://open.tiktokapis.com/v2/oauth/token/', {
    method:'POST', headers:{'Content-Type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams({client_key:connection.clientKey, client_secret:connection.clientSecret,
      grant_type:'refresh_token', refresh_token:connection.refreshToken}), signal:AbortSignal.timeout(12000),
  });
  const token = await response.json();
  if (!response.ok || token.error || !token.access_token || !token.refresh_token || token.open_id !== connection.openId ||
      !Number.isFinite(token.expires_in) || token.expires_in <= 0 || !Number.isFinite(token.refresh_expires_in) || token.refresh_expires_in <= 0 ||
      TIKTOK_SCOPES.some(scope => !String(token.scope || '').split(',').includes(scope))) {
    throw failure('No se pudo renovar la autorización de TikTok. Revisa la conexión de la cuenta.', 502);
  }
  return {...connection, accessToken:token.access_token, refreshToken:token.refresh_token, scope:token.scope,
    expiresAt:now+token.expires_in*1000, refreshExpiresAt:now+token.refresh_expires_in*1000};
}

export async function resolveTikTokConnection(db, secret, fetchImpl = fetch, now = Date.now()) {
  const {data:row,error} = await db.from('marketing_tiktok_connection').select('*').eq('id',true).maybeSingle();
  if (error) throw failure('No se pudo consultar la conexión con TikTok.');
  if (!row) throw failure('TikTok todavía no está conectado.');
  let connection;
  try {connection=JSON.parse(decryptMetaToken(row.connection_encrypted,secret));} catch {throw failure('No se pudo abrir la conexión con TikTok.');}
  if (!connection.accessToken || connection.openId !== row.account_id || !Number.isFinite(connection.expiresAt)) throw failure('La conexión con TikTok está incompleta.');
  if (connection.expiresAt > now+5*60*1000) return connection;
  // Lease atómica: evita rotar el mismo refresh token desde varios servidores.
  const lock=randomUUID();
  const {data:claimed,error:claimError}=await db.from('marketing_tiktok_connection')
    .update({refresh_lock_id:lock,refresh_locked_until:new Date(now+60000).toISOString()})
    .eq('id',true).eq('updated_at',row.updated_at)
    .or(`refresh_locked_until.is.null,refresh_locked_until.lt.${new Date(now).toISOString()}`).select('id').maybeSingle();
  if (claimError) throw failure('No se pudo actualizar la conexión con TikTok.');
  if (!claimed) {
    if (connection.expiresAt > now+30000) return connection;
    throw failure('TikTok está renovando la conexión. Intenta actualizar en unos segundos.');
  }
  try {
    const refreshed=await refreshTikTokToken(connection,fetchImpl,now);
    const {data:saved,error:saveError}=await db.from('marketing_tiktok_connection')
      .update({connection_encrypted:encryptMetaToken(JSON.stringify(refreshed),secret),updated_at:new Date(now).toISOString(),refresh_lock_id:null,refresh_locked_until:null})
      .eq('id',true).eq('refresh_lock_id',lock).select('id').maybeSingle();
    if (saveError || !saved) throw failure('No se pudo guardar la renovación de TikTok.');
    return refreshed;
  } finally {
    await db.from('marketing_tiktok_connection').update({refresh_lock_id:null,refresh_locked_until:null}).eq('id',true).eq('refresh_lock_id',lock);
  }
}
