export function interannualDailySales({ year, month, currentRows, previousRows, salesCutoff, storeIds }) {
  const ids = new Set(storeIds);
  const counts = [year, year - 1].map(y => new Date(Date.UTC(y, month, 0)).getUTCDate());
  const totals = [0, 0];
  const sources = [currentRows, previousRows];
  const daily = sources.map((rows, index) => {
    const prefix = `${year - index}-${String(month).padStart(2, '0')}-`;
    const map = new Map();
    for (const row of rows || []) {
      if (!ids.has(row.storeId) || !row.date?.startsWith(prefix)) continue;
      const day = Number(row.date.slice(8, 10));
      if (!Number.isInteger(day) || day < 1 || day > counts[index] || !Number.isFinite(row.net)) continue;
      map.set(day, (map.get(day) || 0) + row.net);
    }
    return map;
  });
  return Array.from({ length: Math.max(...counts) }, (_, i) => {
    const day = i + 1;
    const values = sources.map((rows, index) => {
      const date = `${year - index}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (rows === null || day > counts[index] || date > salesCutoff) return null;
      totals[index] += daily[index].get(day) || 0;
      return totals[index];
    });
    const [current, previous] = values;
    return { label: String(day).padStart(2, '0'), current, previous,
      variation: current !== null && previous !== null && previous !== 0 ? current / previous - 1 : null };
  });
}
