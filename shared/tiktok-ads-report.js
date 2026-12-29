const invalid = message => Object.assign(new Error(message), {status:400});
export const REPORT_LIMIT = 5000;
export const reportLevels = {campaigns:'Campañas',adgroups:'Grupos de anuncios',ads:'Anuncios / videos promocionados'};
const key = value => String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const aliases = {
  adId:['Identificación del anuncio','ID del anuncio','Ad ID','ad_id'], adName:['Nombre del anuncio','Ad name','ad_name'],
  adgroupId:['ID del grupo de anuncios','Ad group ID','adgroup_id'], adgroupName:['Nombre del grupo de anuncios','Ad group name','adgroup_name'],
  campaignId:['ID de la campaña','ID de campaña','Campaign ID','campaign_id'], campaignName:['Nombre de la campaña','Nombre de campaña','Campaign name','campaign_name'],
  spend:['Gasto','Spend','Cost','Importe gastado','Gasto total'], impressions:['Impresiones','Impressions'],
  clicks:['Clics (destino)','Clicks (destination)','Destination clicks','Clics','Clicks'],
  reach:['Alcance','Reach'], conversions:['Conversiones','Conversions'], status:['Estado primario','Estado','Primary status','Status','Operation status'],
  delivery:['Estado secundario','Secondary status','Delivery status'], currency:['Moneda','Currency'],
  videoUrl:['URL del video','Enlace del video','Video URL','TikTok post URL','Post URL'],
};
const validDate = value => typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;
const empty = value => value==null || String(value).trim()==='' || String(value).trim()==='-';
export function reportMetadata(input){
  if(!input || !reportLevels[input.level]) throw invalid('Selecciona el nivel del reporte.');
  if(!/^\d{6,30}$/.test(input.accountId||'')) throw invalid('Copia el ID de la cuenta publicitaria de TikTok.');
  if(typeof input.accountName!=='string'||!input.accountName.trim()||input.accountName.length>160) throw invalid('Escribe el nombre de la cuenta publicitaria.');
  if(!validDate(input.since)||!validDate(input.until)||input.since>input.until || Date.parse(input.until)-Date.parse(input.since)>365*86400000) throw invalid('Confirma el período completo del archivo, con un máximo de 366 días.');
  if(!/^[A-Z]{3}$/.test(input.currency||'')) throw invalid('Selecciona una moneda válida.');
  if(!['en','es'].includes(input.numberFormat)) throw invalid('Selecciona el formato de números.');
  return {accountId:input.accountId,accountName:input.accountName.trim(),since:input.since,until:input.until,
    level:input.level,currency:input.currency,numberFormat:input.numberFormat};
}
export function reportVideoUrl(value){
  if(empty(value)) return null;
  let url;try{url=new URL(String(value).trim());}catch{throw invalid('El enlace del video debe ser una URL completa de TikTok.');}
  if(url.protocol!=='https:'||!['www.tiktok.com','tiktok.com'].includes(url.hostname)||url.username||url.password||url.port
    ||!/^\/@[\w.-]+\/video\/\d{10,30}\/?$/.test(url.pathname)) throw invalid('Usa el enlace público https://www.tiktok.com/@cuenta/video/ID.');
  return `https://www.tiktok.com${url.pathname.replace(/\/$/,'')}`;
}
export function mergeReportVideos(report,grid){
  if(report.level!=='ads')throw invalid('Los enlaces de videos requieren un reporte de anuncios.');
  if(!Array.isArray(grid)||grid.length<2||grid.length>REPORT_LIMIT+1)throw invalid('El archivo de videos debe incluir encabezados y hasta 5,000 anuncios.');
  const headers=grid[0].map(key);
  const find=names=>headers.map((h,i)=>names.map(key).includes(h)?i:-1).filter(i=>i>=0);
  const ids=find(aliases.adId),urls=find(aliases.videoUrl);
  if(ids.length!==1||urls.length!==1)throw invalid('El archivo de videos necesita las columnas «ID del anuncio» y «URL del video», sin encabezados repetidos.');
  const known=new Map(report.rows.map(row=>[row.id,row])),links=new Map();
  for(const row of grid.slice(1)){
    if(row.every(empty))continue;
    const raw=row[ids[0]],id=String(raw??'').trim();
    if(typeof raw==='number'&&!Number.isSafeInteger(raw)||!/^\d{1,30}$/.test(id))throw invalid('Los IDs de anuncios deben conservarse como texto, sin redondear.');
    if(!known.has(id))throw invalid(`El anuncio ${id} no pertenece al reporte seleccionado.`);
    if(links.has(id))throw invalid(`El anuncio ${id} está repetido en el archivo de videos.`);
    const url=reportVideoUrl(row[urls[0]]);
    if(!url)throw invalid(`Falta el enlace del video del anuncio ${id}.`);
    if(known.get(id).videoUrl&&known.get(id).videoUrl!==url)throw invalid(`El anuncio ${id} tiene enlaces diferentes entre ambos archivos.`);
    links.set(id,url);
  }
  if(!links.size)throw invalid('El archivo no contiene enlaces de videos.');
  return {...report,rows:report.rows.map(row=>({...row,videoUrl:links.get(row.id)||row.videoUrl}))};
}
export function reportNumber(value,format,label){
  if(empty(value))return null;
  if(typeof value==='number'){if(Number.isFinite(value)&&value>=0&&value<=1e12)return value;throw invalid(`${label}: número fuera de rango.`);}
  const text=String(value).trim().replace(/\u00a0/g,' ');
  const pattern=format==='es'?/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?$/:/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/;
  if(!pattern.test(text))throw invalid(`${label}: «${text.slice(0,40)}» no coincide con el formato de números seleccionado.`);
  const n=Number(format==='es'?text.replace(/\./g,'').replace(',','.'):text.replace(/,/g,''));
  if(!Number.isFinite(n)||n<0||n>1e12)throw invalid(`${label}: número fuera de rango.`);
  return n;
}
export function parseReportCsv(text){
  if(typeof text!=='string'||text.length>12*1024*1024)throw invalid('El CSV supera el límite de 12 MB.');
  text=text.replace(/^\ufeff/,'');
  const first=text.split(/\r?\n/,1)[0];
  const delimiter=['\t',';',','].map(d=>[d,first.split(d).length]).sort((a,b)=>b[1]-a[1])[0][0];
  const rows=[];let row=[],field='',quoted=false,closed=false;
  const push=()=>{row.push(field);field='';closed=false;if(row.length>200)throw invalid('El reporte tiene demasiadas columnas.');};
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){if(c==='"'){if(text[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}else field+=c;}
    else if(c==='"'){if(field||closed)throw invalid('El CSV tiene comillas mal formadas.');quoted=true;}
    else if(c===delimiter)push();
    else if(c==='\r'||c==='\n'){if(c==='\r'&&text[i+1]==='\n')i++;push();rows.push(row);row=[];if(rows.length>REPORT_LIMIT+60)throw invalid(`Máximo ${REPORT_LIMIT} filas de detalle.`);}
    else{if(closed&&!/\s/.test(c))throw invalid('El CSV tiene texto después de una celda entre comillas.');if(!closed)field+=c;}
  }
  if(quoted)throw invalid('El CSV tiene una celda entre comillas sin cerrar.');
  if(field||row.length||closed){push();rows.push(row);}
  return rows;
}
function stringId(value,label){
  if(typeof value==='number'&&!Number.isSafeInteger(value))throw invalid(`${label}: Excel alteró un ID largo. Exporta el ID como texto o usa CSV.`);
  const id=String(value??'').trim();if(!/^\d{1,30}$/.test(id))throw invalid(`${label}: identificador ausente o inválido.`);return id;
}
function optionalId(value,label){return empty(value)?null:stringId(value,label);}
const activity=value=>['activo','activa','active','enable','enabled'].includes(key(value))?true:
  ['inactivo','inactiva','inactive','disable','disabled','desactivado','desactivada','deshabilitado','deshabilitada',
    'paused','pausado','pausada','en pausa','deleted','eliminado','eliminada','frozen',
    'finalizado','finalizada','completed','ended','no publicado','no publicada','not published'].includes(key(value))?false:null;
