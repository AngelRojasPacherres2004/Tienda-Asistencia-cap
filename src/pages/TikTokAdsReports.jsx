import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {Upload,ExternalLink,RefreshCw,Video} from 'lucide-react';
import {api,apiUrl,formatDate} from '../lib/api';
import {Modal,Notice} from '../components/UI';
import SocialVideoPreview from '../components/SocialVideoPreview';
import {tikTokHierarchyRows} from '../../shared/tiktok-report-hierarchy.js';
import {parseReportCsv,parseTikTokReport,reportMetrics,reportLevels,reportVideoUrl,mergeReportVideos,reportPerformance} from '../../shared/tiktok-ads-report.js';

const number=v=>v==null?'—':Number(v).toLocaleString('es-PE',{maximumFractionDigits:2});
const statusLabel=row=>row.status||(row.active===true?'Activa':row.active===false?'Inactiva':'No informado');
const freshMetadata=()=>({accountId:'',accountName:'',since:'',until:'',level:'ads',currency:'PEN',numberFormat:'en'});
function ImportedVideoPreview({url}){
  let valid;try{valid=reportVideoUrl(url);}catch{return null;}
  if(!valid)return null;
  const id=valid.match(/\/video\/(\d+)/)[1];
  return <div className="tiktok-report__import-video"><SocialVideoPreview key={valid} id={id} url={valid} cover={apiUrl(`/marketing/tiktok-cover?id=${id}`)}/></div>;
}
async function readGrid(file){
  if(!file||file.size>12*1024*1024)throw new Error('Selecciona un reporte CSV o XLSX de hasta 12 MB.');
  if(/\.csv$/i.test(file.name)){
    let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());}catch{throw new Error('Exporta el CSV como UTF-8 o utiliza el archivo XLSX de TikTok.');}
    return parseReportCsv(text);
  }
  if(!/\.xlsx$/i.test(file.name))throw new Error('Selecciona el archivo XLSX o CSV exportado de TikTok Ads Manager.');
  const {default:ExcelJS}=await import('exceljs');
  const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(await file.arrayBuffer());
  const sheets=workbook.worksheets.filter(s=>s.actualRowCount>1);
  if(sheets.length!==1)throw new Error('Exporta un reporte con una sola hoja de detalle. No combines campañas, grupos y anuncios.');
  const sheet=sheets[0];if(sheet.actualRowCount>5060||sheet.actualColumnCount>200)throw new Error('Máximo 5,000 filas y 200 columnas. Reduce el período del reporte.');
  const grid=[];sheet.eachRow({includeEmpty:true},row=>{
    grid.push(Array.from({length:sheet.columnCount},(_,i)=>{
      const cell=row.getCell(i+1),value=cell.value;
      if(value&&typeof value==='object'){
        if('formula' in value||'sharedFormula' in value)throw new Error('El reporte contiene fórmulas. Usa la exportación original de TikTok, sin fórmulas.');
        if(value.richText)return value.richText.map(p=>p.text).join('');
        if(value.hyperlink)return value.hyperlink;
        if(value instanceof Date)return value.toISOString();
        throw new Error('Hay una celda de Excel que no se puede leer. Usa la exportación original.');
      }
      return value;
    }));
  });return grid;
}

