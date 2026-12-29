const fail = (message, status = 502) => Object.assign(new Error(message), { status });
const levels = {
  campaigns: { endpoint: 'campaign/get/', key: 'campaign_id', name: 'campaign_name' },
  adgroups: { endpoint: 'adgroup/get/', key: 'adgroup_id', name: 'adgroup_name' },
  ads: { endpoint: 'ad/get/', key: 'ad_id', name: 'ad_name' },
};
const numeric = value => value == null || value === '' || value === '-' || typeof value === 'boolean'
  ? null : Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;
const id = value => typeof value === 'string' && /^\d{1,30}$/.test(value);
const rate = (numerator, denominator, factor = 1) => numerator != null && denominator > 0 ? numerator / denominator * factor : null;

export function tikTokAdActivity(operationStatus) {
  return operationStatus === 'ENABLE' ? true : ['DISABLE', 'FROZEN', 'DELETE'].includes(operationStatus) ? false : null;
}

export function tikTokAdsQuery(params = {}, now = new Date()) {
  const level = params.level || 'campaigns';
  const status = params.status || 'all';
  if (!levels[level] || !['all', 'active', 'inactive'].includes(status)) throw fail('Filtro de TikTok Ads no válido.', 400);
  const until = params.until || now.toISOString().slice(0, 10);
  const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
  if (!validDate(until)) throw fail('Selecciona una fecha final válida.', 400);
  const since = params.since || new Date(Date.parse(until + 'T00:00:00Z') - 29 * 86400000).toISOString().slice(0, 10);
  if (!validDate(since) || !validDate(until) || since > until || (Date.parse(until) - Date.parse(since)) / 86400000 >= 365)
    throw fail('Selecciona fechas válidas, en orden y con un máximo de 365 días.', 400);
  const page = Number(params.page || 1);
  if (!Number.isInteger(page) || page < 1 || page > 250) throw fail('Página no válida.', 400);
  for (const key of ['campaignId', 'adgroupId', 'advertiserId']) if (params[key] && !id(params[key])) throw fail('Identificador de TikTok Ads no válido.', 400);
  return { level, status, since, until, page, campaignId: params.campaignId || null, adgroupId: params.adgroupId || null, advertiserId: params.advertiserId || null };
}

