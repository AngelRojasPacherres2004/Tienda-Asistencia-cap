// Bootstrap OAuth de pruebas: escucha solo en loopback y no publica credenciales.
import http from 'node:http';
import {readFile, writeFile, mkdir, rename} from 'node:fs/promises';
import {loadEnvFile} from 'node:process';
import {createTikTokAttempt, consumeTikTokState, exchangeTikTokCode, fetchTikTokProfile} from '../netlify/lib/tiktok-oauth.js';
import {encryptMetaToken} from '../netlify/lib/meta-connection.js';

loadEnvFile('.env.tiktok.local');
const {TIKTOK_CLIENT_KEY: clientKey, TIKTOK_CLIENT_SECRET: clientSecret, JWT_SECRET: encryptionKey} = process.env;
if (!clientSecret || !encryptionKey) throw new Error('Faltan las credenciales locales o la clave de cifrado del proyecto.');
const attempt = createTikTokAttempt(clientKey, process.env.TIKTOK_REDIRECT_URI);
const output = '.etl_work/tiktok-connection.json';
let busy = false;
const send = (res, status, text) => {
  res.writeHead(status, {'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff'});
  res.end(text);
};
const server = http.createServer(async (req, res) => {
  try {
    if (req.headers.host !== '127.0.0.1:8789' || req.method !== 'GET') return send(res, 400, 'Solicitud local no válida.');
    const url = new URL(req.url, 'http://127.0.0.1:8789');
    if (url.pathname === '/health') return send(res, 200, 'Receptor local de TikTok disponible.');
    if (url.pathname === '/connect') {
      if (attempt.used || Date.now() >= attempt.expiresAt) return send(res, 410, 'La solicitud venció. Reinicia el conector.');
      res.writeHead(302, {Location: attempt.authorizationUrl, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer'});
      return res.end();
    }
    if (url.pathname !== '/callback') return send(res, 404, 'Ruta no encontrada.');
    if (busy || !consumeTikTokState(attempt, url.searchParams.get('state'))) return send(res, 400, 'La autorización no corresponde a esta solicitud o ya venció.');
    if (url.searchParams.has('error')) return send(res, 400, 'TikTok no autorizó el acceso. No se guardó una conexión nueva.');
    const code = url.searchParams.get('code');
    if (!code || code.length > 8192) return send(res, 400, 'Falta un código de autorización válido.');
    busy = true;
    const token = await exchangeTikTokCode({clientKey, clientSecret, code, attempt});
    const profile = await fetchTikTokProfile(token.access_token);
    if (profile.id !== token.open_id) throw new Error('TikTok devolvió una cuenta diferente de la autorizada.');
    let previous;
    try {previous = JSON.parse(await readFile(output, 'utf8'));} catch (error) {if (error.code !== 'ENOENT') throw error;}
    if (previous?.profile?.id && previous.profile.id !== profile.id) throw new Error('Ya existe una conexión para otra cuenta. No se reemplazó.');
    await mkdir('.etl_work', {recursive: true});
    await writeFile(output + '.tmp', JSON.stringify({profile, fetchedAt: new Date().toISOString(),
      token_encrypted: encryptMetaToken(JSON.stringify(token), encryptionKey)}, null, 2), {mode: 0o600});
    await rename(output + '.tmp', output);
    console.log('TikTok autorizado. Perfil y estadísticas comprobados; token cifrado guardado localmente.');
    send(res, 200, 'TikTok conectado para pruebas. Se comprobó el perfil y sus estadísticas. Puedes cerrar esta pestaña.');
    server.close();
  } catch {
    // No incluir respuestas de terceros, códigos o tokens en logs o en la página.
    send(res, 502, 'No se pudo completar la conexión. No se guardó un token nuevo. Reinicia el conector para volver a intentarlo.');
    console.error('TikTok: no se pudo validar o guardar la conexión.');
  }
});
server.requestTimeout = 35000;
server.on('error', () => {console.error('No se pudo abrir el receptor local de TikTok.'); process.exitCode = 1;});
server.listen(8789, '127.0.0.1', () => console.log('Autorizar TikTok: http://127.0.0.1:8789/connect (válido por 10 minutos).'));
setTimeout(() => server.close(), 10 * 60 * 1000).unref();
