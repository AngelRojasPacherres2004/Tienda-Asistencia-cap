import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchTikTokAds,tikTokAdsQuery,tikTokAdActivity} from '../netlify/lib/tiktok-ads.js';
import {allowsSectionRequest} from '../shared/section-api-access.js';
const env={TIKTOK_ADS_ACCESS_TOKEN:'private-ads-token',TIKTOK_ADS_ADVERTISER_ID:'123'};
const period={since:'2026-12-01',until:'2026-12-21'};
const wrap=data=>Response.json({code:0,data});
function fixture(rows,reportRows,inspect=()=>{}){return async (url,options)=>{
  const u=new URL(url);assert.equal(u.origin,'https://business-api.tiktok.com');assert.equal(options.headers['Access-Token'],env.TIKTOK_ADS_ACCESS_TOKEN);
  assert.equal(options.method,undefined);assert.ok(!url.includes(env.TIKTOK_ADS_ACCESS_TOKEN));inspect(u);
  if(u.pathname.includes('/advertiser/info/'))return wrap({list:[{advertiser_id:'123',name:'Cuenta',currency:'PEN',timezone:'America/Lima'}]});
  if(u.pathname.includes('/report/'))return wrap({list:reportRows,page_info:{total_page:1}});
  return wrap({list:rows,page_info:{total_page:1,total_number:rows.length}});
};}
const campaign=(key,status='ENABLE')=>({campaign_id:String(key),campaign_name:`Campaña ${key}`,operation_status:status,budget:'100',budget_mode:'BUDGET_MODE_DAY'});

test('sin autorización Ads informa conexión pendiente sin gastos ficticios',async()=>{
  const r=await fetchTikTokAds({},period,()=>assert.fail('No debe llamar sin credenciales publicitarias'));
  assert.equal(r.configured,false);assert.equal(r.summary,undefined);
});
test('valida fechas, nivel, estado e IDs antes de llamar a TikTok',async()=>{
  for(const query of [{until:'bad'},{since:'2026-02-30',until:'2026-03-01'},{since:'2026-12-22',until:'2026-12-01'},
    {since:'2025-01-01',until:'2026-12-01'},{level:'../../ad/create'},{status:'anything'},{page:'1.5'},{campaignId:'https://evil.example'}])
    await assert.rejects(fetchTikTokAds(env,query,()=>assert.fail('No debe llamar con filtros inválidos')),e=>e.status===400);
  assert.equal(tikTokAdsQuery(period).level,'campaigns');
});
test('filtra habilitadas e inactivas antes de paginar y conserva desconocidas sin inventar estado',async()=>{
  const rows=Array.from({length:42},(_,i)=>campaign(i+1,i%2?'DISABLE':'ENABLE'));rows.push(campaign('100','UNRECOGNIZED'));
  const result=await fetchTikTokAds(env,{...period,status:'active',page:'2'},fixture(rows,[],u=>{
    if(u.pathname.includes('/report/'))assert.deepEqual(JSON.parse(u.searchParams.get('filtering'))[0].filter_values,['41']);
  }));
  assert.equal(result.total,21);assert.equal(result.rows.length,1);assert.equal(result.rows[0].id,'41');assert.equal(result.rows[0].metrics.spend,null);
  const inactive=await fetchTikTokAds(env,{...period,status:'inactive'},fixture(rows,[]));assert.equal(inactive.total,21);
  assert.equal(tikTokAdActivity('UNRECOGNIZED'),null);assert.equal(tikTokAdActivity('FROZEN'),false);
});
test('gasto no es presupuesto; calcula tasas por denominador correcto y no suma alcance',async()=>{
  const r=await fetchTikTokAds(env,period,fixture([campaign('1'),campaign('2','DISABLE')],[
    {dimensions:{campaign_id:'1'},metrics:{spend:'25',impressions:'1000',clicks:'50',conversion:'5',reach:'900'}},
    {dimensions:{campaign_id:'2'},metrics:{spend:'0',impressions:'0',clicks:'0',conversion:'0',reach:'0'}},
  ]));
  assert.equal(r.rows[0].budget,100);assert.equal(r.rows[0].metrics.spend,25);assert.equal(r.rows[0].metrics.ctr,5);
  assert.equal(r.rows[0].metrics.cpc,.5);assert.equal(r.rows[0].metrics.cpm,25);assert.equal(r.rows[0].metrics.cpa,5);
  assert.equal(r.rows[1].metrics.cpc,null);assert.equal(r.summary.spend,25);assert.equal(r.summary.reach,undefined);
  assert.ok(!JSON.stringify(r).includes(env.TIKTOK_ADS_ACCESS_TOKEN));
});
test('no convierte métricas ausentes o guiones a cero; total incompleto queda sin cifra',async()=>{
  const r=await fetchTikTokAds(env,period,fixture([campaign('1'),campaign('2')],[{dimensions:{campaign_id:'1'},metrics:{spend:'-',clicks:'',impressions:'100'}}]));
  assert.equal(r.rows[0].metrics.spend,null);assert.equal(r.rows[0].metrics.clicks,null);assert.equal(r.rows[1].metrics.spend,null);assert.equal(r.summary.spend,null);
});
test('rechaza errores HTTP 200 de TikTok, paginación parcial e identidad incorrecta sin revelar secretos',async()=>{
  await assert.rejects(fetchTikTokAds(env,period,async()=>Response.json({code:40001,message:'private-ads-token'})),e=>!e.message.includes('private-ads-token'));
  await assert.rejects(fetchTikTokAds(env,period,fixture([campaign('1')],[{dimensions:{campaign_id:'9'},metrics:{spend:'1'}}])),/conciliar/);
  await assert.rejects(fetchTikTokAds(env,period,async url=>url.includes('advertiser/info')?wrap({list:[{advertiser_id:'456'}]}):wrap({list:[],page_info:{total_page:1}})),/no coincide/);
});
test('los grupos permanecen dentro de campaña y endpoint solo disponible en Seguidores por GET',async()=>{
  await assert.rejects(fetchTikTokAds(env,{...period,level:'adgroups',campaignId:'1'},fixture([{adgroup_id:'2',campaign_id:'999'}],[])),/fuera del filtro/);
  const user={rol:'marketing',secciones_permitidas:['marketing-seguidores']};
  assert.equal(allowsSectionRequest(user,'GET','/marketing/tiktok-ads'),true);
  assert.equal(allowsSectionRequest(user,'POST','/marketing/tiktok-ads'),false);
  assert.equal(allowsSectionRequest({...user,secciones_permitidas:['marketing-inicio']},'GET','/marketing/tiktok-ads'),false);
});

