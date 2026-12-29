import test from 'node:test';
import assert from 'node:assert/strict';
import {parseReportCsv,parseTikTokReport,validateTikTokReport,reportMetrics,reportVideoUrl} from '../shared/tiktok-ads-report.js';
import {tikTokReportId,saveTikTokReport,getTikTokReport,listTikTokReports,tikTokReportVideoLinks,saveTikTokReportVideo} from '../netlify/lib/tiktok-ads-reports.js';
import {allowsSectionRequest} from '../shared/section-api-access.js';
const metadata={accountId:'7291730350584135681',accountName:'Cuenta de prueba',since:'2026-12-01',until:'2026-12-28',level:'ads',currency:'PEN',numberFormat:'en'};
const header=['Nombre del anuncio','Estado primario','Identificación del anuncio','Gasto','Impresiones','Clics (destino)','Conversiones','Moneda','Alcance','URL del video'];
const grid=[header,['Video 1','Activo','1885857557705810','12.35',1000,10,0,'PEN',800,'https://www.tiktok.com/@prueba/video/7123456789012345678'],
  ['Video 2','Desactivado','1885857557705811','7.65',500,5,0,'PEN',400,null],
  ['Total: 2 resultados','-','-','20.00',1500,15,0,'PEN',1100,null]];
const report=()=>({...parseTikTokReport(grid,metadata),filename:'TikTok reporte.xlsx'});
test('exportación oficial española con números ingleses: conserva IDs, excluye total y no suma alcance',()=>{
  const r=report();assert.equal(r.rows.length,2);assert.equal(r.discardedTotals,1);
  assert.equal(r.rows[0].id,'1885857557705810');assert.equal(r.rows[0].active,true);
  assert.equal(r.rows[1].active,false);
  assert.equal(reportMetrics(r.rows).spend,20);assert.equal(reportMetrics(r.rows).impressions,1500);
  assert.equal('reach' in reportMetrics(r.rows),false);assert.equal(r.rows[0].metrics.reach,800);
  assert.equal(reportMetrics(r.rows.filter(row=>row.active)).spend,12.35);
});
test('los estados reales del archivo distinguen activos, pausados, finalizados y no publicados',()=>{
  for(const status of ['Finalizado','En pausa','No publicado']){
    const row=[...grid[1]];row[1]=status;
    assert.equal(parseTikTokReport([header,row],metadata).rows[0].active,false);
  }
  const unknown=[...grid[1]];unknown[1]='Revisión pendiente';
  assert.equal(parseTikTokReport([header,unknown],metadata).rows[0].active,null);
});
test('CSV con BOM, comillas, saltos de línea y separador punto y coma se interpreta sin corromper importes',()=>{
  const csv='\ufeffNombre del anuncio;Identificación del anuncio;Gasto;Moneda\r\n"Video; con ""oferta""\ny detalle";1885857557705810;1.234,56;PEN\r\n';
  const r=parseTikTokReport(parseReportCsv(csv),{...metadata,numberFormat:'es'});
  assert.equal(r.rows[0].metrics.spend,1234.56);assert.equal(r.rows[0].name,'Video; con "oferta"\ny detalle');
  assert.throws(()=>parseReportCsv('a,b\n"sin cierre'),/cerrar/);
});
test('rechaza duplicados diarios, monedas mezcladas, IDs redondeados y gasto ausente, sin convertirlos en cero',()=>{
  assert.throws(()=>parseTikTokReport([header,grid[1],grid[1]],metadata),/repetido/);
  assert.throws(()=>parseTikTokReport([header,[...grid[1].slice(0,7),'USD']],metadata),/moneda/);
  const unsafe=[...grid[1]];unsafe[2]=188585755770581000;
  assert.throws(()=>parseTikTokReport([header,unsafe],metadata),/ID largo/);
  const missing=[...grid[1]];missing[3]='-';
  assert.throws(()=>parseTikTokReport([header,missing],metadata),/falta el gasto/);
  const absent=report();absent.rows[0].metrics.reach=null;assert.equal(absent.rows[0].metrics.reach,null);
});
test('período, nivel y enlaces de videos se validan; anuncio ID no se convierte en video',()=>{
  assert.throws(()=>parseTikTokReport(grid,{...metadata,since:'2026-02-30'}),/período/);
  assert.throws(()=>parseTikTokReport(grid,{...metadata,level:'campaigns'}),/columnas ID/);
  for(const url of ['javascript:alert(1)','https://evil.example/video/7123456789012345678','https://www.tiktok.com@evil.example/@prueba/video/7123456789012345678','https://www.tiktok.com/@prueba/photo/7123456789012345678'])assert.throws(()=>reportVideoUrl(url));
  assert.equal(reportVideoUrl('https://www.tiktok.com/@prueba/video/7123456789012345678?tracking=1'),'https://www.tiktok.com/@prueba/video/7123456789012345678');
  assert.equal(report().rows[1].videoUrl,null);
});
test('servidor revalida filas y recalcula estado, ignorando métricas o actividad inventadas por cliente',()=>{
  const r=report();r.rows[0].active=false;r.rows[0].metrics.cpc=999;
  const v=validateTikTokReport(r);assert.equal(v.rows[0].active,true);assert.equal(v.rows[0].metrics.cpc,undefined);
  r.rows[0].metrics.spend='12.35';assert.throws(()=>validateTikTokReport(r),/Métrica spend/);
});
function storageMock(){
  const objects=new Map();let exists=false;let publicBucket=false;
  const bucket={upload:async(path,body)=>{objects.set(path,body.toString());return {error:null};},
    download:async path=>objects.has(path)?{data:new Blob([objects.get(path)]),error:null}:{error:{status:404}},
    list:async prefix=>({data:[...objects.keys()].filter(p=>p.startsWith(prefix+'/')).map(p=>({name:p.slice(prefix.length+1)})),error:null})};
  return {objects,setPublic:()=>{publicBucket=true;exists=true;},db:{storage:{getBucket:async()=>exists?{data:{public:publicBucket}}:{error:{statusCode:404,message:'Bucket not found'}},
    createBucket:async(_name,options)=>{assert.equal(options.public,false);exists=true;return {error:null};},from:()=>bucket}}};
}
test('reimportar cuenta, nivel y período reemplaza la copia privada; no duplica gasto ni archivos',async()=>{
  const mock=storageMock();assert.deepEqual(await listTikTokReports(mock.db),{reports:[]});
  const first=await saveTikTokReport(mock.db,report(),'usuario');assert.equal(mock.objects.size,3);
  const changed=report();changed.rows[0].metrics.spend=22.35;
  const second=await saveTikTokReport(mock.db,changed,'usuario');assert.equal(first.id,second.id);assert.equal(mock.objects.size,3);
  const saved=await getTikTokReport(mock.db,first.id);assert.equal(saved.summary.spend,30);assert.equal(saved.importedBy,undefined);
  assert.equal((await listTikTokReports(mock.db)).reports.length,1);
  assert.notEqual(tikTokReportId({...changed,accountId:'7678360576388661264'}),first.id);
  assert.notEqual(tikTokReportId({...changed,until:'2026-12-27'}),first.id);
});
test('rechaza almacenamiento público y lecturas inconsistentes en vez de publicar cifras parciales',async()=>{
  const publicStore=storageMock();publicStore.setPublic();await assert.rejects(()=>saveTikTokReport(publicStore.db,report(),'user'),/privado/);
  const mock=storageMock(),saved=await saveTikTokReport(mock.db,report(),'user');
  mock.objects.set(`reports/${saved.id}.json`,'{}');await assert.rejects(()=>getTikTokReport(mock.db,saved.id),/actualizando/);
  await assert.rejects(()=>getTikTokReport(mock.db,'../../otra-carpeta'),/inválido/);
});
test('solo sección Seguidores permite carga y lectura, sin abrir borrado ni permisos de configuración',()=>{
  const user={rol:'marketing',secciones_permitidas:['marketing-seguidores']};
  assert.equal(allowsSectionRequest(user,'POST','/marketing/tiktok-ads-reports'),true);
  assert.equal(allowsSectionRequest(user,'GET','/marketing/tiktok-ads-reports/'+'a'.repeat(64)),true);
  assert.equal(allowsSectionRequest(user,'DELETE','/marketing/tiktok-ads-reports'),false);
  assert.equal(allowsSectionRequest({...user,secciones_permitidas:['marketing-inicio']},'POST','/marketing/tiktok-ads-reports'),false);
});
test('vincular video no modifica gastos y conserva asociación entre períodos y recargas',async()=>{
  const mock=storageMock(),r=report(),saved=await saveTikTokReport(mock.db,r,'user');
  const url='https://www.tiktok.com/@prueba/video/7123456789012345678';
  const link=await saveTikTokReportVideo(mock.db,saved.id,{adId:r.rows[0].id,url,confirmed:true},'user');
  assert.equal(link.videoId,'7123456789012345678');assert.notEqual(link.videoId,link.adId);
  assert.equal((await getTikTokReport(mock.db,saved.id)).summary.spend,20);
  await saveTikTokReport(mock.db,r,'user');
  const next=await saveTikTokReport(mock.db,{...r,until:'2026-12-29'},'user');
  assert.equal((await tikTokReportVideoLinks(mock.db,next.id,r.rows[0].id)).links[0].url,url);
  assert.deepEqual((await tikTokReportVideoLinks(mock.db,next.id,r.rows[1].id)).links,[]);
});
test('videos se aíslan por cuenta y anuncio; exige confirmación y URLs públicas válidas',async()=>{
  const mock=storageMock(),r=report(),saved=await saveTikTokReport(mock.db,r,'user');
  const input={adId:r.rows[0].id,url:'https://www.tiktok.com/@prueba/video/7123456789012345678',confirmed:true};
  await assert.rejects(()=>saveTikTokReportVideo(mock.db,saved.id,{...input,confirmed:false},'user'),/Confirma/);
  await assert.rejects(()=>saveTikTokReportVideo(mock.db,saved.id,{...input,adId:'9999'},'user'),/anuncio/);
  await assert.rejects(()=>saveTikTokReportVideo(mock.db,saved.id,{...input,url:'https://evil.example/'},'user'));
  await saveTikTokReportVideo(mock.db,saved.id,input,'user');
  const other=await saveTikTokReport(mock.db,{...r,accountId:'7678360576388661264',rows:r.rows.map(row=>({...row,videoUrl:null}))},'user');
  assert.deepEqual((await tikTokReportVideoLinks(mock.db,other.id,input.adId)).links,[]);
  await assert.rejects(()=>tikTokReportVideoLinks(mock.db,other.id,'9999'),/pertenece/);
  assert.equal(allowsSectionRequest({rol:'marketing',secciones_permitidas:['marketing-seguidores']},'POST',`/marketing/tiktok-ads-reports/${saved.id}/videos`),true);
  assert.equal(allowsSectionRequest({rol:'marketing',secciones_permitidas:['marketing-inicio']},'POST',`/marketing/tiktok-ads-reports/${saved.id}/videos`),false);
});

