import { SECURITY_APP_BUCKET, SECURITY_APP_MANIFEST, validateSecurityRelease, validVersionCode, requiresSecurityUpdate } from '../../shared/security-app.js';
import { observationTypes, securityAreas } from '../../shared/security-logs.js';

export function createSecurityAppDomain({ supabase, httpError, dbError }) {
  async function currentRelease() {
    const result = await supabase.storage.from(SECURITY_APP_BUCKET).download(SECURITY_APP_MANIFEST);
    if (result.error) throw httpError('La aplicación aún no tiene una versión publicada. Contacta a Sistemas.', 503);
    try { return validateSecurityRelease(JSON.parse(await result.data.text())); }
    catch { throw httpError('No se pudo verificar la versión publicada. Contacta a Sistemas.', 503); }
  }

  async function releaseInfo(installedCode) {
    if (!validVersionCode(installedCode)) throw httpError('Versión de aplicación no válida.', 400);
    const release = await currentRelease();
    const signed = await supabase.storage.from(SECURITY_APP_BUCKET).createSignedUrl(release.apk_path, 600);
    if (signed.error) throw dbError(signed.error);
    return { ...release, required: requiresSecurityUpdate(release, installedCode), apk_url: signed.data.signedUrl };
  }

  async function enforceVersion(installedCode) {
    if (!validVersionCode(installedCode)) throw httpError('Versión de aplicación no válida.', 400);
    if (requiresSecurityUpdate(await currentRelease(), installedCode)) {
      throw Object.assign(httpError('Actualiza la aplicación de Seguridad para continuar.', 426), { code: 'SECURITY_APP_UPDATE_REQUIRED' });
    }
  }

  async function notifications(event, user) {
    if (user.rol !== 'administrador_seguridad') throw httpError('Esta aplicación es para el administrador de Seguridad.', 403);
    const after = event.queryStringParameters?.after;
    if (after != null && (!/^\d+$/.test(after) || !Number.isSafeInteger(Number(after)))) throw httpError('Cursor de avisos no válido.', 400);
    const table = () => supabase.from('seguridad_observaciones_tienda');
    // On first activation establish a baseline. Old observations remain in the panel,
    // but must not be announced as if they had just been created.
    if (after == null) {
      const result = await table().select('id').order('id', { ascending: false }).limit(1);
      if (result.error) throw dbError(result.error);
      return { events: [], cursor: String(result.data?.[0]?.id || 0), more: false };
    }
    const result = await table().select('id,tienda_id,registrado_por,fecha,tipo,area,observacion')
      .gt('id', after).order('id', { ascending: true }).limit(50);
    if (result.error) throw dbError(result.error);
    const rows = result.data || [];
    if (!rows.length) return { events: [], cursor: after, more: false };
    const [stores, authors] = await Promise.all([
      supabase.from('tiendas').select('id,nombre').in('id', [...new Set(rows.map(row => row.tienda_id))]),
      supabase.from('usuarios').select('id,nombres,apellidos').in('id', [...new Set(rows.map(row => row.registrado_por).filter(Boolean))]),
    ]);
    if (stores.error || authors.error) throw dbError(stores.error || authors.error);
    const storeNames = new Map((stores.data || []).map(row => [row.id, row.nombre]));
    const authorNames = new Map((authors.data || []).map(row => [row.id, [row.nombres, row.apellidos].filter(Boolean).join(' ')]));
    return { cursor: String(rows.at(-1).id), more: rows.length === 50,
      events: rows.map(row => ({ id: String(row.id), store_id: row.tienda_id, store: storeNames.get(row.tienda_id) || 'Tienda sin nombre',
        type: row.tipo, type_label: observationTypes[row.tipo] || row.tipo, area: securityAreas[row.area] || row.area,
        occurred_at: row.fecha, author: authorNames.get(row.registrado_por) || 'Personal de Seguridad', description: row.observacion })) };
  }

  return { releaseInfo, enforceVersion, notifications };
}
