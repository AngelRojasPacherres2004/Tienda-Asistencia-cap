import { observationTypes, securityAreas, securityMovements, validSecurityDate, validSecurityTimestamp } from '../../shared/security-logs.js';

const tables = { personal: 'seguridad_control_personal', observaciones: 'seguridad_observaciones_tienda', transporte: 'seguridad_control_transporte' };
export function createSecurityLogsDomain({ supabase, bodyOf, cleanText, httpError, dbError, readAllResult, todayISO }) {
  function storeScope(user, requested) {
    if (!['seguridad', 'jefe_seguridad'].includes(user.rol)) throw httpError('No tienes acceso a estos registros de Seguridad.', 403);
    const storeId = Number(user.tienda_id);
    if (!Number.isSafeInteger(storeId) || storeId < 1) throw httpError('Tu cuenta no tiene una tienda asignada.', 403);
    if (requested != null && requested !== '' && Number(requested) !== storeId) throw httpError('Solo puedes acceder a tu tienda asignada.', 403);
    return storeId;
  }
  function tableFor(kind) {
    if (!Object.hasOwn(tables, kind)) throw httpError('Sección de Seguridad no válida.', 400);
    return tables[kind];
  }
  function text(value, name, max = 200) {
    const result = cleanText(value);
    if (!result || result.length > max) throw httpError(`Completa ${name} (máximo ${max} caracteres).`, 400);
    return result;
  }
  async function listSecurityLogs(event, user, kind) {
    const table = tableFor(kind), query = event.queryStringParameters || {};
    const storeId = storeScope(user, query.tienda_id);
    const from = query.desde || `${todayISO().slice(0, 7)}-01`, to = query.hasta || todayISO();
    if (!validSecurityDate(from) || !validSecurityDate(to) || to < from || (Date.parse(to) - Date.parse(from)) / 86400000 > 365) throw httpError('Selecciona un período válido de hasta 366 días.', 400);
    const result = await readAllResult(supabase.from(table).select('*').eq('tienda_id', storeId).gte('fecha', `${from}T00:00:00-05:00`).lte('fecha', `${to}T23:59:59.999-05:00`).order('fecha', { ascending: false }));
    if (result.error) throw dbError(result.error);
    return result.data || [];
  }
  async function createSecurityLog(event, user, kind) {
    const table = tableFor(kind), d = bodyOf(event);
    const tienda_id = storeScope(user, d.tienda_id);
    const now = new Date().toISOString();
    let payload = { tienda_id, registrado_por: user.id, fecha: now };
    if (kind === 'observaciones') {
      if (!Object.hasOwn(observationTypes, d.tipo) || !Object.hasOwn(securityAreas, d.area)) throw httpError('Selecciona el tipo y el área de la observación.', 400);
      payload = { ...payload, tipo: d.tipo, area: d.area, observacion: text(d.observacion, 'la observación', 5000) };
    } else {
      if (!Object.hasOwn(securityMovements, d.movimiento)) throw httpError('Selecciona Ingreso o Salida.', 400);
      payload.movimiento = d.movimiento;
      if (kind === 'personal') {
        payload.nombre_trabajador = text(d.nombre_trabajador, 'el nombre del trabajador');
        payload.cargo = text(d.cargo, 'el cargo del trabajador');
      }
      else {
        const placa = text(d.placa, 'la placa', 15).toUpperCase();
        if (!/^[A-Z0-9-]{3,15}$/.test(placa)) throw httpError('Ingresa una placa válida.', 400);
        if (d.bultos === '' || !Number.isSafeInteger(Number(d.bultos)) || Number(d.bultos) < 1 || Number(d.bultos) > 1000000) throw httpError('La cantidad de bultos debe ser un entero mayor a cero.', 400);
        payload = { ...payload, nombre_transportista: text(d.nombre_transportista, 'el nombre del transportista'), bultos: Number(d.bultos), placa };
      }
    }
    // Personnel movements always use server time; ignore any submitted timestamp.
    if (kind !== 'personal') {
      if (!validSecurityTimestamp(d.fecha)) throw httpError('Ingresa una fecha y hora válidas.', 400);
      if (Date.parse(d.fecha) > Date.now() + 300000) throw httpError('La fecha y hora no pueden estar en el futuro.', 400);
      payload.fecha = d.fecha;
    }
    const result = await supabase.from(table).insert(payload).select('*').single();
    if (result.error) throw dbError(result.error);
    return result.data;
  }
  return { listSecurityLogs, createSecurityLog };
}