test('la carga anida los videos por cuenta y anuncio y los reutiliza sin enlaces en el siguiente mes',async()=>{
 const mock=storageMock(),r=report();const saved=await saveTikTokReport(mock.db,r,'user');
 assert.equal(saved.videoCount,1);
 const next=await saveTikTokReport(mock.db,{...r,since:'2027-01-01',until:'2027-01-28',rows:r.rows.map(row=>({...row,videoUrl:null}))},'user');
 const links=await tikTokReportVideoLinks(mock.db,next.id,r.rows.map(row=>row.id).join(','));
 assert.equal(links.links.length,1);assert.equal(links.links[0].adId,r.rows[0].id);assert.equal(links.links[0].url,r.rows[0].videoUrl);
 assert.equal((await getTikTokReport(mock.db,next.id)).summary.spend,20);
});

test('conserva todos los videos del anuncio sin duplicar gasto al reimportar',async()=>{
 const mock=storageMock(),r=report(),saved=await saveTikTokReport(mock.db,r,'user');
 const urls=[r.rows[0].videoUrl,'https://www.tiktok.com/@prueba/video/7123456789012345679'];
 await saveTikTokReportVideo(mock.db,saved.id,{adId:r.rows[0].id,urls,confirmed:true},'user');
 await saveTikTokReport(mock.db,r,'user');
 const links=(await tikTokReportVideoLinks(mock.db,saved.id,r.rows[0].id)).links;
 assert.deepEqual(links[0].urls,urls);assert.equal((await getTikTokReport(mock.db,saved.id)).summary.spend,20);
 await assert.rejects(()=>saveTikTokReportVideo(mock.db,saved.id,{adId:r.rows[0].id,urls:[],confirmed:true},'user'),/20 videos/);
});
