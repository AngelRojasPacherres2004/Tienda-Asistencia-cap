const categoryNames = new Set(["TEXTIL", "CALZADO"]);

function inputError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function stringList(value, label, limit) {
  if (!Array.isArray(value) || value.length > limit || value.some(item => typeof item !== "string" || item.length > 120)) {
    throw inputError(`${label} no es un filtro válido.`);
  }
  return [...new Set(value.map(item => item.trim()).filter(Boolean))];
}

function boundedNumber(value, label, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) throw inputError(`${label} está fuera de rango.`);
  return number;
}

export function stockInsightParams(access, release, input) {
  const allowed = new Set(access.storeIds || []);
  const storeIds = stringList(input.storeIds, "Tiendas", 100);
  if (!storeIds.length || storeIds.some(id => !allowed.has(id))) throw inputError("Una tienda está fuera de tu alcance.", 403);
  const rubros = stringList(input.rubros, "Rubros", 2);
  if (rubros.some(name => !categoryNames.has(name))) throw inputError("Solo se admiten TEXTIL y CALZADO.");
  const lines = stringList(input.lines, "Líneas", 100);
  const sublines = stringList(input.sublines, "Sublíneas", 100);
  const horizon = boundedNumber(input.horizonDays, "Horizonte", 0, 90);
  if (![0, 30, 60, 90].includes(horizon)) throw inputError("Horizonte no válido.");
  return {
    p_cutoff: release.stock_cutoff,
    p_store_ids: storeIds,
    p_rubros: rubros,
    p_lines: lines,
    p_sublines: sublines,
    p_window_days: boundedNumber(input.windowDays, "Ventana", 1, 3650),
    p_movement_days: boundedNumber(input.movementDays, "Movimiento", 1, 3650),
    p_healthy_days: boundedNumber(input.healthyDays, "Cobertura saludable", 1, 3650),
    p_overstock_days: boundedNumber(input.overstockDays, "Sobrestock", 1, 3650),
    p_merma_pct: boundedNumber(input.mermaPct, "Merma", 0, 50),
    p_horizon_days: horizon,
  };
}

const cache = new Map();

export async function commercialStockBrandProducts(supabase, access, release, input) {
  const params = stockInsightParams(access, release, input);
  const brand = typeof input.brand === 'string' ? input.brand.trim() : '';
  if (!brand || brand.length > 120) throw inputError('Selecciona una marca válida.');
  const ready = await supabase.from('dashboard_stock_snapshots').select('stock_cutoff').eq('stock_cutoff', params.p_cutoff).eq('status', 'ready').maybeSingle();
  if (ready.error) throw ready.error;
  if (!ready.data) throw inputError('El corte de stock aún no está disponible.', 503);
  const catalog = [];
  for (let offset = 0; ; offset += 1000) {
    let query = supabase.from('dashboard_stock_catalog').select('product_id,product_code,product,category,line,subline,brand').eq('stock_cutoff', params.p_cutoff).eq('brand', brand);
    if (params.p_rubros.length) query = query.in('category', params.p_rubros);
    if (params.p_lines.length) query = query.in('line', params.p_lines);
    if (params.p_sublines.length) query = query.in('subline', params.p_sublines);
    const result = await query.order('product_id').range(offset, offset + 999);
    if (result.error) throw result.error;
    catalog.push(...result.data);
    if (result.data.length < 1000) break;
  }
  const products = [];
  for (let start = 0; start < catalog.length; start += 100) {
    const batch = catalog.slice(start, start + 100), byId = new Map(batch.map(row => [row.product_id, row]));
    for (let offset = 0; ; offset += 1000) {
      const result = await supabase.from('dashboard_stock_metrics').select('store_id,product_id,stock_units,stock_value,units30,units60,units90')
        .eq('stock_cutoff', params.p_cutoff).in('store_id', params.p_store_ids).in('product_id', batch.map(row => row.product_id))
        .order('store_id').order('product_id').range(offset, offset + 999);
      if (result.error) throw result.error;
      for (const row of result.data) {
        const item = byId.get(row.product_id);
        products.push({ storeId: row.store_id, productId: row.product_id, productCode: item.product_code, product: item.product,
          category: item.category, line: item.line, subline: item.subline, brand: item.brand,
          stockUnits: row.stock_units, stockValue: row.stock_value, units30: row.units30, units60: row.units60, units90: row.units90 });
      }
      if (result.data.length < 1000) break;
    }
  }
  return { products };
}

export function mergeStockInsights(results) {
  const grouped = keys => {
    const rows = new Map();
    for (const result of results) for (const row of result[keys.collection]) {
      const key = row[keys.key];
      const target = rows.get(key) || { ...row };
      if (rows.has(key)) for (const metric of keys.metrics) target[metric] += row[metric];
      rows.set(key, target);
    }
    return [...rows.values()];
  };
  const statusOrder = { "CRÍTICO": 0, "ALERTA": 1, "SIN ROTACIÓN": 2, "BAJA ROTACIÓN": 3, "ÓPTIMO": 4 };
  const priorityProducts = results.flatMap(result => result.priorityProducts)
    .sort((a, b) => (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9)
      || (a.coverageDays == null ? -Infinity : a.coverageDays) - (b.coverageDays == null ? -Infinity : b.coverageDays)
      || b.vendibleValue - a.vendibleValue)
    .slice(0, 10);
  return {
    rowCount: results.reduce((total, result) => total + result.rowCount, 0),
    brandRows: grouped({ collection: "brandRows", key: "name", metrics: ["stockUnits", "stockValue", "demandUnits", "movementUnits"] }),
    healthRows: grouped({ collection: "healthRows", key: "status", metrics: ["value", "products"] }),
    projectionRows: grouped({ collection: "projectionRows", key: "status", metrics: ["value", "products"] }),
    riskRows: results.flatMap(result => result.riskRows),
    priorityProducts,
  };
}

async function stockInsightForStore(supabase, params, storeId) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { data, error } = await supabase.rpc("dashboard_stock_insights", { ...params, p_store_ids: [storeId] });
    if (!error && data && typeof data === "object") return data;
    if (error?.code !== "57014" || attempt === 1) throw error || inputError("El corte de inventario no está disponible.", 503);
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw inputError("La consulta de inventario agotó el tiempo.", 503);
}

export async function commercialStockInsights(supabase, access, release, input) {
  const params = stockInsightParams(access, release, input);
  const key = JSON.stringify(params);
  const cached = cache.get(key);
  if (cached?.expires > Date.now()) return cached.value;
  const results = new Array(params.p_store_ids.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, results.length) }, async () => {
    while (next < results.length) {
      const index = next++;
      results[index] = await stockInsightForStore(supabase, params, params.p_store_ids[index]);
    }
  }));
  const data = results.length === 1 ? results[0] : mergeStockInsights(results);
  const bytes = Buffer.byteLength(JSON.stringify(data), "utf8");
  if (bytes >= 5_000_000) throw inputError("La consulta excede el límite del panel.", 503);
  cache.set(key, { value: data, expires: Date.now() + 60_000 });
  if (cache.size > 100) {
    for (const [entry, value] of cache) if (value.expires <= Date.now()) cache.delete(entry);
    while (cache.size > 100) cache.delete(cache.keys().next().value);
  }
  return data;
}