export default function TikTokAdsReports(){
  const [reports,setReports]=useState([]),[selected,setSelected]=useState(''),[report,setReport]=useState(null);
  const [viewLevel,setViewLevel]=useState('campaigns'),[campaign,setCampaign]=useState(null),[adgroup,setAdgroup]=useState(null);
  const [loading,setLoading]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [status,setStatus]=useState('all'),[search,setSearch]=useState(''),[page,setPage]=useState(1),[detail,setDetail]=useState(null);
  const [open,setOpen]=useState(false),[metadata,setMetadata]=useState(freshMetadata),[grid,setGrid]=useState(null),[filename,setFilename]=useState('');
  const [preview,setPreview]=useState(null),[previewPage,setPreviewPage]=useState(1),[importError,setImportError]=useState(''),[busy,setBusy]=useState(false);
  const request=useRef(0),fileRequest=useRef(0);
  const [links,setLinks]=useState({}),[linkError,setLinkError]=useState('');
  const [linksVersion,setLinksVersion]=useState(0);
  const [videoDraft,setVideoDraft]=useState(''),[videoConfirmed,setVideoConfirmed]=useState(false),[videoError,setVideoError]=useState(''),[videoNotice,setVideoNotice]=useState('');
  const [videos,setVideos]=useState(null),[videosLoading,setVideosLoading]=useState(false),[linkSaving,setLinkSaving]=useState(false);
  const selectedVersion=reports.find(item=>item.id===selected)?.importedAt;
  const loadList=useCallback(async(preferred)=>{
    try{const result=await api('/marketing/tiktok-ads-reports',{cacheTtlMs:0});setReports(result.reports||[]);
      setSelected(current=>preferred||((result.reports||[]).some(r=>r.id===current)?current:result.reports?.[0]?.id||''));
      if(!result.reports?.length)setLoading(false);
    }catch(e){setError(e.message);setLoading(false);}
  },[]);
  useEffect(()=>{loadList();},[loadList]);
  useEffect(()=>{
    if(!selected)return;
    const current=++request.current;setReport(null);setDetail(null);setLinks({});setError('');setLoading(true);setPage(1);
    api(`/marketing/tiktok-ads-reports/${selected}`,{cacheTtlMs:0}).then(data=>{if(request.current===current){setReport(data);setViewLevel(data.level==='ads'?'campaigns':data.level);setCampaign(null);setAdgroup(null);}})
      .catch(e=>{if(request.current===current)setError(e.message);}).finally(()=>{if(request.current===current)setLoading(false);});
    return()=>{request.current=current+1;};
  },[selected,selectedVersion]);
  const hierarchy=useMemo(()=>!report?[]:report.level==='ads'?tikTokHierarchyRows(report.rows,viewLevel,{campaignId:campaign?.id,adgroupId:adgroup?.id}):report.rows,[report,viewLevel,campaign,adgroup]);
  const filtered=useMemo(()=>hierarchy.filter(row=>(status==='all'||status==='active'&&row.active===true||status==='inactive'&&row.active===false)
    &&[row.name,row.id,row.campaignName,row.adgroupName].filter(Boolean).join(' ').toLowerCase().includes(search.toLowerCase().trim())),[hierarchy,status,search]);
  const summary=reportMetrics(filtered),visible=filtered.slice((page-1)*20,page*20).map(row=>({...row,videoUrl:links[row.id]?.url||row.videoUrl,
    videoUrls:links[row.id]?.urls||[links[row.id]?.url||row.videoUrl].filter(Boolean)})),pages=Math.max(1,Math.ceil(filtered.length/20));
  const visibleIds=viewLevel==='ads'?visible.map(row=>row.id).join(','):'',reportId=report?.id,reportLevel=report?.level;
  useEffect(()=>{
    if(!reportId||reportLevel!=='ads'||!visibleIds)return;
    let cancelled=false;setLinkError('');
    api(`/marketing/tiktok-ads-reports/${reportId}/videos?ids=${visibleIds}`,{cacheTtlMs:0}).then(result=>{
      if(!cancelled)setLinks(current=>({...current,...Object.fromEntries(result.links.map(link=>[link.adId,link]))}));
    }).catch(e=>{if(!cancelled)setLinkError(e.message);});
    return()=>{cancelled=true;};
  },[reportId,reportLevel,visibleIds,linksVersion]);
  const openDetail=row=>{setDetail(row);setVideoDraft(row.videoUrl||'');setVideoConfirmed(false);setVideoError('');setVideoNotice('');setVideos(null);};
  const resetView=()=>{setPage(1);setStatus('all');setSearch('');setDetail(null);};
  const changeLevel=level=>{setViewLevel(level);if(level==='campaigns'){setCampaign(null);setAdgroup(null);}else if(level==='adgroups')setAdgroup(null);resetView();};
  const enterRow=row=>{if(viewLevel==='campaigns'){setCampaign({id:row.id,name:row.name});setAdgroup(null);setViewLevel('adgroups');}else{setAdgroup({id:row.id,name:row.name});setViewLevel('ads');}resetView();};
  const loadVideos=async(cursor=null)=>{
    setVideosLoading(true);setVideoError('');
    try{const result=await api(`/marketing/tiktok-insights${cursor?`?cursor=${encodeURIComponent(cursor)}`:''}`,{cacheTtlMs:0});
      if(result.videoError)throw new Error(result.videoError);
      setVideos(previous=>({...result,videos:cursor?[...(previous?.videos||[]),...result.videos]:result.videos}));
    }catch(e){setVideoError(e.message);}finally{setVideosLoading(false);}
  };
  const saveVideo=async()=>{
    setVideoError('');setLinkSaving(true);
    try{
      const url=reportVideoUrl(videoDraft);if(!url)throw new Error('Pega el enlace del video o selecciónalo de tu cuenta.');
      const result=await api(`/marketing/tiktok-ads-reports/${report.id}/videos`,{method:'POST',body:{adId:detail.id,urls:[...new Set([...(detail.videoUrls||[]),url])],confirmed:videoConfirmed}});
      setLinks(current=>({...current,[detail.id]:result}));setDetail(current=>({...current,videoUrl:result.url,videoUrls:result.urls}));setVideoDraft(url);setVideoConfirmed(false);
      setVideoNotice('Video vinculado. Se conserva para este anuncio de esta cuenta en nuevas cargas. El gasto no cambia.');
    }catch(e){setVideoError(e.message);}finally{setLinkSaving(false);}
  };
  let previewVideoUrl=null;try{previewVideoUrl=reportVideoUrl(videoDraft);}catch{ /* Input may be incomplete while typing. */ }
  const performance=reportPerformance(detail?.metrics);
  const money=v=>v==null?'—':new Intl.NumberFormat('es-PE',{style:'currency',currency:report?.currency||metadata.currency}).format(v);
  const startImport=()=>{setOpen(true);setMetadata(report?{...freshMetadata(),accountId:report.accountId,accountName:report.accountName,currency:report.currency}:freshMetadata());
    setGrid(null);setPreview(null);setFilename('');setImportError('');setPreviewPage(1);};
  const edit=(key,value)=>{setMetadata(m=>({...m,[key]:value}));setPreview(null);};
  const chooseFile=async event=>{
    const file=event.target.files?.[0];if(!file)return;
    const current=++fileRequest.current;setBusy(true);setImportError('');setGrid(null);setPreview(null);
    try{const data=await readGrid(file);if(fileRequest.current!==current)return;setGrid(data);setFilename(file.name);
      const dates=file.name.match(/(\d{4}-\d{2}-\d{2})\s+to\s+(\d{4}-\d{2}-\d{2})/i);
      const name=file.name.split(/-Campaign Report-|_Campaign Report_/i)[0];
      setMetadata(m=>({...m,...(dates?{since:dates[1],until:dates[2]}:{}),accountName:m.accountName||name}));
    }catch(e){if(fileRequest.current===current)setImportError(e.message);}finally{if(fileRequest.current===current)setBusy(false);}
  };
  const review=()=>{try{setPreview(parseTikTokReport(grid,metadata));setPreviewPage(1);setImportError('');}catch(e){setImportError(e.message);setPreview(null);}};
  const save=async()=>{
    setBusy(true);setImportError('');
    try{
      const saved=await api('/marketing/tiktok-ads-reports',{method:'POST',body:{...preview,filename}});
      setOpen(false);setStatus('all');setSearch('');setNotice('Reporte guardado. Se reemplazó la misma cuenta, nivel y período si ya existía; no se sumaron copias.');
      if(saved.id===selected){setSelected('');setReport(null);}
      await loadList(saved.id);
    }catch(e){setImportError(e.message);}finally{setBusy(false);}
  };
  return <section className="tiktok-ads" aria-label="Reportes importados de TikTok Ads">
    <header className="tiktok-ads__header"><div><span className="marketing-home__eyebrow">TikTok Ads · Reporte importado</span><h3>Gastos y anuncios promocionados</h3><p>Datos del archivo exportado de Ads Manager. Se actualizan al cargar otro reporte.</p></div>
      <div className="tiktok-report__buttons"><button className="button button--ghost" type="button" disabled={loading} onClick={()=>{setLinksVersion(v=>v+1);loadList();}}><RefreshCw size={16}/>Actualizar lista</button><button className="button button--primary" type="button" onClick={startImport}><Upload size={16}/>Cargar reporte</button></div></header>
    {notice&&<Notice>{notice}</Notice>}{error&&<Notice type="error">{error}</Notice>}{linkError&&<Notice type="error">{linkError} Los gastos del reporte se mantienen visibles.</Notice>}
    {!!reports.length&&<div className="tiktok-ads__filters"><label className="field"><span>Cuenta y período del reporte</span><select value={selected} onChange={e=>setSelected(e.target.value)}>{reports.map(r=><option key={r.id} value={r.id}>{r.accountName} · {r.since} al {r.until} · {reportLevels[r.level]}</option>)}</select></label></div>}
    {loading&&<p role="status">Cargando reportes…</p>}
    {!loading&&!reports.length&&!error&&<div className="tiktok-ads__connection"><h4>Importa tu reporte de gastos</h4><p>En TikTok Ads Manager selecciona la cuenta y el período, entra a «Anuncio» y usa «Más → Exportar datos». Exporta el total del período, sin desglose por día o audiencia, incluyendo ID, Nombre, Gasto y Moneda.</p><p>También se admiten reportes de campañas o grupos por separado. No se suman entre sí.</p><a className="button button--ghost" href="https://ads.tiktok.com/" target="_blank" rel="noopener noreferrer"><ExternalLink size={16}/>Abrir TikTok Ads Manager</a></div>}
    {report&&<>
      <p><strong>{report.accountName}</strong> · Cuenta {report.accountId} · {formatDate(report.since)} al {formatDate(report.until)} · {reportLevels[report.level]} · {report.currency}</p>
      {report.level==='ads'&&<>
        <div className="tiktok-ads__tabs" role="tablist" aria-label="Niveles de TikTok Ads">{[['campaigns','Campañas'],['adgroups','Grupos de anuncios'],['ads','Anuncios']].map(([key,label])=><button key={key} type="button" role="tab" aria-selected={viewLevel===key} className={`button ${viewLevel===key?'button--primary':'button--ghost'}`} onClick={()=>changeLevel(key)}>{label}</button>)}</div>
        <nav className="tiktok-ads__scope" aria-label="Campaña y grupo seleccionados"><button type="button" onClick={()=>changeLevel('campaigns')}>Todas las campañas</button>{campaign&&<><span>›</span><button type="button" onClick={()=>changeLevel('adgroups')}>{campaign.name}</button></>}{adgroup&&<><span>›</span><span>{adgroup.name}</span></>}</nav>
        {viewLevel!=='ads'&&<p className="tiktok-ads__note">Totales calculados desde los anuncios del reporte, sin sumar campañas y grupos entre sí. El estado indica si contienen anuncios activos al exportar; no cambia su configuración en TikTok. Los videos se muestran al entrar a Anuncios.</p>}
      </>}
      <div className="tiktok-ads__filters"><label className="field"><span>Buscar anuncio, nombre o ID</span><input value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}}/></label><label className="field"><span>Estado al exportar</span><select value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}><option value="all">Todos</option><option value="active">Activos</option><option value="inactive">Inactivos</option></select></label></div>
      <div className="tiktok-ads__summary">{[['spend','Gasto del filtro',money],['impressions','Impresiones',number],['clicks','Clics de destino',number],['conversions','Conversiones',number]].map(([k,label,format])=><div key={k}><span>{label}</span><strong>{format(summary[k])}</strong></div>)}</div>
      <p className="tiktok-ads__note">Totales de los {filtered.length} registros filtrados, incluyendo todas las páginas. El estado corresponde al archivo importado y puede haber cambiado en TikTok. — significa no informado; el alcance no se suma.</p>
      {report.level==='ads'&&viewLevel==='ads'&&<section aria-label="Videos de los anuncios importados" className="tiktok-report__gallery-section">
        <h4>Videos de los anuncios · página {page}</h4>
        <p>El archivo de gastos no incluye los videos. Vincula la publicación exacta una sola vez; se conservará para próximas cargas del mismo anuncio.</p>
        <div className="tiktok-report__gallery">{visible.map(row=><article key={`${report.id}-${row.id}`} className="tiktok-report__video-card">
          {row.videoUrls.length>0?<div className="tiktok-report__ad-videos">{row.videoUrls.map((url,index)=><div key={url}>{row.videoUrls.length>1&&<p>Video {index+1} de {row.videoUrls.length}</p>}<ImportedVideoPreview url={url}/></div>)}</div>:<div className="tiktok-report__missing-video"><Video size={30}/><span>Video pendiente de vincular</span></div>}
          <h5>{row.name}</h5><span className={`tiktok-ads__badge ${row.active===true?'is-active':row.active===false?'is-inactive':''}`}>{statusLabel(row)}</span>
          <dl><div><dt>Gasto del período</dt><dd>{money(row.metrics.spend)}</dd></div><div><dt>Impresiones</dt><dd>{number(row.metrics.impressions)}</dd></div></dl>
          <button className="button button--ghost" type="button" onClick={()=>openDetail(row)}>{row.videoUrl?'Video y detalle':'Vincular video'}</button>
        </article>)}</div>
      </section>}
      <div className="tiktok-ads__table tiktok-report__table"><table><thead><tr><th>{reportLevels[viewLevel]}</th><th>Estado al exportar</th><th>Gasto real</th><th>Impresiones</th><th>Clics</th><th>Alcance</th><th>{viewLevel==='ads'?'Video / detalle':'Ver nivel siguiente'}</th></tr></thead><tbody>{visible.map(row=><tr key={row.id}><td><strong>{row.name}</strong>{!row.id.startsWith('unassigned')&&<small>ID: {row.id}</small>}{row.derived&&<small>{row.adCount} anuncios{viewLevel==='campaigns'?` · ${row.groupCount} grupos`:''}</small>}{row.adgroupName&&<small>Grupo: {row.adgroupName}</small>}{row.campaignName&&<small>Campaña: {row.campaignName}</small>}</td><td><span className={`tiktok-ads__badge ${row.active===true?'is-active':row.active===false?'is-inactive':''}`}>{statusLabel(row)}</span>{row.delivery&&<small>{row.delivery}</small>}</td><td>{money(row.metrics.spend)}</td><td>{number(row.metrics.impressions)}</td><td>{number(row.metrics.clicks)}</td><td>{number(row.metrics.reach)}</td><td>{row.derived?<button type="button" className="button button--ghost" onClick={()=>enterRow(row)}>{viewLevel==='campaigns'?'Ver grupos de anuncios':'Ver anuncios'}</button>:<>{row.videoUrl&&<img className="tiktok-report__thumb" src={apiUrl(`/marketing/tiktok-cover?id=${row.videoUrl.match(/\/video\/(\d+)/)?.[1]}`)} alt="Video del anuncio" loading="lazy" onError={e=>{e.currentTarget.style.display='none';}}/>}<button className="button button--ghost" type="button" onClick={()=>openDetail(row)}>{row.videoUrl?<Video size={16}/>:null}Ver detalle</button>{row.videoUrl&&<a href={row.videoUrl} target="_blank" rel="noopener noreferrer">Abrir video en TikTok</a>}</>}</td></tr>)}</tbody></table></div>
      {!filtered.length&&<p>No hay registros con estos filtros.</p>}
      <footer className="tiktok-ads__pagination"><span>Página {page} de {pages} · Máximo 20 registros por página</span><div><button className="button button--ghost" disabled={page<=1} onClick={()=>setPage(p=>p-1)}>Anterior</button><button className="button button--ghost" disabled={page>=pages} onClick={()=>setPage(p=>p+1)}>Siguiente</button></div></footer>
      <p className="tiktok-ads__note">Fuente: {report.source} · {report.filename} · Cargado: {formatDate(report.importedAt,{hour:'2-digit',minute:'2-digit'})}. Solo se muestra este reporte; no se mezclan cuentas, monedas ni períodos.</p>
    </>}
    <Modal open={Boolean(detail)} title="Video y gasto del anuncio" onClose={()=>{if(!linkSaving)setDetail(null);}} extraWide>{detail&&<>
      <div className="tiktok-report__detail">
        {previewVideoUrl?<SocialVideoPreview key={previewVideoUrl} id={previewVideoUrl.match(/\/video\/(\d+)/)?.[1]} url={previewVideoUrl} cover={apiUrl(`/marketing/tiktok-cover?id=${previewVideoUrl.match(/\/video\/(\d+)/)?.[1]}`)}/>:<div className="tiktok-ads__connection"><Video size={32}/><h4>Vincula el video de este anuncio</h4><p>Selecciona la publicación de tu cuenta o pega el enlace público exacto del video promocionado.</p></div>}
        <div><h3>{detail.name}</h3><p>{statusLabel(detail)} · {detail.delivery||'Sin detalle de entrega'}</p><dl className="tiktok-report__metrics">{[['Gasto',money(detail.metrics.spend)],['Impresiones',number(detail.metrics.impressions)],['Clics de destino',number(detail.metrics.clicks)],['Alcance · personas únicas',detail.metrics.reach==null?'No incluido en el reporte':number(detail.metrics.reach)],['CTR de destino',performance.ctr==null?'—':number(performance.ctr)+'%'],['Costo por clic de destino',money(performance.cpc)],['Costo por mil impresiones',money(performance.cpm)],['Frecuencia',performance.frequency==null?'No disponible':number(performance.frequency)],['Conversiones atribuidas',number(detail.metrics.conversions)],['Costo por conversión',money(performance.cpa)]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><p className="tiktok-ads__note">Período del reporte: {formatDate(report.since)} al {formatDate(report.until)} · {report.currency}. CTR, CPC, CPM y costo por conversión se calculan con los datos de este anuncio y período. No son métricas acumuladas del video público.</p>{detail.metrics.reach==null&&<Notice>El archivo cargado no incluye Alcance. Exporta el mismo período desde Ads Manager añadiendo «Alcance» y vuelve a cargarlo. No se obtiene a partir de las impresiones ni se suman personas entre anuncios.</Notice>}</div>
      </div>
      {report.level==='ads'&&<div className="tiktok-report__link-editor"><h4>Video asociado al anuncio</h4>
        {detail.videoUrls?.length>1&&<div className="tiktok-report__buttons" aria-label="Videos de este anuncio">{detail.videoUrls.map((url,index)=><button key={url} type="button" className="button button--ghost" disabled={linkSaving} onClick={()=>{setVideoDraft(url);setVideoConfirmed(false);}}>Ver video {index+1} de {detail.videoUrls.length}</button>)}</div>}
        <label className="field"><span>Enlace público del video de TikTok</span><input type="url" value={videoDraft} disabled={linkSaving} placeholder="https://www.tiktok.com/@cuenta/video/…" onChange={e=>{setVideoDraft(e.target.value);setVideoConfirmed(false);setVideoNotice('');}}/></label>
        <div className="tiktok-report__buttons"><button className="button button--ghost" disabled={videosLoading||linkSaving} onClick={()=>loadVideos()}>Elegir video de mi cuenta</button></div>
        {videosLoading&&<p role="status">Consultando videos de tu cuenta…</p>}
        {videos&&<><p>Comprueba que la publicación sea la utilizada en este anuncio. No se selecciona por parecido del nombre.</p><div className="tiktok-report__video-picker">{videos.videos.map(video=><button type="button" key={video.id} className="tiktok-report__video-option" disabled={linkSaving||!video.url} onClick={()=>{setVideoDraft(video.url||'');setVideoConfirmed(false);setVideoNotice('');}}>{video.cover&&<img src={video.cover} alt="" loading="lazy"/>}<span>{video.title||'Video sin título'}<small>{video.publishedAt?formatDate(video.publishedAt):''}</small></span></button>)}</div>{videos.nextCursor&&<button className="button button--ghost" disabled={videosLoading||linkSaving} onClick={()=>loadVideos(videos.nextCursor)}>Ver más videos de mi cuenta</button>}</>}
        <label className="tiktok-report__confirmation"><input type="checkbox" checked={videoConfirmed} disabled={linkSaving} onChange={e=>setVideoConfirmed(e.target.checked)}/>Confirmo que este es el video exacto del anuncio «{detail.name}».</label>
        {videoError&&<Notice type="error">{videoError}</Notice>}{videoNotice&&<Notice>{videoNotice}</Notice>}
        <button className="button button--primary" disabled={!previewVideoUrl||!videoConfirmed||linkSaving} onClick={saveVideo}>{linkSaving?'Guardando…':'Guardar video del anuncio'}</button>
      </div>}
    </>}</Modal>
    <Modal open={open} title="Cargar reporte de TikTok Ads" onClose={()=>{if(!busy){fileRequest.current++;setOpen(false);}}} extraWide>
      <p>Selecciona la exportación original XLSX o CSV. Confirma la cuenta y el período completo: un archivo agregado no permite consultar días sueltos. La misma cuenta, nivel y período se reemplazan sin duplicar gastos.</p>
      <div className="tiktok-report__import-grid">
        <label className="field"><span>Archivo XLSX o CSV · hasta 12 MB</span><input type="file" accept=".xlsx,.csv" disabled={busy} onChange={chooseFile}/></label>
        <label className="field"><span>Nivel exportado</span><select value={metadata.level} disabled={busy} onChange={e=>edit('level',e.target.value)}>{Object.entries(reportLevels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
        <label className="field"><span>ID de cuenta publicitaria</span><input value={metadata.accountId} disabled={busy} onChange={e=>edit('accountId',e.target.value.trim())} inputMode="numeric"/><small>Cópialo del selector de cuentas de TikTok Ads Manager.</small></label>
        <label className="field"><span>Nombre de la cuenta</span><input value={metadata.accountName} disabled={busy} onChange={e=>edit('accountName',e.target.value)}/></label>
        <label className="field"><span>Desde · según el archivo</span><input type="date" value={metadata.since} disabled={busy} onChange={e=>edit('since',e.target.value)}/></label>
        <label className="field"><span>Hasta · según el archivo</span><input type="date" min={metadata.since} value={metadata.until} disabled={busy} onChange={e=>edit('until',e.target.value)}/></label>
        <label className="field"><span>Moneda del reporte</span><select value={metadata.currency} disabled={busy} onChange={e=>edit('currency',e.target.value)}><option value="PEN">PEN · Soles</option><option value="USD">USD · Dólares</option><option value="EUR">EUR · Euros</option></select></label>
        <label className="field"><span>Formato de los importes escritos</span><select value={metadata.numberFormat} disabled={busy} onChange={e=>edit('numberFormat',e.target.value)}><option value="en">1,234.56 · exportación XLSX de TikTok</option><option value="es">1.234,56 · decimal con coma</option></select></label>
      </div>
      {importError&&<Notice type="error">{importError}</Notice>}{busy&&<p role="status">Procesando reporte…</p>}
      <div className="tiktok-report__buttons"><button className="button button--ghost" disabled={!grid||busy} onClick={review}>Revisar archivo</button></div>
      {preview&&<><Notice>Se importarán {preview.rows.length} registros. Se excluyeron {preview.discardedTotals} filas de totales. Gasto: {new Intl.NumberFormat('es-PE',{style:'currency',currency:preview.currency}).format(reportMetrics(preview.rows).spend)}.</Notice>
        <p>Incluye la columna «URL del video» en el reporte o carga aquí un archivo XLSX/CSV con «ID del anuncio» y «URL del video». Los videos se incluyen en esta misma subida y aparecen automáticamente al guardar, asociados por ID exacto.</p>
        {preview.level==='ads'&&<label className="field"><span>Incluir enlaces de videos en esta subida · XLSX o CSV</span><input type="file" accept=".xlsx,.csv" disabled={busy} onChange={async e=>{const file=e.target.files?.[0];if(!file)return;setBusy(true);setImportError('');try{const videoGrid=await readGrid(file);setPreview(mergeReportVideos(preview,videoGrid));}catch(error){setImportError(error.message);}finally{setBusy(false);e.target.value='';}}}/></label>}
        <p>{preview.rows.filter(row=>row.videoUrl).length} de {preview.rows.length} anuncios con video incluido.</p>
        <div className="tiktok-ads__table tiktok-report__preview"><table><thead><tr><th>Anuncio / registro</th><th>Gasto</th><th>Enlace del video · opcional</th></tr></thead><tbody>{preview.rows.slice((previewPage-1)*20,previewPage*20).map((row,i)=><tr key={row.id}><td>{row.name}<small>{row.id}</small></td><td>{number(row.metrics.spend)} {preview.currency}</td><td><input aria-label={`Enlace del video ${row.id}`} type="url" value={row.videoUrl||''} disabled={busy} placeholder="https://www.tiktok.com/@cuenta/video/…" onChange={e=>{const index=(previewPage-1)*20+i;setPreview(p=>({...p,rows:p.rows.map((r,j)=>j===index?{...r,videoUrl:e.target.value}:r)}));}} onBlur={e=>{try{reportVideoUrl(e.target.value);setImportError('');}catch(err){setImportError(err.message);}}}/><ImportedVideoPreview url={row.videoUrl}/></td></tr>)}</tbody></table></div>
        <div className="tiktok-ads__pagination"><span>Página {previewPage} de {Math.ceil(preview.rows.length/20)}</span><div><button className="button button--ghost" disabled={busy||previewPage<=1} onClick={()=>setPreviewPage(p=>p-1)}>Anterior en vista previa</button><button className="button button--ghost" disabled={busy||previewPage*20>=preview.rows.length} onClick={()=>setPreviewPage(p=>p+1)}>Siguiente en vista previa</button></div></div>
        <button className="button button--primary" disabled={busy} onClick={save}>Confirmar cuenta y período · Guardar reporte</button>
      </>}
    </Modal>
  </section>;
}
