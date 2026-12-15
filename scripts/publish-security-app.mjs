import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';
import { SECURITY_APP_ID, SECURITY_APP_BUCKET, SECURITY_APP_MANIFEST, MAX_APK_BYTES, validateSecurityRelease } from '../shared/security-app.js';

// Run with node --env-file=.env scripts/publish-security-app.mjs --apk <signed.apk> --notes "..."
const args = process.argv.slice(2);
function arg(name) { const index = args.indexOf(name); return index < 0 ? null : args[index + 1]; }
const apk = arg('--apk');
if (!apk) throw new Error('Indica --apk con el APK firmado de release.');
const sdk = process.env.ANDROID_SDK_ROOT || process.env.ANDROID_HOME;
if (!sdk) throw new Error('Configura ANDROID_SDK_ROOT para verificar el paquete y la firma antes de publicar.');
const buildTools = join(sdk, 'build-tools', '35.0.0');
const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', process.platform === 'win32' ? 'java.exe' : 'java') : 'java';
const metadata = execFileSync(join(buildTools, process.platform === 'win32' ? 'aapt.exe' : 'aapt'), ['dump', 'badging', resolve(apk)], { encoding: 'utf8' });
const match = metadata.match(/package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/);
if (!match || match[1] !== SECURITY_APP_ID) throw new Error('El APK no corresponde a Asiste Seguridad.');
const certificate = execFileSync(java, ['-jar', join(buildTools, 'lib', 'apksigner.jar'), 'verify', '--print-certs', resolve(apk)], { encoding: 'utf8' });
const certSha = certificate.match(/Signer #1 certificate SHA-256 digest: ([a-f0-9]+)/i)?.[1]?.toLowerCase();
if (!certSha) throw new Error('No se pudo verificar la firma del APK.');
const bytes = readFileSync(apk);
const code = Number(match[2]);
const release = validateSecurityRelease({ application_id: SECURITY_APP_ID, version_code: code, version_name: match[3],
  min_version_code: code, sha256: createHash('sha256').update(bytes).digest('hex'), size_bytes: bytes.length,
  certificate_sha256: certSha, apk_path: `android/${code}/seguridad.apk`,
  notes: arg('--notes') || `Asiste Seguridad ${match[3]}`, published_at: new Date().toISOString() });
if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SECRET_KEY) throw new Error('Faltan las credenciales del servidor de Supabase.');
if (code >= 3) {
  const check = await fetch(`${process.env.SUPABASE_URL}/functions/v1/security-admin/security-app/release?version_code=${code}`, { signal: AbortSignal.timeout(20000) });
  const metadata = await check.json().catch(() => ({}));
  if (!check.ok || metadata.application_id !== SECURITY_APP_ID) throw new Error('La Edge Function security-admin todavía no está disponible. No se activó una actualización que dejaría bloqueados los celulares.');
}
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const buckets = await db.storage.listBuckets(); if (buckets.error) throw buckets.error;
const bucket = buckets.data.find(item => item.id === SECURITY_APP_BUCKET);
if (!bucket) {
  const created = await db.storage.createBucket(SECURITY_APP_BUCKET, { public: false, fileSizeLimit: MAX_APK_BYTES,
    allowedMimeTypes: ['application/vnd.android.package-archive', 'application/json'] });
  if (created.error) throw created.error;
} else if (bucket.public) throw new Error('El bucket de versiones debe ser privado.');
const storage = db.storage.from(SECURITY_APP_BUCKET);
const previous = await storage.download(SECURITY_APP_MANIFEST);
if (!previous.error) {
  const old = validateSecurityRelease(JSON.parse(await previous.data.text()));
  if (code <= old.version_code) throw new Error('Incrementa version_code y version_name antes de publicar otra versión.');
  if (old.certificate_sha256 !== certSha) throw new Error('La firma cambió. Usa la misma clave de la primera versión para permitir actualizar sin desinstalar.');
} else {
  // Only a genuinely absent pointer is safe to initialize. Network/permission errors
  // must never be treated as a new installation and bypass the downgrade checks.
  const listing = await storage.list('android', { search: 'current.json' });
  if (listing.error) throw listing.error;
  if (listing.data.some(item => item.name === 'current.json')) throw previous.error;
}
const uploaded = await storage.upload(release.apk_path, bytes, { contentType: 'application/vnd.android.package-archive', upsert: false, cacheControl: '31536000' });
if (uploaded.error) throw uploaded.error;
const verification = await storage.download(release.apk_path); if (verification.error) throw verification.error;
if (createHash('sha256').update(Buffer.from(await verification.data.arrayBuffer())).digest('hex') !== release.sha256)
  throw new Error('La copia subida no coincide. No se activó la versión.');
const archived = await storage.upload(`android/${code}/release.json`, Buffer.from(JSON.stringify(release, null, 2)), { contentType: 'application/json', upsert: false });
if (archived.error) throw archived.error;
// Publish the mandatory minimum LAST: users keep their old working version until
// the new signed APK is present and its downloaded hash has been verified.
const activated = await storage.upload(SECURITY_APP_MANIFEST, Buffer.from(JSON.stringify(release, null, 2)), { contentType: 'application/json', upsert: true, cacheControl: '0' });
if (activated.error) throw activated.error;
const readback = await storage.download(SECURITY_APP_MANIFEST); if (readback.error) throw readback.error;
const confirmed = validateSecurityRelease(JSON.parse(await readback.data.text()));
if (confirmed.version_code !== code || confirmed.sha256 !== release.sha256) throw new Error('No se pudo confirmar la versión activada.');
console.log(JSON.stringify({ version: release.version_name, code, bytes: bytes.length, mandatory: true, bucket: SECURITY_APP_BUCKET, verified: true }));
