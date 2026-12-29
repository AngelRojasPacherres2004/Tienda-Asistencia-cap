import {useEffect,useRef,useState} from 'react';
import {RefreshCw,ChevronRight,ExternalLink} from 'lucide-react';
import {api,formatDate} from '../lib/api';
import {Modal,Notice} from '../components/UI';
import './tiktok-ads.css';
import TikTokAdsReports from './TikTokAdsReports';

const labels={campaigns:'Campañas',adgroups:'Grupos de anuncios',ads:'Anuncios'};
const number=value=>value==null?'—':new Intl.NumberFormat('es-PE',{maximumFractionDigits:2}).format(value);
const date=value=>value?formatDate(value):'No informado';
const deliveryNames={CAMPAIGN_STATUS_ENABLE:'En difusión',CAMPAIGN_STATUS_DISABLE:'Pausada',CAMPAIGN_STATUS_DELETE:'Eliminada',
  CAMPAIGN_STATUS_BUDGET_EXCEED:'Presupuesto agotado',ADGROUP_STATUS_DELIVERY_OK:'En difusión',AD_STATUS_DELIVERY_OK:'En difusión'};
const activityLabel=row=>row.active===true?'Activa':row.active===false?'Inactiva':'Sin estado confirmado';
function initialPeriod(){const end=new Date();const start=new Date(end);start.setDate(start.getDate()-29);return{since:start.toISOString().slice(0,10),until:end.toISOString().slice(0,10)};}

