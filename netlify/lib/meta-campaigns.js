const presets = new Set(["last_7d", "last_30d", "this_month", "last_month"]);
const numeric = value => value == null || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);
function metrics(row) {
  return row ? Object.fromEntries(["spend", "reach", "impressions", "clicks", "ctr", "cpc", "cpm"].map(key => [key, numeric(row[key])])) : null;
}

export async function fetchMetaCampaigns(config, query = {}, request = fetch) {
  if (!config.token || !/^act_\d+$/.test(config.accountId || "")) throw new Error("La cuenta publicitaria de Meta no está configurada.");
  const preset = query.period || "last_30d";
  if (!presets.has(preset)) throw new Error("Período de Meta no válido.");
  if (query.after && (query.after.length > 4096 || !/^[\w=-]+$/.test(query.after))) throw new Error("Página de resultados no válida.");
  const get = async (path, params) => {
    const url = new URL(`https://graph.facebook.com/v26.0/${config.accountId}${path}`);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    const response = await request(url.toString(), { headers: { Authorization: `Bearer ${config.token}` }, signal: AbortSignal.timeout(20000) });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body.error) throw new Error(body.error?.code === 190 ? "El token de Meta no es válido o venció." : "No se pudieron consultar las campañas. Revisa el permiso ads_read de esta cuenta.");
    return body;
  };
  const metricFields = "spend,reach,impressions,clicks,ctr,cpc,cpm,date_start,date_stop";
  const [account, summary, campaigns] = await Promise.all([
    get("", { fields: "id,name,currency,timezone_name" }),
    get("/insights", { fields: metricFields, date_preset: preset }),
    get("/campaigns", { fields: `id,name,effective_status,objective,start_time,stop_time,insights.date_preset(${preset}){${metricFields}}`, limit: "25", ...(query.after ? { after: query.after } : {}) }),
  ]);
  if (account.id !== config.accountId || !Array.isArray(campaigns.data) || !Array.isArray(summary.data)) throw new Error("Respuesta de campañas no válida.");
  return {
    account: { id: account.id, name: account.name, currency: account.currency, timezone: account.timezone_name },
    period: preset, summary: metrics(summary.data[0]),
    range: summary.data[0] ? { since: summary.data[0].date_start, until: summary.data[0].date_stop } : null,
    campaigns: campaigns.data.map(row => ({ id: row.id, name: row.name, status: row.effective_status, objective: row.objective, start: row.start_time || null, end: row.stop_time || null, metrics: metrics(row.insights?.data?.[0]) })),
    nextCursor: campaigns.paging?.next ? campaigns.paging.cursors?.after || null : null,
    fetchedAt: new Date().toISOString(),
  };
}
