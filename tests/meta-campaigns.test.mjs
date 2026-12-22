import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchMetaCampaigns,fetchMetaAdPreview} from '../netlify/lib/meta-campaigns.js';
const config={token:'secret-test',accountId:'act_123'};
test('vista previa solicita 1080px y verifica propiedad antes de consultar el creativo',async()=>{
 let calls=0;
 const images=await fetchMetaAdPreview(config,'456',async(url)=>{calls++;if(calls===1)return Response.json({account_id:'123',creative:{id:'789'}});assert.equal(url.searchParams.get('thumbnail_width'),'1080');assert.equal(url.searchParams.get('thumbnail_height'),'1080');return Response.json({thumbnail_url:'https://scontent.xx.fbcdn.net/large.jpg'});});
 assert.equal(images.images.length,1);calls=0;
 await assert.rejects(fetchMetaAdPreview(config,'456',async()=>{calls++;return Response.json({account_id:'999',creative:{id:'789'}});}),/no pertenece/);assert.equal(calls,1);
});
test('consulta solo la cuenta configurada y preserva totales únicos y moneda',async()=>{
 const calls=[];
 const result=await fetchMetaCampaigns(config,{period:'last_month'},async(url,options)=>{
  const u=new URL(url);calls.push(u);assert.equal(options.headers.Authorization,'Bearer secret-test');assert.ok(u.pathname.startsWith('/v26.0/act_123'));
  return Response.json(u.pathname.endsWith('/campaigns')?{data:[{id:'c1',name:'Campaña',effective_status:'ACTIVE',insights:{data:[{spend:'12.50',reach:'50'}]}},{id:'c2',name:'Sin datos'}],paging:{next:'https://example.invalid/?access_token=secret-test',cursors:{after:'abc'}}}:u.pathname.endsWith('/insights')?{data:[{spend:'12.50',reach:'40',date_start:'2026-11-01',date_stop:'2026-11-30'}]}:{id:'act_123',currency:'USD',name:'Cuenta',timezone_name:'America/Lima'});
 });
 assert.equal(calls.length,3);assert.equal(result.summary.reach,40);assert.equal(result.account.currency,'USD');assert.equal(result.campaigns[1].metrics,null);assert.equal(result.nextCursor,'abc');assert.ok(!JSON.stringify(result).includes('secret-test'));assert.equal(result.range.until,'2026-11-30');
});
test('rechaza períodos inválidos antes de consultar y oculta errores de Meta',async()=>{
 let called=false;await assert.rejects(fetchMetaCampaigns(config,{period:'bad'},async()=>{called=true;}),/no válido/);assert.equal(called,false);
 await assert.rejects(fetchMetaCampaigns(config,{},async()=>Response.json({error:{code:190,message:'secret-test'}},{status:400})),/venció/);
});

test('conjuntos y anuncios se consultan dentro de la cuenta y con sus padres y cursor',async()=>{
 for(const level of ['adsets','ads']){
 const result=await fetchMetaCampaigns(config,{level,campaignId:'1234',...(level==='ads'?{adsetId:'5678'}:{}),after:'next_1'},async(url)=>{
 const u=new URL(url);assert.ok(u.pathname.startsWith('/v26.0/act_123'));
 if(u.pathname.endsWith('/'+level)){
 assert.equal(u.searchParams.get('after'),'next_1');const filters=JSON.parse(u.searchParams.get('filtering'));assert.deepEqual(filters[0],{field:'campaign.id',operator:'EQUAL',value:'1234'});
 if(level==='ads')assert.equal(filters[1].value,'5678');
 return Response.json({data:[{id:'789',name:'Prueba',daily_budget:'1500',campaign:{id:'1234',name:'Padre'},adset:{id:'5678',name:'Conjunto'},creative:{id:'4',body:'Texto',image_url:'https://scontent.xx.fbcdn.net/image.jpg',thumbnail_url:'https://example.invalid/image.jpg'},insights:{data:[{spend:'0',cpm:'1.5'}]}}]});
 }
 return Response.json(u.pathname.endsWith('/insights')?{data:[]}:{id:'act_123',currency:'USD'});
 });
 assert.equal(result.level,level);assert.equal(result.campaigns[0].dailyBudgetMinor,1500);assert.equal(result.campaigns[0].metrics.spend,0);assert.equal(result.campaigns[0].campaign.id,'1234');assert.equal(result.campaigns[0].creative.body,'Texto');assert.deepEqual(result.campaigns[0].creative.images,['https://scontent.xx.fbcdn.net/image.jpg']);
 }
});

test('rechaza niveles e identificadores ajenos antes de hacer solicitudes',async()=>{
 for(const query of [{level:'unknown'},{level:'ads',campaignId:'../me'},{level:'ads',adsetId:'123'},{level:'adsets',campaignId:'1',adsetId:'2'}])await assert.rejects(fetchMetaCampaigns(config,query,()=>{throw Error('no debe consultar');}),/no válido|no válida|Selecciona/);
});

test('estado y fechas se filtran en Meta antes de paginar, con el mismo rango en las métricas',async()=>{
 for(const status of ['active','inactive']){
 const result=await fetchMetaCampaigns(config,{period:'custom',since:'2026-12-01',until:'2026-12-10',status,after:'page2'},async url=>{
 const u=new URL(url);
 if(u.pathname.endsWith('/campaigns')){assert.deepEqual(JSON.parse(u.searchParams.get('filtering')),[{field:'effective_status',operator:status==='active'?'IN':'NOT_IN',value:['ACTIVE']}]);assert.equal(u.searchParams.get('after'),'page2');assert.ok(u.searchParams.get('fields').includes('insights.time_range({"since":"2026-12-01","until":"2026-12-10"})'));return Response.json({data:[]});}
 if(u.pathname.endsWith('/insights')){assert.deepEqual(JSON.parse(u.searchParams.get('time_range')),{since:'2026-12-01',until:'2026-12-10'});assert.equal(u.searchParams.has('date_preset'),false);return Response.json({data:[]});}
 return Response.json({id:'act_123'});
 });assert.deepEqual(result.range,{since:'2026-12-01',until:'2026-12-10'});
 }
});
test('rechaza fechas imposibles, incompletas, invertidas y estados desconocidos antes de consultar',async()=>{
 for(const query of [{period:'custom',since:'2026-02-30',until:'2026-03-01'},{period:'custom',since:'2026-12-10',until:'2026-12-01'},{period:'custom'},{status:'unknown'}])await assert.rejects(fetchMetaCampaigns(config,query,()=>{throw Error('no debe consultar');}),/válido/);
});
