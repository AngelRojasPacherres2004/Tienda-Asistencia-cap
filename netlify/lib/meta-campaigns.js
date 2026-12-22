import {facebookMediaUrl} from './facebook-videos.js';
const presets = new Set(["last_7d", "last_30d", "this_month", "last_month"]);
const numeric = value => value == null || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);
const metaImage = value => {
  try { const url = new URL(value); return url.protocol === 'https:' && /(^|\.)(fbcdn\.net|facebook\.com|fbsbx\.com)$/.test(url.hostname) && !url.searchParams.has('access_token') ? url.href : null; } catch { return null; }
};
function metrics(row) {
  return row ? Object.fromEntries(["spend", "reach", "impressions", "clicks", "ctr", "cpc", "cpm", "frequency", "inline_link_clicks", "inline_link_click_ctr", "cost_per_inline_link_click"].map(key => [key, numeric(row[key])])) : null;
}

export async function fetchMetaAdPreview(config, adId, request = fetch) {
  if (!config.token || !/^act_\d+$/.test(config.accountId || '') || !/^\d{1,30}$/.test(adId || '')) throw new Error('Anuncio no válido.');
  const get = async (id, params) => {
    const url = new URL(`https://graph.facebook.com/v26.0/${id}`);
    Object.entries(params).forEach(([key,value])=>url.searchParams.set(key,value));
    const response = await request(url, {headers:{Authorization:`Bearer ${config.token}`},signal:AbortSignal.timeout(20000)});
    const body = await response.json();
    if (!response.ok || body.error) throw new Error('No se pudo consultar la imagen de Meta.');
    return body;
  };
  const ad = await get(adId,{fields:'id,account_id,creative{id}'});
  if (`act_${ad.account_id}` !== config.accountId) throw new Error('El anuncio no pertenece a la cuenta configurada.');
  if (!/^\d+$/.test(ad.creative?.id || '')) return {images:[]};
  const creative = await get(ad.creative.id,{fields:'image_url,thumbnail_url,object_story_spec,asset_feed_spec,effective_object_story_id',thumbnail_width:'1080',thumbnail_height:'1080'});
  const images = new Set();
  const videoIds = new Set();
  const addImage = value => { const url=metaImage(value); if(url)images.add(url); };
  const addVideo = value => { if(/^\d{1,30}$/.test(String(value||'')))videoIds.add(String(value)); };
  addImage(creative.image_url);
  addImage(creative.thumbnail_url);
  const story=creative.object_story_spec;
  addImage(story?.video_data?.image_url);
  addVideo(story?.video_data?.video_id);
  addImage(story?.link_data?.picture);
  for(const item of story?.link_data?.child_attachments||[]) {addImage(item.picture);addVideo(item.video_id);}
  for(const item of creative.asset_feed_spec?.videos||[]) {addVideo(item.video_id);addImage(item.thumbnail_url);}
  for(const item of creative.asset_feed_spec?.images||[])addImage(item.url);
  // Existing Page posts can carry the video only in their attachment metadata.
  if(/^\d+_\d+$/.test(creative.effective_object_story_id||'')) {
    try {
      const post=await get(creative.effective_object_story_id,{fields:'attachments{media_type,target,media,subattachments{media_type,target,media}}'});
      const collect = items => {for(const item of items||[]) {
        addImage(item.media?.image?.src);
        if(/video/i.test(item.media_type||''))addVideo(item.target?.id);
        if(item.subattachments?.data)collect(item.subattachments.data);
      }};
      collect(post.attachments?.data);
    }catch { /* Keep creative media when the Page post is not accessible. */ }
  }
  const videos=await Promise.all([...videoIds].map(async id=>{
    const fallback={id,url:`https://www.facebook.com/watch/?v=${id}`,cover:[...images][0]||null,source:null};
    try {const video=await get(id,{fields:'id,source,picture,permalink_url'});return {...fallback,source:facebookMediaUrl(video.source,true),cover:facebookMediaUrl(video.picture,true)||fallback.cover,url:facebookMediaUrl(video.permalink_url)||fallback.url};}
    catch{return fallback;}
  }));
  return {images:[...images],videos};
}

