import { createSecurityDomain } from '../../../netlify/domains/security.js';
import { createSecurityAppDomain } from '../../../netlify/domains/security-app.js';
import { csvLine } from '../../../shared/annualReports.js';
import { businessDate, addDays } from '../../../shared/metrics.js';
import { validSecurityDate } from '../../../shared/security-logs.js';
import { isSecurityIncident } from '../../../shared/securityIncidents.js';
import { canAccessSection } from '../../../shared/section-catalog.js';
import { formatExcelWorkbook } from '../../../shared/excelPresentation.js';
import { Buffer } from 'node:buffer';

export function createSecurityEdgeHandler({ db, jwt, comparePassword, signingKey, now = () => Date.now() }) {
  const httpError = (message, status) => Object.assign(new Error(message), { status });
  const dbError = () => httpError('No se pudo consultar la información de Seguridad.', 503);
  const todayISO = () => businessDate(new Date(now()));
  const fetchAllReportPages = async request => {
    const rows = [];
    for (let offset = 0; ; offset += 1000) {
      const result = await request.range(offset, offset + 999);
      if (result.error) throw dbError(result.error);
      rows.push(...result.data);
      if (result.data.length < 1000) return rows;
    }
  };
  const app = createSecurityAppDomain({ supabase: db, httpError, dbError });
  const reports = createSecurityDomain({ supabase: db, httpError, dbError, todayISO,
    createExcelWorkbook: async () => { const { default: ExcelJS } = await import('npm:exceljs@4.4.0'); return new ExcelJS.Workbook(); },
    excelResponse: async (workbook, filename) => { formatExcelWorkbook(workbook); return {statusCode:200,headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':`attachment; filename="${filename}"`},body:Buffer.from(await workbook.xlsx.writeBuffer()).toString('base64'),isBase64Encoded:true}; },
    isISODate: validSecurityDate, fetchAllReportPages, isSecurityIncident, csvLine, businessDate,
    formatLimaTime: value => new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value)),
    humanize: value => String(value || '').replaceAll('_', ' '),
  });
  const attempts = new Map();
  const publicUser = row => ({ id: row.id, usuario: row.usuario, nombres: row.nombres, apellidos: row.apellidos,
    rol: row.rol, tienda_id: null, secciones_permitidas: row.secciones_permitidas ?? null,
    cambio_credenciales_pendiente: Boolean(row.cambio_credenciales_pendiente) });
  const selectAccount = 'id,usuario,nombres,apellidos,password,rol,estado,secciones_permitidas,cambio_credenciales_pendiente,credenciales_actualizadas_en';
  const allowed = row => row?.rol === 'administrador_seguridad' && row.estado === 'activo' && canAccessSection(row, 'seguridad-central');

  return async request => {
    const origin = request.headers.get('origin');
    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Vary': 'Origin',
      'Access-Control-Allow-Headers': 'authorization,content-type,x-security-app-version', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' };
    if (origin && origin !== 'https://appassets.androidplatform.net') return new Response('{"error":"Origen no autorizado."}', { status: 403, headers });
    if (origin) { headers['Access-Control-Allow-Origin'] = origin; headers['Access-Control-Allow-Credentials'] = 'true'; }
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers });
    try {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
      const url = new URL(request.url);
      const path = url.pathname.replace(/^.*\/security-admin(?=\/|$)/, '') || '/';
      const query = Object.fromEntries(url.searchParams);
      if (path === '/security-app/release' && request.method === 'GET') return json(200, await app.releaseInfo(query.version_code));
      if (path === '/security-app/download' && request.method === 'GET') {
        const release = await app.releaseInfo(query.version_code || '1');
        return new Response(null, { status: 302, headers: { ...headers, Location: release.apk_url } });
      }
      if (path === '/auth/login' && request.method === 'POST') {
        if (Number(request.headers.get('content-length')) > 4096) throw httpError('Solicitud demasiado grande.', 413);
        const raw = await request.text(); if (raw.length > 4096) throw httpError('Solicitud demasiado grande.', 413);
        let body; try { body = JSON.parse(raw); } catch { throw httpError('Datos de acceso no válidos.', 400); }
        const username = String(body.usuario || '').trim().toLowerCase(), password = String(body.password || '');
        if (!/^[a-z0-9][a-z0-9._-]{1,48}$/.test(username) || !password || password.length > 256) throw httpError('Usuario o contraseña incorrectos.', 401);
        // Best-effort per-instance throttling. The gateway must retain its platform
        // rate limits; this map is not a distributed lock or a durable login ledger.
        const key = username;
        const previous = attempts.get(key);
        const attempt = previous && previous.until > now() ? previous : { count: 0, until: now() + 900000 };
        if (attempt.count >= 8) throw httpError('Espera unos minutos antes de volver a intentar.', 429);
        if (attempts.size > 10000) for (const [id, value] of attempts) if (value.until <= now()) attempts.delete(id);
        attempt.count++; attempts.set(key, attempt);
        const result = await db.from('usuarios').select(selectAccount).eq('usuario', username).maybeSingle();
        if (result.error) throw dbError(result.error);
        const row = result.data;
        if (!allowed(row) || !/^\$2[aby]\$/.test(row.password || '') || !await comparePassword(password, row.password)) throw httpError('Usuario o contraseña incorrectos.', 401);
        if (row.cambio_credenciales_pendiente) throw httpError('Sistemas debe actualizar tus credenciales antes de entrar.', 403);
        attempts.delete(key);
        const token = jwt.sign({ sub: String(row.id), credentials: row.credenciales_actualizadas_en || null }, signingKey,
          { algorithm: 'HS256', issuer: 'asiste-security-edge', audience: 'asiste-security-android' });
        return json(200, { token, user: publicUser(row) });
      }
      const bearer = request.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1];
      if (!bearer) throw httpError('Inicia sesión para continuar.', 401);
      let claims;
      try { claims = jwt.verify(bearer, signingKey, { algorithms: ['HS256'], issuer: 'asiste-security-edge', audience: 'asiste-security-android' }); }
      catch { throw httpError('Tu sesión expiró. Inicia sesión nuevamente.', 401); }
      if (!/^\d+$/.test(claims.sub)) throw httpError('Sesión no válida.', 401);
      const account = await db.from('usuarios').select(selectAccount).eq('id', Number(claims.sub)).maybeSingle();
      if (account.error) throw dbError(account.error);
      if (!allowed(account.data) || (account.data.credenciales_actualizadas_en || null) !== claims.credentials) throw httpError('Tu acceso cambió. Inicia sesión nuevamente.', 401);
      const user = publicUser(account.data);
      if (user.cambio_credenciales_pendiente) throw httpError('Sistemas debe actualizar tus credenciales antes de entrar.', 403);
      if (path === '/auth/me' && request.method === 'GET') return json(200, { user });
      if (path === '/auth/logout' && request.method === 'POST') return json(200, { ok: true });
      await app.enforceVersion(request.headers.get('x-security-app-version'));
      if (request.method !== 'GET') throw httpError('Esta aplicación permite consultar información.', 405);
      const event = { queryStringParameters: query };
      if (path === '/security-app/notifications') return json(200, await app.notifications(event, user));
      if (path === '/seguridad-central') {
        const report = await reports.securityAdminReport(event);
        return report.statusCode ? new Response(report.isBase64Encoded ? Buffer.from(report.body, 'base64') : report.body, { status: report.statusCode, headers: { ...headers, ...report.headers } }) : json(200, report);
      }
      if (path === '/trafico/matriz') {
        const from = query.desde || addDays(todayISO(), -6), to = query.hasta || todayISO();
        if (!validSecurityDate(from) || !validSecurityDate(to) || to < from || (Date.parse(to) - Date.parse(from)) / 86400000 > 365) throw httpError('Selecciona un período de hasta 366 días.', 400);
        if (query.tienda_id && (!/^\d+$/.test(query.tienda_id) || Number(query.tienda_id) < 1 || !Number.isSafeInteger(Number(query.tienda_id)))) throw httpError('Tienda no válida.', 400);
        let records = db.from('trafico_tienda').select('id,tienda_id,fecha,rango_hora,cantidad,observaciones,tiendas(nombre)').gte('fecha', from).lte('fecha', to);
        if (query.tienda_id) records = records.eq('tienda_id', Number(query.tienda_id));
        return json(200, { desde: from, hasta: to, alcance: query.tienda_id ? 'tienda' : 'consolidado', registros: await fetchAllReportPages(records.order('fecha', { ascending: false }).order('rango_hora').order('id')) });
      }
      return json(404, { error: 'Ruta no encontrada.' });
    } catch (error) { return json(error.status || 500, { error: error.status ? error.message : 'No se pudo completar la consulta.', ...(error.code ? { code: error.code } : {}) }); }
  };
}