export function parseTikTokReport(grid,input){
  const metadata=reportMetadata(input);
  if(!Array.isArray(grid)||grid.length>REPORT_LIMIT+60)throw invalid(`Máximo ${REPORT_LIMIT} filas de detalle.`);
  const [idKey,nameKey]=metadata.level==='ads'?['adId','adName']:metadata.level==='adgroups'?['adgroupId','adgroupName']:['campaignId','campaignName'];
  const find=(headers,k)=>headers.findIndex(h=>aliases[k].some(alias=>key(h)===key(alias)));
  const headerRow=grid.findIndex((r,i)=>i<30&&Array.isArray(r)&&find(r,idKey)>=0&&find(r,'spend')>=0);
  if(headerRow<0)throw invalid('No se encontraron las columnas ID y Gasto del nivel seleccionado. Exporta «Datos», no una plantilla para crear anuncios.');
  const headers=grid[headerRow],indexes=Object.fromEntries(Object.keys(aliases).map(k=>[k,find(headers,k)]));
  for(const k of [idKey,'spend'])if(headers.filter(h=>aliases[k].some(alias=>key(h)===key(alias))).length!==1)throw invalid('Hay columnas ID o Gasto duplicadas. Exporta un solo nivel sin desgloses.');
  const rows=[];let discardedTotals=0;const seen=new Set();
  for(let i=headerRow+1;i<grid.length;i++){
    const cells=grid[i];if(!Array.isArray(cells)||cells.every(empty))continue;
    const get=k=>indexes[k]<0?null:cells[indexes[k]];
    const label=String(get(nameKey)??cells[0]??'').trim();
    if(empty(get(idKey))&&/^(total(?:es)?(?:\b|:)|resumen(?:\b|:))/i.test(label)){discardedTotals++;continue;}
    const prefix=`Fila ${i+1}`;const id=stringId(get(idKey),prefix);
    if(seen.has(id))throw invalid(`${prefix}: ID ${id} repetido. Exporta el total del período sin desglose diario, ubicación o edad; no se suman filas que podrían duplicar gastos.`);
    seen.add(id);
    if(!empty(get('currency'))&&String(get('currency')).trim()!==metadata.currency)throw invalid(`${prefix}: la moneda del archivo no coincide con la seleccionada.`);
    const metrics=Object.fromEntries(['spend','impressions','reach','clicks','conversions'].map(k=>[k,reportNumber(get(k),metadata.numberFormat,`${prefix} · ${k}`)]));
    if(metrics.spend==null)throw invalid(`${prefix}: falta el gasto. No se convierte en cero.`);
    rows.push({id,name:label||id,campaignId:optionalId(get('campaignId'),prefix),campaignName:empty(get('campaignName'))?null:String(get('campaignName')),
      adgroupId:optionalId(get('adgroupId'),prefix),adgroupName:empty(get('adgroupName'))?null:String(get('adgroupName')),
      status:empty(get('status'))?null:String(get('status')),delivery:empty(get('delivery'))?null:String(get('delivery')),
      active:activity(get('status')),videoUrl:reportVideoUrl(get('videoUrl')),metrics});
  }
  if(!rows.length||rows.length>REPORT_LIMIT)throw invalid(`El reporte debe contener entre 1 y ${REPORT_LIMIT} registros.`);
  return {...metadata,rows,discardedTotals};
}
export function validateTikTokReport(input){
  const metadata=reportMetadata(input);
  if(!Array.isArray(input.rows)||!input.rows.length||input.rows.length>REPORT_LIMIT)throw invalid(`El reporte debe contener entre 1 y ${REPORT_LIMIT} registros.`);
  const seen=new Set();
  const text=(v,max=300)=>{if(v==null)return null;if(typeof v!=='string'||v.length>max)throw invalid('El reporte contiene un texto demasiado largo.');return v.trim()||null;};
  const rows=input.rows.map(row=>{
    const id=stringId(row.id,'ID');if(seen.has(id))throw invalid('El reporte contiene identificadores repetidos.');seen.add(id);
    const metrics=Object.fromEntries(['spend','impressions','reach','clicks','conversions'].map(k=>{
      const v=row.metrics?.[k];if(v==null&&k!=='spend')return[k,null];
      if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>1e12)throw invalid(`Métrica ${k} inválida.`);return[k,v];
    }));
    const status=text(row.status,160);
    return {id,name:text(row.name)||id,campaignId:optionalId(row.campaignId,'Campaña'),campaignName:text(row.campaignName),
      adgroupId:optionalId(row.adgroupId,'Grupo'),adgroupName:text(row.adgroupName),status,delivery:text(row.delivery,160),
      active:activity(status),videoUrl:reportVideoUrl(row.videoUrl),metrics};
  });
  const filename=text(input.filename,240)||'Reporte de TikTok';
  return {...metadata,rows,filename};
}
export function reportMetrics(rows){
  const sum=k=>rows.length&&rows.every(r=>r.metrics[k]!=null)?rows.reduce((s,r)=>s+r.metrics[k],0):null;
  return {spend:sum('spend'),impressions:sum('impressions'),clicks:sum('clicks'),conversions:sum('conversions')};
}
export function reportPerformance(metrics={}){
  const ratio=(a,b,multiplier=1)=>typeof a==='number'&&Number.isFinite(a)&&a>=0
    &&typeof b==='number'&&Number.isFinite(b)&&b>0?a/b*multiplier:null;
  return {ctr:ratio(metrics.clicks,metrics.impressions,100),cpc:ratio(metrics.spend,metrics.clicks),
    cpm:ratio(metrics.spend,metrics.impressions,1000),frequency:ratio(metrics.impressions,metrics.reach),
    cpa:ratio(metrics.spend,metrics.conversions)};
}