export async function fetchTikTokAds(env = process.env, params = {}, fetchImpl = fetch) {
  const query = tikTokAdsQuery(params);
  const token = env.TIKTOK_ADS_ACCESS_TOKEN?.trim();
  const advertiserIds = [...new Set((env.TIKTOK_ADS_ADVERTISER_IDS || env.TIKTOK_ADS_ADVERTISER_ID || '').split(',').map(value => value.trim()).filter(Boolean))];
  if (!token || !advertiserIds.length) return { configured: false,
    message: 'Falta conectar la cuenta publicitaria de TikTok Ads. La autorización del perfil y los videos no permite consultar campañas ni gastos.' };
  if (advertiserIds.length > 20 || advertiserIds.some(value => !id(value))) throw fail('La cuenta publicitaria de TikTok Ads no es válida.', 503);
  const advertiserId = query.advertiserId || advertiserIds[0];
  if (!advertiserIds.includes(advertiserId)) throw fail('La cuenta publicitaria seleccionada no está autorizada para este dashboard.', 403);
  const signal = AbortSignal.timeout(20000);
  async function get(version, endpoint, values) {
    const url = new URL(`https://business-api.tiktok.com/open_api/${version}/${endpoint}`);
    for (const [key, value] of Object.entries(values)) url.searchParams.set(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
    let response, result;
    try { response = await fetchImpl(url.toString(), { headers: { 'Access-Token': token }, signal }); result = await response.json(); }
    catch { throw fail('No se pudo consultar TikTok Ads. Intenta nuevamente.'); }
    if (!response.ok || result.code !== 0) throw fail('TikTok Ads no permitió consultar estos datos. Revisa la autorización publicitaria y los permisos de lectura.');
    if (!result.data || typeof result.data !== 'object') throw fail('TikTok Ads devolvió una respuesta incompleta.');
    return result.data;
  }
  const config = levels[query.level];
  const filtering = { primary_status: 'STATUS_ALL', campaign_system_origins: ['TT_ADS_PLATFORM', 'PROMOTE'] };
  if (query.campaignId && query.level !== 'campaigns') filtering.campaign_ids = [query.campaignId];
  if (query.adgroupId && query.level === 'ads') filtering.adgroup_ids = [query.adgroupId];
  const accountPromise = get('v1.3', 'advertiser/info/', { advertiser_ids: advertiserIds, fields: ['advertiser_id', 'name', 'currency', 'timezone'] });
  // Observe rejection immediately while the paginated inventory is fetched.
  const accountResultPromise = accountPromise.then(value => ({ value }), error => ({ error }));
  const records = new Map();
  let totalRecords = null;
  for (let page = 1; ; page++) {
    if (page > 50) throw fail('La cuenta contiene demasiados registros para esta consulta. Selecciona una campaña o un grupo de anuncios.');
    const data = await get('v1.3', config.endpoint, { advertiser_id: advertiserId, filtering, page, page_size: 100 });
    if (!Array.isArray(data.list) || !Number.isInteger(data.page_info?.total_page)) throw fail('TikTok Ads no confirmó la paginación de los resultados.');
    if (Number.isInteger(data.page_info.total_number)) totalRecords = data.page_info.total_number;
    for (const row of data.list) {
      if (!id(row[config.key])) throw fail('TikTok Ads devolvió un identificador no válido.');
      if (query.campaignId && query.level !== 'campaigns' && row.campaign_id !== query.campaignId ||
          query.adgroupId && query.level === 'ads' && row.adgroup_id !== query.adgroupId)
        throw fail('TikTok Ads devolvió registros fuera del filtro seleccionado.');
      records.set(row[config.key], row);
    }
    if (page >= data.page_info.total_page) break;
  }
  if (totalRecords != null && totalRecords !== records.size) throw fail('TikTok Ads no devolvió todos los registros. Actualiza la consulta.');
  const accountResult = await accountResultPromise;
  if (accountResult.error) throw accountResult.error;
  const account = accountResult.value.list?.find(row => row.advertiser_id === advertiserId);
  if (!account) throw fail('La cuenta devuelta por TikTok Ads no coincide con la cuenta configurada.');
  const accounts = accountResult.value.list.filter(row => advertiserIds.includes(row.advertiser_id))
    .map(row => ({ id: row.advertiser_id, name: row.name || row.advertiser_id }));
  const filtered = [...records.values()].filter(row => query.status === 'all' || tikTokAdActivity(row.operation_status) === (query.status === 'active'));
  const selected = filtered.slice((query.page - 1) * 20, query.page * 20);
  let report = { list: [] };
  if (selected.length) report = await get('v2.0', 'report/integrated/get/', {
    advertiser_ids: [advertiserId], dimensions: [config.key],
    metrics: ['spend', 'impressions', 'clicks', 'conversion', 'reach'],
    filtering: [{ field_name: config.key, filter_type: 'IN', filter_values: selected.map(row => row[config.key]) }],
    start_date: query.since, end_date: query.until, page: 1, page_size: 1000,
  });
  if (!Array.isArray(report.list) || report.extra_info?.search_ads_throttle || Number(report.page_info?.total_page) > 1)
    throw fail('TikTok Ads devolvió un informe parcial. No se mostrarán totales incompletos.');
  const reported = new Map();
  for (const row of report.list) {
    const key = row.dimensions?.[config.key];
    if (!selected.some(item => item[config.key] === key) || reported.has(key)) throw fail('No se pudo conciliar el informe de TikTok Ads.');
    reported.set(key, row.metrics || {});
  }
  const rows = selected.map(row => {
    const metrics = reported.get(row[config.key]);
    const spend = numeric(metrics?.spend), impressions = numeric(metrics?.impressions), clicks = numeric(metrics?.clicks), conversions = numeric(metrics?.conversion);
    return { id: row[config.key], name: row[config.name] || row[config.key], active: tikTokAdActivity(row.operation_status),
      operationStatus: row.operation_status || null, deliveryStatus: row.secondary_status || null,
      campaignId: row.campaign_id || null, campaignName: row.campaign_name || null,
      adgroupId: row.adgroup_id || null, adgroupName: row.adgroup_name || null,
      objective: row.objective_type || row.optimization_goal || null, origin: row.campaign_system_origin || null,
      budget: numeric(row.budget), budgetMode: row.budget_mode || null,
      start: row.schedule_start_time || null, end: row.schedule_end_time || null,
      metrics: { spend, impressions, clicks, conversions, reach: numeric(metrics?.reach),
        ctr: rate(clicks, impressions, 100), cpc: rate(spend, clicks), cpm: rate(spend, impressions, 1000), cpa: rate(spend, conversions) } };
  });
  const sum = key => rows.length && rows.every(row => row.metrics[key] != null) ? rows.reduce((total, row) => total + row.metrics[key], 0) : null;
  return { configured: true, accounts, account: { id: advertiserId, name: account.name, currency: /^[A-Z]{3}$/.test(account.currency) ? account.currency : null, timezone: account.timezone || null },
    query, rows, total: filtered.length, pages: Math.ceil(filtered.length / 20),
    summary: { spend: sum('spend'), impressions: sum('impressions'), clicks: sum('clicks'), conversions: sum('conversions') },
    source: 'TikTok API for Business', fetchedAt: new Date().toISOString() };
}
