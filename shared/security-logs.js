export const securityMovements = { ingreso: 'Ingreso', salida: 'Salida' };
export const observationTypes = { requerimiento: 'Requerimiento', alerta: 'Alerta' };
export const securityAreas = {
  piso_venta: 'Piso de venta', textil: 'Textil', calzado: 'Calzado', hogar: 'Hogar', tecnologia: 'Tecnología',
  electro: 'Electro', belleza: 'Belleza', bano: 'Baño', caja: 'Caja', almacen: 'Almacén', ingreso: 'Ingreso',
  exterior: 'Exterior', proveedores: 'Proveedores', otro: 'Otro',
};
export function securityLocalDateTime(value = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(value)).filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}
export function validSecurityDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}
export function validSecurityTimestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d:00-05:00$/.test(value) || !validSecurityDate(value.slice(0, 10))) return false;
  return Number.isFinite(Date.parse(value));
}
