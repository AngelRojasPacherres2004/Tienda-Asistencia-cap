const invalidSeries = new Set(['', 'S C', 'S S', 'S M', 'M V', 'SIN CODIGO', 'SIN SERIE', 'N A', 'NA', 'NO APLICA', '0']);
export function validTransferSeries(value) {
  return !invalidSeries.has(String(value || '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim());
}

// Each route is an alternative, not a simultaneous allocation of stock.
export function transferSizeMatrix(rows, serie, stores, sourceIds, source = '') {
  const positions = new Map();
  for (const row of rows) {
    if (!validTransferSeries(row.serie) || row.serie !== serie || !/^[0-9A-Z]{3}$/.test(row.size)) continue;
    const key = JSON.stringify([row.size, row.storeId]);
    const entry = positions.get(key) || { size: row.size, storeId: row.storeId, stock: 0, good: 0, merma: 0, desmedro: 0, statesKnown: true, stockOrigins: [], originsKnown: true, sales: 0 };
    entry.stock += Number(row.stockUnits) || 0;
    entry.good += Number(row.goodUnits) || 0;
    entry.merma += Number(row.mermaStockUnits) || 0;
    entry.desmedro += Number(row.desmedroStockUnits) || 0;
    entry.statesKnown = entry.statesKnown && row.mermaStockUnits != null && row.desmedroStockUnits != null;
    entry.originsKnown = entry.originsKnown && Array.isArray(row.stockOrigins);
    entry.stockOrigins.push(...(row.stockOrigins || []));
    entry.sales += Number(row.units90) || 0;
    positions.set(key, entry);
  }
  const allowed = new Set(sourceIds);
  const sizes = [...new Set([...positions.values()].map(row => row.size))].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
  return sizes.map(size => {
    const cells = stores.map(store => {
      const row = positions.get(JSON.stringify([size, store.storeId]));
      if (!row) return { storeId: store.storeId, missing: true, state: 'missing' };
      const good = Math.max(0, row.good), sales = Math.max(0, row.sales), daily = sales / 90;
      const days = daily > 0 ? good / daily : null;
      const available = Math.max(0, Math.floor(good - daily * 60));
      const need = Math.max(0, Math.ceil(daily * 60 - good));
      const donor = available > 0 && (sales === 0 || days > 90);
      return { ...row, good, sales, days, available, need, donor, state: donor ? 'excess' : need > 0 ? 'need' : 'healthy', routes: [] };
    });
    const donors = cells.filter(cell => cell.donor && allowed.has(cell.storeId) && (!source || cell.storeId === source));
    const receivers = cells.filter(cell => !cell.missing && cell.sales > 0 && cell.need > 0)
      .sort((a, b) => a.days - b.days || b.sales - a.sales || a.storeId.localeCompare(b.storeId));
    for (const receiver of receivers) {
      receiver.routes = donors.filter(donor => donor.storeId !== receiver.storeId)
        .map(donor => ({ source: donor.storeId, quantity: Math.min(donor.available, receiver.need) }));
    }
    const best = receivers.find(receiver => receiver.routes.length);
    if (best) best.state = 'best';
    return { size, cells, best: best?.storeId || '', total: cells.reduce((sum, cell) => sum + (cell.stock || 0), 0) };
  });
}

// Use the same series/size identity as the matrix for list opportunities.
export function transferSizeProducts(rows) {
  return rows.filter(row => validTransferSeries(row.serie) && /^[0-9A-Z]{3}$/.test(row.size)).map(row => ({
    ...row, productId: JSON.stringify(['series-size', row.serie, row.size]),
    productCode: row.productCode || `00000000000${row.size}`, category: 'CALZADO', subline: '', units30: 0,
  }));
}
