import { aggregateDailySales, salesPeriod, summarizeMarketingSales } from '../../shared/marketing-sales.js';

export function createMarketingSalesDomain({ supabase, dbError, httpError, readAllResult, getMarketingStoreIds, gunzipSync, validCommercialPartPath }) {
  const monthsCache = new Map();
  async function loadMonth(file) {
    const key = `${file.logical_name}:${file.checksum_sha256}`;
    const cached = monthsCache.get(key);
    if (cached?.expires > Date.now()) return cached.value;
    const parts = file.parts || [];
    if (!parts.length || !parts.every(part => validCommercialPartPath(part.path, { scopeType: 'all' }, file.logical_name))) throw httpError('La fuente de ventas no está disponible.', 503);
    const buffers = [];
    for (const part of parts) {
      const { data, error } = await supabase.storage.from('dashboard-data').download(part.path);
      if (error || !data) throw httpError('No se pudo leer el corte de ventas. Intenta nuevamente.', 503);
      buffers.push(Buffer.from(await data.arrayBuffer()));
    }
    const bytes = Buffer.concat(buffers);
    let value;
    try { value = aggregateDailySales(JSON.parse((parts.every(part => part.encoding === 'gzip') ? gunzipSync(bytes) : bytes).toString('utf8'))); }
    catch { throw httpError('El corte de ventas tiene un formato incompatible.', 503); }
    monthsCache.set(key, { value, expires: Date.now() + 300000 });
    while (monthsCache.size > 8) monthsCache.delete(monthsCache.keys().next().value);
    return value;
  }

  async function marketingSales(event, user) {
    const query = event.queryStringParameters || {};
    const allowedIds = await getMarketingStoreIds(user);
    let mappingQuery = supabase.from('commercial_store_map').select('dashboard_store_id,tienda_id');
    if (allowedIds !== null) mappingQuery = mappingQuery.in('tienda_id', allowedIds.length ? allowedIds : [0]);
    const [releaseResult, mappingResult] = await Promise.all([
      supabase.from('dashboard_releases').select('id,version,sales_cutoff,published_at').eq('status', 'published').order('published_at', { ascending: false }).limit(1).maybeSingle(),
      readAllResult(mappingQuery, 'dashboard_store_id'),
    ]);
    if (releaseResult.error || mappingResult.error) throw dbError(releaseResult.error || mappingResult.error);
    const release = releaseResult.data;
    if (!release) throw httpError('Todavía no hay ventas publicadas para el gráfico.', 404);
    const filesResult = await supabase.from('dashboard_files').select('logical_name,checksum_sha256,parts').eq('release_id', release.id).like('logical_name', 'dashboard-daily-compact-%.json');
    if (filesResult.error) throw dbError(filesResult.error);
    const files = new Map((filesResult.data || []).flatMap(file => {
      const match = file.logical_name.match(/^dashboard-daily-compact-(\d{4}-\d{2})\.json$/);
      return match ? [[match[1], file]] : [];
    }));
    const months = [...files.keys()].sort();
    if (!months.length) throw httpError('El detalle diario de ventas aún no está publicado.', 404);
    const earliest = `${months[0]}-01`;
    let period;
    try { period = salesPeriod(query, release.sales_cutoff, earliest); }
    catch (error) { throw httpError(error.message, 400); }
    const mappings = mappingResult.data || [];
    const selected = query.tienda_id ? mappings.filter(row => String(row.tienda_id) === String(query.tienda_id)) : mappings;
    if (query.tienda_id && !selected.length) throw httpError('La tienda no tiene ventas disponibles dentro de tu alcance.', 403);
    if (!selected.length) throw httpError('No hay tiendas con ventas vinculadas a tu alcance de Marketing.', 404);
    const category = String(query.rubro || '').trim(), brand = String(query.marca || '').trim();
    if (category.length > 100 || brand.length > 200) throw httpError('Revisa los filtros de rubro y marca.', 400);
    const needed = [...new Set(period.dates.map(date => date.slice(0, 7)))].filter(month => files.has(month));
    const rows = [];
    if (selected.length) {
      for (let index = 0; index < needed.length; index += 2) {
        const batches = await Promise.all(needed.slice(index, index + 2).map(month => loadMonth(files.get(month))));
        for (const batch of batches) for (const row of batch) rows.push(row);
      }
    }
    const result = summarizeMarketingSales(rows, period, { storeIds: selected.map(row => row.dashboard_store_id), category, brand, availableMonths: new Set(months) });
    return { ...result, filters: { category, brand, storeId: String(query.tienda_id || '') }, cutoff: release.sales_cutoff, earliest, version: release.version, mappedStoreIds: mappings.map(row => row.tienda_id), period: { start: period.start, end: period.end, days: period.days } };
  }
  return { marketingSales };
}