test('selector de cuenta solo consulta anunciantes autorizados y no mezcla gastos ni monedas',async()=>{
  const config={...env,TIKTOK_ADS_ADVERTISER_IDS:'123,456'};
  const r=await fetchTikTokAds(config,{...period,advertiserId:'456'},async url=>{
    const u=new URL(url);
    if(u.pathname.includes('advertiser/info'))return wrap({list:[{advertiser_id:'123',name:'Cuenta PEN',currency:'PEN'},
      {advertiser_id:'456',name:'Cuenta USD',currency:'USD'}]});
    if(u.pathname.includes('/report/')){
      assert.deepEqual(JSON.parse(u.searchParams.get('advertiser_ids')),['456']);
      return wrap({list:[{dimensions:{campaign_id:'1'},metrics:{spend:'12'}}],page_info:{total_page:1}});
    }
    assert.equal(u.searchParams.get('advertiser_id'),'456');
    return wrap({list:[campaign('1')],page_info:{total_page:1,total_number:1}});
  });
  assert.equal(r.accounts.length,2);assert.equal(r.account.currency,'USD');assert.equal(r.account.id,'456');assert.equal(r.summary.spend,12);
  await assert.rejects(fetchTikTokAds(config,{...period,advertiserId:'789'},()=>assert.fail('No debe consultar cuentas ajenas')),e=>e.status===403);
});

test('rechaza listados e informes parciales en vez de publicar cifras incompletas',async()=>{
  await assert.rejects(fetchTikTokAds(env,period,async url=>url.includes('advertiser/info')?wrap({list:[{advertiser_id:'123'}]}):
    wrap({list:[campaign('1')],page_info:{total_page:1,total_number:2}})),/todos los registros/);
  const base=fixture([campaign('1')],[]);
  await assert.rejects(fetchTikTokAds(env,period,async(url,args)=>url.includes('/report/')?
    wrap({list:[],extra_info:{search_ads_throttle:'truncated'}}):base(url,args)),/parcial/);
});
