import SocialVideoPreview from '../components/SocialVideoPreview';
import './tiktok-followers.css';
import { Modal } from '../components/UI';
import { useEffect, useRef, useState } from "react";
import { api, formatDate } from "../lib/api";
import "./meta-campaigns.css";
import { Layers, LayoutGrid, Image, Download, RefreshCw, Search } from 'lucide-react';

const states = { ACTIVE: "Activa", PAUSED: "Pausada", ARCHIVED: "Archivada", DELETED: "Eliminada", IN_PROCESS: "En proceso", WITH_ISSUES: "Con incidencias" };
const objectives = { OUTCOME_AWARENESS: "Reconocimiento", OUTCOME_TRAFFIC: "Tráfico", OUTCOME_ENGAGEMENT: "Interacción", OUTCOME_LEADS: "Clientes potenciales", OUTCOME_SALES: "Ventas", OUTCOME_APP_PROMOTION: "Promoción de app" };
const number = value => value == null ? "—" : new Intl.NumberFormat("es-PE", { maximumFractionDigits: 2 }).format(value);

export default function MetaCampaigns() {
  const [period, setPeriod] = useState("last_30d"), [data, setData] = useState(null), [loading, setLoading] = useState(false), [error, setError] = useState(""), [search, setSearch] = useState(""), [status, setStatus] = useState("all"), [refresh, setRefresh] = useState(0);
  const [since,setSince] = useState(''), [until,setUntil] = useState('');
  const validRange = period !== 'custom' || Boolean(since && until && since <= until);
  const generation = useRef(0);
  const [columns, setColumns] = useState('performance'), [sort, setSort] = useState({key:'spend',direction:-1}), [exporting,setExporting] = useState(false);
  const [level, setLevel] = useState("campaigns"), [campaign, setCampaign] = useState(null), [adset, setAdset] = useState(null), [detail, setDetail] = useState(null);
  const query = new URLSearchParams({ period, level, status, ...(period === "custom" ? {since,until} : {}), ...(campaign ? { campaignId: campaign.id } : {}), ...(adset ? { adsetId: adset.id } : {}) }).toString();
  const labels = { campaigns: "Campañas", adsets: "Conjuntos de anuncios", ads: "Anuncios" };
  const navigate = (next, parentCampaign = null, parentAdset = null) => { generation.current += 1; setLevel(next); setCampaign(parentCampaign); setAdset(parentAdset); setSearch(""); setStatus("all"); setDetail(null); setData(null); };
  useEffect(() => {
    if (!validRange) { generation.current += 1; setData(null); setLoading(false); return; }
    const id = ++generation.current;
    setData(null); setLoading(true); setError("");
    setDetail(null);
    api(`/marketing/meta-campaigns?${query}`).then(result => { if (id === generation.current) setData(result); }).catch(e => { if (id === generation.current) setError(e.message); }).finally(() => { if (id === generation.current) setLoading(false); });
    return () => { generation.current = id + 1; };
  }, [query, refresh, validRange]);
  const more = async () => {
    const id = generation.current;
    setLoading(true); setError("");
    try {
      const result = await api(`/marketing/meta-campaigns?${query}&after=${encodeURIComponent(data.nextCursor)}`);
      if (id === generation.current) setData(current => ({ ...current, campaigns: [...new Map([...current.campaigns, ...result.campaigns].map(row => [row.id, row])).values()], nextCursor: result.nextCursor }));
    } catch (e) { if (id === generation.current) setError(e.message); }
    finally { if (id === generation.current) setLoading(false); }
  };
  const money = value => value == null || !data?.account.currency ? "—" : new Intl.NumberFormat("es-PE", { style: "currency", currency: data.account.currency }).format(value);
  const rows = (data?.campaigns || []).filter(row => `${row.name} ${row.id}`.toLocaleLowerCase().includes(search.toLocaleLowerCase())).sort((a,b)=>{
    const av=sort.key==='name'?a.name:a.metrics?.[sort.key],bv=sort.key==='name'?b.name:b.metrics?.[sort.key];
    if(av==null)return bv==null?0:1;if(bv==null)return -1;
    return (typeof av==='string'?av.localeCompare(bv,'es'):av-bv)*sort.direction;
  });
  const tableColumns = [
    {key:'spend',label:'Monto gastado',value:r=>money(r.metrics?.spend)},
    {key:'reach',label:'Alcance',value:r=>number(r.metrics?.reach)},
    {key:'frequency',label:'Frecuencia',value:r=>number(r.metrics?.frequency)},
    {key:'budget',label:'Presupuesto',value:r=>r.dailyBudgetMinor!=null?`${money(r.dailyBudgetMinor/100)} / día`:r.lifetimeBudgetMinor!=null?`${money(r.lifetimeBudgetMinor/100)} total`:'En otro nivel / no informado'},
    {key:'end',label:'Finalización',value:r=>r.end?formatDate(r.end):'Sin fecha informada'},
    {key:'impressions',label:'Impresiones',value:r=>number(r.metrics?.impressions)},
    ...(columns==='clicks'?[{key:'cpm',label:'CPM',value:r=>money(r.metrics?.cpm)},{key:'inline_link_clicks',label:'Clics en el enlace',value:r=>number(r.metrics?.inline_link_clicks)},{key:'cost_per_inline_link_click',label:'CPC del enlace',value:r=>money(r.metrics?.cost_per_inline_link_click)},{key:'inline_link_click_ctr',label:'CTR del enlace',value:r=>r.metrics?.inline_link_click_ctr==null?'—':`${number(r.metrics.inline_link_click_ctr)} %`}]:[]),
    {key:'clicks',label:'Clics (todos)',value:r=>number(r.metrics?.clicks)},
    {key:'ctr',label:'CTR (todos)',value:r=>r.metrics?.ctr==null?'—':`${number(r.metrics.ctr)} %`},
    {key:'cpc',label:'CPC (todos)',value:r=>money(r.metrics?.cpc)},
  ];
  const icons={campaigns:LayoutGrid,adsets:Layers,ads:Image};
  const exportRows=async()=>{setExporting(true);try{const {exportExcel}=await import('../lib/excelExport.js');await exportExcel(`meta-${level}-${period}.xlsx`,rows.map(r=>({'Nombre':r.name,'ID':r.id,'Entrega':states[r.status]||r.status,'Moneda':data.account.currency,'Desde':data.range?.since||'','Hasta':data.range?.until||'',...Object.fromEntries(tableColumns.map(c=>[c.label,c.value(r)]))})),labels[level]);}catch(e){setError(e.message);}finally{setExporting(false);}};
  return <section className="panel meta-campaigns" aria-label="Campañas de Meta Ads">
    <header><div><span className="marketing-home__eyebrow">Meta Ads · Consulta</span><h2>Campañas, conjuntos y anuncios</h2><p>{data?.account.name || "Cuenta publicitaria"}{data?.range ? ` · ${formatDate(data.range.since)} al ${formatDate(data.range.until)}` : ""}</p></div><button type="button" className="button button--ghost" disabled={loading} onClick={() => setRefresh(value => value + 1)}>Actualizar</button></header>
    <div className="meta-campaigns__tabs" role="tablist" aria-label="Niveles de Meta Ads">{Object.entries(labels).map(([key,label])=>{const Icon=icons[key];return <button type="button" role="tab" aria-selected={level===key} key={key} onClick={()=>navigate(key)}><Icon size={18}/>{label}{key===level&&data&&<span>{data.campaigns.length}{data.nextCursor?'+':''}</span>}</button>;})}</div>
    {campaign && <div className="meta-campaigns__breadcrumb"><button type="button" onClick={()=>navigate("campaigns")}>Todas las campañas</button><span>Campaña: {campaign.name}</span>{adset && <><button type="button" onClick={()=>navigate("adsets",campaign)}>Ver conjuntos</button><span>Conjunto: {adset.name}</span></>}</div>}
    <div className="meta-campaigns__filters"><label>Período<select value={period} onChange={e => setPeriod(e.target.value)}><option value="last_7d">Últimos 7 días</option><option value="last_30d">Últimos 30 días</option><option value="this_month">Este mes</option><option value="last_month">Mes anterior</option><option value="custom">Elegir fechas</option></select></label>{period === "custom" && <><label>Desde<input type="date" value={since} max={until || undefined} onChange={e=>setSince(e.target.value)}/></label><label>Hasta<input type="date" value={until} min={since || undefined} onChange={e=>setUntil(e.target.value)}/></label></>}<label>Buscar nombre<input value={search} onChange={e => setSearch(e.target.value)} placeholder="Nombre de campaña, conjunto o anuncio" /></label><label>Estado<select value={status} onChange={e => setStatus(e.target.value)}><option value="all">Todos</option><option value="active">Activas</option><option value="inactive">Inactivas</option></select></label></div>
    {!validRange && <p role="status">Selecciona la fecha inicial y final del período. La fecha final debe ser igual o posterior a la inicial.</p>}
    {error && <p role="alert">{error}</p>}
    {loading && <p role="status">Consultando {labels[level].toLocaleLowerCase()} de Meta…</p>}
    {data && <><div className="meta-campaigns__metrics">{[["Gasto", money(data.summary?.spend)], ["Alcance", number(data.summary?.reach)], ["Impresiones", number(data.summary?.impressions)], ["Clics", number(data.summary?.clicks)], ["CTR", data.summary?.ctr == null ? "—" : `${number(data.summary.ctr)} %`], ["Costo por clic", money(data.summary?.cpc)]].map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div><p className="meta-campaigns__note">Totales de la cuenta para el período seleccionado (todos los estados). El filtro de estado se aplica a la tabla; inactivas incluye pausadas y otros estados distintos de activa. El alcance corresponde a personas únicas según Meta; los clics incluyen todos los clics del anuncio. Zona horaria: {data.account.timezone}. Moneda: {data.account.currency}.</p>
    <div className="meta-campaigns__toolbar"><div><Search size={16}/><span>{labels[level]}{campaign ? ` de ${campaign.name}` : ' de la cuenta'}</span></div><label>Columnas<select value={columns} onChange={e=>setColumns(e.target.value)}><option value="performance">Rendimiento</option><option value="clicks">Rendimiento y clics</option></select></label><button type="button" className="button button--ghost" disabled={loading} onClick={()=>setRefresh(x=>x+1)}><RefreshCw size={16}/>Actualizar tabla</button><button type="button" className="button button--ghost" disabled={!rows.length||exporting} onClick={exportRows}><Download size={16}/>{exporting?'Exportando…':'Exportar vista'}</button></div>
    <div className="meta-campaigns__table" tabIndex="0" aria-label={`Métricas de ${labels[level]}`}><table><thead><tr><th><button type="button" onClick={()=>setSort(s=>({key:'name',direction:s.key==='name'?-s.direction:1}))}>{level==='campaigns'?'Campaña':level==='adsets'?'Conjunto de anuncios':'Anuncio'} ↕</button></th><th>Entrega</th><th>{level==='campaigns'?'Objetivo':'Campaña / conjunto'}</th>{tableColumns.map(c=><th key={c.key}>{['budget','end'].includes(c.key)?c.label:<button type="button" onClick={()=>setSort(s=>({key:c.key,direction:s.key===c.key?-s.direction:-1}))}>{c.label} {sort.key===c.key?(sort.direction===1?'↑':'↓'):'↕'}</button>}</th>)}</tr></thead><tbody>{rows.map(row=><tr key={row.id} data-selected={detail?.id===row.id}><td><button type="button" className="meta-campaigns__name" onClick={()=>setDetail(row)}>{row.name}</button><small>ID: {row.id}</small><div className="meta-campaigns__actions"><button type="button" onClick={()=>setDetail(row)}>Ver detalle</button>{level!=='ads'&&<button type="button" onClick={()=>level==='campaigns'?navigate('adsets',row):navigate('ads',row.campaign||campaign,row)}>{level==='campaigns'?'Ver conjuntos':'Ver anuncios'}</button>}</div></td><td><span className="meta-campaigns__state" data-state={row.status}>{states[row.status]||row.status||'Sin informar'}</span>{!row.metrics&&<small>Sin métricas en este período</small>}</td><td>{level==='campaigns'?(objectives[row.objective]||row.objective||'—'):<>{row.campaign?.name||'—'}<small>{row.adset?.name}</small></>}</td>{tableColumns.map(c=><td key={c.key}>{c.value(row)}</td>)}</tr>)}</tbody></table></div>
    <p className="meta-campaigns__note">Ordenación, búsqueda y exportación sobre los registros cargados. Carga las siguientes páginas para incluir más resultados. Las métricas no disponibles se muestran con —.</p>
    <Modal open={Boolean(detail)} title={detail?.name || "Detalle de Meta"} subtitle={`${labels[level]} | Datos consultados en Meta Ads`} extraWide closeOnlyWithX className="meta-detail-modal" onClose={()=>setDetail(null)}>{detail && <section className="meta-campaigns__detail" aria-label="Detalle de Meta"><header><h3>{detail.name}</h3><button type="button" className="button button--ghost" onClick={()=>setDetail(null)}>Cerrar detalle</button></header><div className="meta-detail-metrics">{[["Monto gastado",money(detail.metrics?.spend)],["Alcance",number(detail.metrics?.reach)],["Impresiones",number(detail.metrics?.impressions)],["Clics",number(detail.metrics?.clicks)]].map(([label,value])=><div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div><p className="meta-detail-period">Período: {data?.range ? `${formatDate(data.range.since)} al ${formatDate(data.range.until)}` : "Sin métricas en el período"} | Moneda: {data?.account.currency}</p>{level==="ads" && <div className="meta-detail-preview"><h3>Contenido del anuncio</h3>{detail.creative?.body && <p>{detail.creative.body}</p>}<MetaHighResPreview key={detail.id} adId={detail.id}/></div>}<h3>Configuración y detalles</h3><dl>{[["ID",detail.id],["Estado",states[detail.status]||detail.status],["Objetivo",objectives[detail.objective]||detail.objective],["Campaña",detail.campaign?.name],["Conjunto",detail.adset?.name],["Inicio",detail.start?formatDate(detail.start):null],["Fin",detail.end?formatDate(detail.end):null],["Presupuesto diario",detail.dailyBudgetMinor==null?null:money(detail.dailyBudgetMinor/100)],["Presupuesto total",detail.lifetimeBudgetMinor==null?null:money(detail.lifetimeBudgetMinor/100)],["Optimización",detail.optimization],["Facturación",detail.billing],["CPM",money(detail.metrics?.cpm)],["Título del anuncio",detail.creative?.title],["Texto del anuncio",detail.creative?.body],["Llamada a la acción",detail.creative?.callToAction],["Creado",detail.created?formatDate(detail.created):null],["Actualizado",detail.updated?formatDate(detail.updated):null]].filter(([,value])=>value!=null).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>{detail.targeting&&<><h4>Segmentación configurada</h4><p>Edad: {detail.targeting.age_min??"—"} a {detail.targeting.age_max??"—"}. Género: {detail.targeting.genders?.length?detail.targeting.genders.map(g=>({1:"Hombres",2:"Mujeres"})[g]||g).join(", "):"Todos"}.</p><p>Ubicaciones: {[...(detail.targeting.geo_locations?.countries||[]),...(detail.targeting.geo_locations?.regions||[]).map(x=>x.name||x.key),...(detail.targeting.geo_locations?.cities||[]).map(x=>x.name||x.key)].join(", ")||"No informado"}.</p><p>Plataformas: {detail.targeting.publisher_platforms?.join(", ")||"No informado"}.</p></>}</section>}</Modal>
    {!rows.length && <p>No hay {labels[level].toLocaleLowerCase()} que coincidan entre los registros cargados.</p>}<footer><span>{rows.length} de {data.campaigns.length} registros cargados · Actualizado: {formatDate(data.fetchedAt, { hour: "2-digit", minute: "2-digit" })}</span>{data.nextCursor && <button className="button button--ghost" type="button" disabled={loading} onClick={more}>Cargar más</button>}</footer></>}
  </section>;
}

function MetaAdImage({url,name,index}) { const [failed,setFailed]=useState(false); const [width,setWidth]=useState(null); return failed ? <p>Imagen no disponible o enlace vencido. Actualiza la tabla para volver a consultar.</p> : <img style={{maxWidth:width || undefined}} onLoad={e=>setWidth(e.currentTarget.naturalWidth)} src={url} alt={`Imagen ${index+1} del anuncio ${name}`} loading="lazy" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>; }
function MetaHighResPreview({adId}) {
  const [result,setResult]=useState(null),[error,setError]=useState('');
  useEffect(()=>{let active=true;api(`/marketing/meta-ad-preview?adId=${encodeURIComponent(adId)}`).then(data=>{if(active)setResult(data);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[adId]);
  if(error)return <p role="status">{error}</p>;
  if(!result)return <p role="status">Consultando imágenes y videos del anuncio…</p>;
  return result.images.length||result.videos?.length?<div className="meta-detail-gallery">{result.videos?.map(video=><SocialVideoPreview key={video.id} {...video} provider="facebook"/>)}{result.images.map((url,i)=><figure key={url}><MetaAdImage url={url} name="Vista previa de Meta" index={i}/><figcaption>Imagen proporcionada por Meta.</figcaption></figure>)}</div>:<p>Meta no proporcionó imágenes ni videos para este anuncio.</p>;
}