export async function fetchMetaCampaigns(config, query = {}, request = fetch) {
  if (!config.token || !/^act_\d+$/.test(config.accountId || "")) throw new Error("La cuenta publicitaria de Meta no está configurada.");
  const preset = query.period || "last_30d";
  if (!presets.has(preset) && preset !== 'custom') throw new Error("Período de Meta no válido.");
  let timeRange;
  if (preset === 'custom') {
    const valid = value => /^\d{4}-\d{2}-\d{2}$/.test(value || '') && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
    if (!valid(query.since) || !valid(query.until) || query.since > query.until) throw new Error('Selecciona un rango de fechas válido.');
    timeRange = { since: query.since, until: query.until };
  }
  const status = query.status || 'all';
  if (!['all','active','inactive'].includes(status)) throw new Error('Estado de Meta no válido.');
  const level = query.level || "campaigns";
  if (!["campaigns", "adsets", "ads"].includes(level)) throw new Error("Nivel de Meta no válido.");
  for (const key of ["campaignId", "adsetId"]) if (query[key] && !/^\d{1,30}$/.test(query[key])) throw new Error("Selección de Meta no válida.");
  if (query.adsetId && (level !== "ads" || !query.campaignId)) throw new Error("Selecciona la campaña del conjunto de anuncios.");
  if (query.after && (query.after.length > 4096 || !/^[\w=-]+$/.test(query.after))) throw new Error("Página de resultados no válida.");
  const get = async (path, params) => {
    const url = new URL(`https://graph.facebook.com/v26.0/${config.accountId}${path}`);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    const response = await request(url.toString(), { headers: { Authorization: `Bearer ${config.token}` }, signal: AbortSignal.timeout(20000) });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body.error) throw new Error(body.error?.code === 190 ? "El token de Meta no es válido o venció." : "No se pudieron consultar las campañas. Revisa el permiso ads_read de esta cuenta.");
    return body;
  };
  const metricFields = "spend,reach,impressions,clicks,ctr,cpc,cpm,frequency,inline_link_clicks,inline_link_click_ctr,cost_per_inline_link_click,date_start,date_stop";
  const detailFields = level === "campaigns" ? "objective,start_time,stop_time,daily_budget,lifetime_budget" : level === "adsets" ? "campaign{id,name},start_time,end_time,daily_budget,lifetime_budget,optimization_goal,billing_event,targeting{age_min,age_max,genders,geo_locations,publisher_platforms}" : "campaign{id,name},adset{id,name},created_time,updated_time,creative{id,name,title,body,call_to_action_type,image_url,thumbnail_url,object_story_spec}";
  const filtering = [];
  if(status !== 'all') filtering.push({field:'effective_status',operator:status === 'active'?'IN':'NOT_IN',value:['ACTIVE']});
  const dates = timeRange ? {time_range:JSON.stringify(timeRange)} : {date_preset:preset};
  const insightPeriod = timeRange ? 'time_range(' + JSON.stringify(timeRange) + ')' : 'date_preset(' + preset + ')';
  if (query.campaignId) filtering.push({ field: "campaign.id", operator: "EQUAL", value: query.campaignId });
  if (query.adsetId) filtering.push({ field: "adset.id", operator: "EQUAL", value: query.adsetId });
  const [account, summary, campaigns] = await Promise.all([
    get("", { fields: "id,name,currency,timezone_name" }),
    get("/insights", { fields: metricFields, ...dates }),
    get(`/${level}`, { fields: `id,name,effective_status,${detailFields},insights.${insightPeriod}{${metricFields}}`, limit: "25", ...(filtering.length ? { filtering: JSON.stringify(filtering) } : {}), ...(query.after ? { after: query.after } : {}) }),
  ]);
  if (account.id !== config.accountId || !Array.isArray(campaigns.data) || !Array.isArray(summary.data)) throw new Error("Respuesta de campañas no válida.");
  return {
    account: { id: account.id, name: account.name, currency: account.currency, timezone: account.timezone_name },
    period: preset, level, summary: metrics(summary.data[0]),
    range: summary.data[0] ? { since: summary.data[0].date_start, until: summary.data[0].date_stop } : timeRange || null,
    campaigns: campaigns.data.map(row => ({ id: row.id, name: row.name, status: row.effective_status, objective: row.objective, start: row.start_time || null, end: row.stop_time || row.end_time || null, campaign: row.campaign || null, adset: row.adset || null, dailyBudgetMinor: numeric(row.daily_budget), lifetimeBudgetMinor: numeric(row.lifetime_budget), optimization: row.optimization_goal || null, billing: row.billing_event || null, targeting: row.targeting || null, creative: row.creative ? { id: row.creative.id, name: row.creative.name, title: row.creative.title, body: row.creative.body, callToAction: row.creative.call_to_action_type, images: [...new Set([row.creative.image_url, row.creative.object_story_spec?.link_data?.picture, ...(row.creative.object_story_spec?.link_data?.child_attachments || []).map(x=>x.picture), row.creative.object_story_spec?.video_data?.image_url, row.creative.thumbnail_url].map(metaImage).filter(Boolean))] } : null, created: row.created_time || null, updated: row.updated_time || null, metrics: metrics(row.insights?.data?.[0]) })),
    nextCursor: campaigns.paging?.next ? campaigns.paging.cursors?.after || null : null,
    fetchedAt: new Date().toISOString(),
  };
}
