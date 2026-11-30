import { validMarketingDate } from './marketing-options.js';
const dayMs = 86400000;
export const shiftSalesDate = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * dayMs).toISOString().slice(0, 10);
export function salesPeriod(query, cutoff, earliest) {
  const start = query.desde || `${cutoff.slice(0, 7)}-01`, end = query.hasta || cutoff;
  if (!validMarketingDate(start) || !validMarketingDate(end) || end < start) throw new Error('Revisa las fechas del período.');
  const days = Math.round((Date.parse(end) - Date.parse(start)) / dayMs) + 1;
  if (days > 366) throw new Error('Selecciona un período de hasta 366 días.');
  if (end > cutoff) throw new Error(`Las ventas están publicadas hasta el ${cutoff}.`);
  if (start < earliest) throw new Error(`Las ventas están disponibles desde el ${earliest}.`);
  const dates = Array.from({ length: days }, (_, index) => shiftSalesDate(start, index));
  return { start, end, days, dates };
}

// Aggregate the published daily format without exposing product or transaction detail.
export function aggregateDailySales(payload) {
  const compact = payload?.dailyCompact;
  if (compact?.encoding !== 'daily-v1' || !compact.dictionary || !Array.isArray(compact.dailyStore)) throw new Error('Formato de ventas diarias no disponible.');
  const totals = new Map();
  for (const row of compact.dailyStore) {
    if (!Array.isArray(row) || row.length < 14) throw new Error('Detalle de ventas incompleto.');
    const dimension = (name, index) => {
      const values = compact.dictionary[name];
      if (!Array.isArray(values) || !Number.isInteger(row[index]) || row[index] < 0 || row[index] >= values.length) throw new Error('Dimensión de ventas no válida.');
      return String(values[row[index]]);
    };
    const date = dimension('date', 0), storeId = dimension('storeId', 1), category = dimension('category', 2), brand = dimension('brand', 5);
    const mask = row[13];
    if (!Number.isInteger(mask) || mask < 0 || mask > 31 || row.length !== 14 + [1, 2, 4, 8, 16].filter(bit => mask & bit).length) throw new Error('Fila de ventas no válida.');
    const sales = Number(mask & 1 ? row[14] : row[8]), units = Number(row[12]);
    if (!validMarketingDate(date) || !Number.isFinite(sales) || !Number.isFinite(units)) throw new Error('Importe de ventas no válido.');
    const key = JSON.stringify([date, storeId, category, brand]);
    const total = totals.get(key) || { date, storeId, category, brand, cents: 0, units: 0 };
    total.cents += Math.round(sales * 100); total.units += units; totals.set(key, total);
  }
  return [...totals.values()];
}

export function summarizeMarketingSales(rows, period, { storeIds, category = '', brand = '', availableMonths }) {
  const allowed = new Set(storeIds), dates = new Set(period.dates);
  const scoped = rows.filter(row => allowed.has(row.storeId) && dates.has(row.date));
  const categories = [...new Set(scoped.map(row => row.category))].sort();
  const brands = [...new Set(scoped.map(row => row.brand))].sort();
  const brandsByCategory = Object.fromEntries(categories.map(value => [value, [...new Set(scoped.filter(row => row.category === value).map(row => row.brand))].sort()]));
  const daily = new Map();
  for (const row of scoped) {
    if ((category && row.category !== category) || (brand && row.brand !== brand)) continue;
    const value = daily.get(row.date) || { cents: 0, units: 0 };
    value.cents += row.cents; value.units += row.units; daily.set(row.date, value);
  }
  const available = date => availableMonths.has(date.slice(0, 7));
  const series = period.dates.map(date => ({ date, sales: available(date) ? (daily.get(date)?.cents || 0) / 100 : null }));
  const sales = period.dates.some(date => !available(date)) ? null : period.dates.reduce((total, date) => total + (daily.get(date)?.cents || 0), 0) / 100;
  return { series, categories, brands, brandsByCategory, summary: { sales }, incomplete: sales === null };
}