export default function TikTokAds(){
  const [source,setSource]=useState('report');
  return <><nav className="tiktok-report__source" aria-label="Fuente de publicidad de TikTok"><button type="button" className={`button ${source==='report'?'button--primary':'button--ghost'}`} aria-pressed={source==='report'} onClick={()=>setSource('report')}>Carga de reportes</button><button type="button" className={`button ${source==='api'?'button--primary':'button--ghost'}`} aria-pressed={source==='api'} onClick={()=>setSource('api')}>Conexión API</button></nav>{source==='report'?<TikTokAdsReports/>:<TikTokAdsApi/>}</>;
}
function TikTokAdsApi(){
  const [range,setRange]=useState(initialPeriod),[draft,setDraft]=useState(initialPeriod);
  const [level,setLevel]=useState('campaigns'),[status,setStatus]=useState('all'),[page,setPage]=useState(1);
  const [accountId,setAccountId]=useState(''),[accounts,setAccounts]=useState([]);
  const [campaign,setCampaign]=useState(null),[group,setGroup]=useState(null),[detail,setDetail]=useState(null);
  const [data,setData]=useState(null),[loading,setLoading]=useState(false),[error,setError]=useState(''),[refresh,setRefresh]=useState(0);
  const generation=useRef(0);
  const query=new URLSearchParams({...range,level,status,page:String(page),...(accountId?{advertiserId:accountId}:{}),...(campaign?{campaignId:campaign.id}:{}),...(group?{adgroupId:group.id}:{})}).toString();
  useEffect(()=>{
    const request=++generation.current;setLoading(true);setError('');setData(null);setDetail(null);
    api(`/marketing/tiktok-ads?${query}`,{cacheTtlMs:0}).then(result=>{if(generation.current===request){setData(result);setAccounts(result.accounts||[]);}})
      .catch(e=>{if(generation.current===request)setError(e.message||'No se pudo consultar TikTok Ads.');})
      .finally(()=>{if(generation.current===request)setLoading(false);});
    return()=>{generation.current=request+1;};
  },[query,refresh]);
  const money=value=>value==null?'—':data?.account?.currency?new Intl.NumberFormat('es-PE',{style:'currency',currency:data.account.currency}).format(value):`${number(value)} (moneda no informada)`;
  const budget=row=>row.budgetMode==='BUDGET_MODE_INFINITE'?'Sin límite configurado':row.budget==null?'Configurado en otro nivel / no informado':`${money(row.budget)}${row.budgetMode==='BUDGET_MODE_DAY'?' / día':row.budgetMode==='BUDGET_MODE_TOTAL'?' total':' (modalidad no informada)'}`;
  const navigate=(next,parentCampaign=null,parentGroup=null)=>{setLevel(next);setCampaign(parentCampaign);setGroup(parentGroup);setPage(1);setDetail(null);};
  const apply=e=>{e.preventDefault();if(!draft.since||!draft.until||draft.since>draft.until)return;setRange({...draft});setPage(1);};
  const columns=[['spend','Gasto real',money],['impressions','Impresiones',number],['reach','Alcance',number],['clicks','Clics',number],
    ['ctr','CTR',v=>v==null?'—':`${number(v)} %`],['cpc','Costo por clic',money],['cpm','Costo por mil impresiones',money],['conversions','Conversiones',number],['cpa','Costo por conversión',money]];
  return <section className="tiktok-ads" aria-label="Campañas y gastos de TikTok Ads">
    <header className="tiktok-ads__header"><div><span className="marketing-home__eyebrow">TikTok Ads · Consulta</span><h3>Campañas, grupos y anuncios</h3><p>Inversión y resultados publicitarios por período.</p></div>
      <button type="button" className="button button--ghost" disabled={loading} onClick={()=>setRefresh(x=>x+1)}><RefreshCw size={16}/>Actualizar campañas</button></header>
    <form className="tiktok-ads__filters" onSubmit={apply}>
      {!!accounts.length&&<label className="field"><span>Cuenta publicitaria</span><select value={accountId||data?.account?.id||accounts[0].id} onChange={e=>{setAccountId(e.target.value);navigate('campaigns');}}>{accounts.map(account=><option key={account.id} value={account.id}>{account.name} · {account.id}</option>)}</select></label>}
      <label className="field"><span>Desde</span><input type="date" required value={draft.since} onChange={e=>setDraft(x=>({...x,since:e.target.value}))}/></label>
      <label className="field"><span>Hasta</span><input type="date" required min={draft.since} value={draft.until} onChange={e=>setDraft(x=>({...x,until:e.target.value}))}/></label>
      <button className="button button--primary" disabled={loading||!draft.since||!draft.until||draft.since>draft.until}>Aplicar período</button>
      <label className="field"><span>Estado actual</span><select value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}><option value="all">Todas</option><option value="active">Activas · habilitadas</option><option value="inactive">Inactivas · deshabilitadas</option></select></label>
    </form>
    <nav className="tiktok-ads__tabs" aria-label="Nivel de TikTok Ads">{Object.entries(labels).map(([key,label])=><button type="button" key={key} className={`button ${level===key?'button--primary':'button--ghost'}`} aria-pressed={level===key} onClick={()=>navigate(key)}>{label}</button>)}</nav>
    {(campaign||group)&&<div className="tiktok-ads__scope"><button type="button" onClick={()=>navigate('campaigns')}>Todas las campañas</button>{campaign&&<><ChevronRight size={14}/><button type="button" onClick={()=>navigate('adgroups',campaign)}>{campaign.name}</button></>}{group&&<><ChevronRight size={14}/><span>{group.name}</span></>}</div>}
    {loading&&<p role="status">Consultando TikTok Ads…</p>}
    {error&&<Notice type="error">{error} No se muestran cifras de una consulta anterior.</Notice>}
    {data?.configured===false&&<div className="tiktok-ads__connection"><h4>Conexión publicitaria pendiente</h4><p>{data.message}</p><p>Se necesita autorizar la cuenta publicitaria en TikTok API for Business con permisos de lectura. No es necesario crear ni activar anuncios.</p><a className="button button--ghost" href="https://ads.tiktok.com/" target="_blank" rel="noopener noreferrer"><ExternalLink size={16}/>Abrir TikTok Ads Manager</a></div>}
    {data?.configured&&<>
      <p className="tiktok-ads__account"><strong>{data.account.name||'Cuenta publicitaria'}</strong> · {date(data.query.since)} al {date(data.query.until)} · Moneda: {data.account.currency||'No informada'} · Zona horaria: {data.account.timezone||'No informada'}</p>
      <div className="tiktok-ads__summary">{[['spend','Gasto real mostrado',money],['impressions','Impresiones mostradas',number],['clicks','Clics mostrados',number],['conversions','Conversiones mostradas',number]].map(([key,label,format])=><div key={key}><span>{label}</span><strong>{format(data.summary[key])}</strong></div>)}</div>
      <p className="tiktok-ads__note">Resumen de esta página, sin sumar campañas, grupos y anuncios entre sí. El presupuesto es una configuración; el gasto corresponde al período. Activa significa habilitada; consulta «Entrega» para saber si está difundiendo. El estado es actual, no histórico.</p>
      <div className="tiktok-ads__table"><table><thead><tr><th>{labels[level]}</th><th>Estado</th><th>Entrega</th><th>Presupuesto</th>{columns.map(([key,label])=><th key={key}>{label}</th>)}<th>Acciones</th></tr></thead><tbody>{data.rows.map(row=><tr key={row.id}><td><strong>{row.name}</strong><small>ID: {row.id}</small>{row.campaignName&&level!=='campaigns'&&<small>{row.campaignName}</small>}{row.adgroupName&&level==='ads'&&<small>{row.adgroupName}</small>}</td><td><span className={`tiktok-ads__badge ${row.active===true?'is-active':row.active===false?'is-inactive':''}`}>{activityLabel(row)}</span><small>{row.operationStatus||'No informado'}</small></td><td>{deliveryNames[row.deliveryStatus]||row.deliveryStatus||'No informada'}</td><td>{budget(row)}</td>{columns.map(([key,,format])=><td key={key}>{format(row.metrics[key])}</td>)}<td><div className="tiktok-ads__actions"><button type="button" className="button button--ghost" onClick={()=>setDetail(row)}>Ver detalle</button>{level==='campaigns'&&<button type="button" className="button button--ghost" onClick={()=>navigate('adgroups',row)}>Ver grupos</button>}{level==='adgroups'&&<button type="button" className="button button--ghost" onClick={()=>navigate('ads',campaign||{id:row.campaignId,name:row.campaignName},row)}>Ver anuncios</button>}</div></td></tr>)}</tbody></table></div>
      {!data.rows.length&&<p>No hay {labels[level].toLowerCase()} con los filtros seleccionados. Esto no sustituye un informe de gasto de toda la cuenta.</p>}
      <footer className="tiktok-ads__pagination"><span>{data.total} registros · Página {page} de {Math.max(1,data.pages)} · 20 por página</span><div><button type="button" className="button button--ghost" disabled={loading||page<=1} onClick={()=>setPage(x=>x-1)}>Anterior</button><button type="button" className="button button--ghost" disabled={loading||page>=data.pages} onClick={()=>setPage(x=>x+1)}>Siguiente</button></div></footer>
      <p className="tiktok-ads__note">Fuente: {data.source} · Consultado: {formatDate(data.fetchedAt,{hour:'2-digit',minute:'2-digit'})}. — indica que TikTok no devolvió la métrica. El alcance no se suma entre anuncios porque puede repetir personas.</p>
    </>}
    <Modal open={Boolean(detail)} title={detail?.name||'Detalle de TikTok Ads'} onClose={()=>setDetail(null)} extraWide>{detail&&<div className="tiktok-ads__detail"><p>{activityLabel(detail)} · Entrega: {deliveryNames[detail.deliveryStatus]||detail.deliveryStatus||'No informada'}</p><dl>{[['ID',detail.id],['Campaña',detail.campaignName],['Grupo',detail.adgroupName],['Objetivo',detail.objective],['Origen',detail.origin],['Presupuesto configurado',budget(detail)],['Inicio',date(detail.start)],['Fin',date(detail.end)],...columns.map(([key,label,format])=>[label,format(detail.metrics[key])])].filter(([,value])=>value!=null).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></div>}</Modal>
  </section>;
}
