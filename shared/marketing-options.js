export const campaignCategories = ["Textil", "Hogar", "Calzado", "Tecnología", "Electro", "Belleza", "Deportes", "Juguetería", "Accesorios", "Otros"];

export function selectedCampaignCategories(value) {
  return [...new Set((Array.isArray(value) ? value : String(value || "").split(",")).map(item => String(item).trim()).filter(Boolean))];
}

export const serviceStatuses = { pendiente: "Pendiente", en_curso: "En curso", completado: "Completado", cancelado: "Cancelado" };
export const serviceTypes = ["Influencer", "Prensa", "Agencia de publicidad", "Fotografía", "Producción audiovisual", "Diseño", "Impresión", "Activaciones", "Otros"];
export const pressMediaTypes = ["Televisión", "Radio", "Prensa escrita", "Medio digital", "Otros"];

export function serviceCategory(value) {
  return String(value || '').trim().toLocaleLowerCase('es');
}

export function serviceWebLink(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

export function validMarketingDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
