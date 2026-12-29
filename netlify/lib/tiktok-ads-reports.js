import {createHash} from 'node:crypto';
import {validateTikTokReport,reportMetrics,reportVideoUrl} from '../../shared/tiktok-ads-report.js';
import {applyTikTokHierarchy} from '../../shared/tiktok-report-hierarchy.js';
const BUCKET='marketing-tiktok-ads-reports';
const failure=message=>Object.assign(new Error(message),{status:503});
const hash=value=>createHash('sha256').update(value).digest('hex');
const missing=error=>String(error?.statusCode||error?.status)==='404'||/bucket.*not found/i.test(error?.message||'');
export function tikTokReportId(report){return hash([report.accountId,report.level,report.since,report.until].join('|'));}
async function privateBucket(db,create=false){
  let result=await db.storage.getBucket(BUCKET);
  if(result.error&&missing(result.error)){
    if(!create)return null;
    const created=await db.storage.createBucket(BUCKET,{public:false,fileSizeLimit:5*1024*1024,allowedMimeTypes:['application/json']});
    if(created.error&&!/already exists|duplicate/i.test(created.error.message||''))throw failure('No se pudo preparar el almacenamiento privado de reportes.');
    result=await db.storage.getBucket(BUCKET);
  }
  if(result.error||!result.data||result.data.public!==false)throw failure('El almacenamiento de reportes no está disponible o no es privado.');
  return db.storage.from(BUCKET);
}
async function jsonObject(bucket,path){
  const {data,error}=await bucket.download(path);
  if(error||!data)throw failure('No se pudo leer el reporte guardado. Intenta nuevamente.');
  try{return JSON.parse(await data.text());}catch{throw failure('El reporte guardado no tiene un formato válido.');}
}
export async function listTikTokReports(db){
  const bucket=await privateBucket(db);if(!bucket)return {reports:[]};
  const {data,error}=await bucket.list('index',{limit:30,sortBy:{column:'updated_at',order:'desc'}});
  if(error)throw failure('No se pudo consultar la lista de reportes.');
  const files=(data||[]).filter(f=>/^[a-f0-9]{64}\.json$/.test(f.name));
  const reports=[];
  for(let i=0;i<files.length;i+=5){
    const batch=await Promise.all(files.slice(i,i+5).map(file=>jsonObject(bucket,`index/${file.name}`)));
    reports.push(...batch.map(({id,accountId,accountName,since,until,level,currency,filename,importedAt,rowCount})=>
      ({id,accountId,accountName,since,until,level,currency,filename,importedAt,rowCount})));
  }
  return {reports:reports.sort((a,b)=>b.importedAt.localeCompare(a.importedAt))};
}
export async function saveTikTokReport(db,input,userId){
  if(JSON.stringify(input).length>5*1024*1024)throw Object.assign(new Error('El reporte supera el límite de 5 MB de datos.'),{status:400});
  let report=validateTikTokReport(input);const id=tikTokReportId(report);
  const bucket=await privateBucket(db,true),importedAt=new Date().toISOString();
  if(report.level==='ads'){
    const catalog=await bucket.download(`hierarchy/${report.accountId}.json`);
    if(catalog.error&&!missing(catalog.error)&&!/not found|does not exist/i.test(catalog.error.message||''))throw failure('No se pudo comprobar la relación de campañas y grupos.');
    if(catalog.data)report=validateTikTokReport(applyTikTokHierarchy(report,JSON.parse(await catalog.data.text())));
  }
  const saved={...report,id,importedAt,importedBy:userId,source:'Reporte exportado de TikTok Ads Manager'};
  const body=JSON.stringify(saved),checksum=hash(body);
  const metadata={id,accountId:report.accountId,accountName:report.accountName,since:report.since,until:report.until,
    level:report.level,currency:report.currency,filename:report.filename,importedAt,rowCount:report.rows.length,checksum};
  const uploaded=await bucket.upload(`reports/${id}.json`,Buffer.from(body),{contentType:'application/json',upsert:true,cacheControl:'0'});
  if(uploaded.error)throw failure('No se pudo guardar el reporte. La carga no se ha confirmado.');
  const indexed=await bucket.upload(`index/${id}.json`,Buffer.from(JSON.stringify(metadata)),{contentType:'application/json',upsert:true,cacheControl:'0'});
  if(indexed.error)throw failure('El archivo se guardó, pero no pudo confirmarse su índice. Vuelve a cargar el mismo período para completarlo.');
  // Los enlaces incluidos en la carga pertenecen al ID exacto de su fila.
  // Se conservan también fuera del período para próximas exportaciones RMS.
  const videos=report.level==='ads'?report.rows.filter(row=>row.videoUrl):[];
  for(let start=0;start<videos.length;start+=5){
    const results=await Promise.all(videos.slice(start,start+5).map(async row=>{
      const existing=await bucket.download(`video-links/${report.accountId}/${row.id}.json`);
      let previous=[];
      if(existing.error&&!missing(existing.error)&&!/not found|does not exist/i.test(existing.error.message||''))throw failure('No se pudieron comprobar los videos ya vinculados.');
      if(existing.data){
        const link=JSON.parse(await existing.data.text());
        if(link.accountId!==report.accountId||link.adId!==row.id)throw failure('La asociación del video no coincide con el anuncio.');
        previous=(Array.isArray(link.urls)?link.urls:[link.url]).map(reportVideoUrl).filter(Boolean);
      }
      const urls=[...new Set([row.videoUrl,...previous])];
      if(urls.length>20)throw failure('El anuncio supera el máximo de 20 videos vinculados.');
      return bucket.upload(
      `video-links/${report.accountId}/${row.id}.json`,
      Buffer.from(JSON.stringify({accountId:report.accountId,adId:row.id,url:row.videoUrl,urls,
        updatedAt:importedAt,updatedBy:userId,sourceReportId:id})),
      {contentType:'application/json',upsert:true,cacheControl:'0'},
    );}));
    if(results.some(result=>result.error))throw failure('El reporte se guardó, pero faltó conservar alguna asociación de video para futuras cargas. Reimporta el mismo archivo para completar; no se duplicarán gastos.');
  }
  return {id,importedAt,rowCount:report.rows.length,videoCount:videos.length,summary:reportMetrics(report.rows)};
}
export async function getTikTokReport(db,id){
  if(!/^[a-f0-9]{64}$/.test(id||''))throw Object.assign(new Error('Reporte inválido.'),{status:400});
  const bucket=await privateBucket(db);if(!bucket)throw failure('Todavía no hay reportes importados.');
  const metadata=await jsonObject(bucket,`index/${id}.json`);
  const {data,error}=await bucket.download(`reports/${id}.json`);
  if(error||!data)throw failure('No se pudo cargar el reporte.');
  const body=await data.text();
  if(hash(body)!==metadata.checksum)throw failure('El reporte se está actualizando. Vuelve a consultarlo antes de mostrar cifras.');
  let report;try{report=JSON.parse(body);}catch{throw failure('No se pudo interpretar el reporte.');}
  const validated=validateTikTokReport(report);
  if(tikTokReportId(validated)!==id||report.id!==id)throw failure('La identidad del reporte no coincide.');
  return {...validated,id,importedAt:report.importedAt,source:'Reporte exportado de TikTok Ads Manager',summary:reportMetrics(validated.rows)};
}
export async function tikTokReportVideoLinks(db,reportId,ids){
  const selected=typeof ids==='string'?ids.split(','):[];
  if(!selected.length||selected.length>20||selected.some(id=>!/^\d{1,30}$/.test(id)))throw Object.assign(new Error('Selecciona hasta 20 anuncios válidos.'),{status:400});
  const report=await getTikTokReport(db,reportId);
  if(report.level!=='ads'||selected.some(id=>!report.rows.some(r=>r.id===id)))throw Object.assign(new Error('El anuncio no pertenece al reporte seleccionado.'),{status:400});
  const bucket=await privateBucket(db);
  const links=await Promise.all([...new Set(selected)].map(async adId=>{
    const {data,error}=await bucket.download(`video-links/${report.accountId}/${adId}.json`);
    if(error){if(missing(error)||/not found|does not exist/i.test(error.message||''))return null;throw failure('No se pudieron consultar los videos vinculados.');}
    let link;try{link=JSON.parse(await data.text());}catch{throw failure('El enlace guardado no es válido.');}
    if(link.accountId!==report.accountId||link.adId!==adId)throw failure('La asociación del video no coincide con el anuncio.');
    const urls=[...new Set((Array.isArray(link.urls)?link.urls:[link.url]).map(reportVideoUrl))];
    if(!urls.length||urls.some(url=>!url)||urls.length>20)throw failure('El enlace guardado está incompleto.');
    const url=urls[0];
    return {adId,url,urls,videoId:url.match(/\/video\/(\d+)/)[1],updatedAt:link.updatedAt};
  }));
  return {links:links.filter(Boolean)};
}
export async function saveTikTokReportVideo(db,reportId,input,userId){
  const report=await getTikTokReport(db,reportId);
  if(report.level!=='ads'||typeof input?.adId!=='string'||!report.rows.some(r=>r.id===input.adId))throw Object.assign(new Error('Selecciona un anuncio de este reporte.'),{status:400});
  if(input.confirmed!==true)throw Object.assign(new Error('Confirma que el video corresponde exactamente a este anuncio.'),{status:400});
  const raw=Array.isArray(input.urls)?input.urls:[input.url];
  if(!raw.length||raw.length>20)throw Object.assign(new Error('Incluye entre 1 y 20 videos del anuncio.'),{status:400});
  const urls=[...new Set(raw.map(reportVideoUrl))],url=urls[0];
  if(urls.some(url=>!url))throw Object.assign(new Error('Introduce el enlace público del video.'),{status:400});
  const updatedAt=new Date().toISOString(),link={accountId:report.accountId,adId:input.adId,url,urls,updatedAt,updatedBy:userId};
  const bucket=await privateBucket(db);
  const result=await bucket.upload(`video-links/${report.accountId}/${input.adId}.json`,Buffer.from(JSON.stringify(link)),{contentType:'application/json',upsert:true,cacheControl:'0'});
  if(result.error)throw failure('No se pudo guardar el enlace del video.');
  return {adId:input.adId,url,urls,videoId:url.match(/\/video\/(\d+)/)[1],updatedAt};
}
