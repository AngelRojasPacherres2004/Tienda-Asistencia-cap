import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchMetaCampaigns} from '../netlify/lib/meta-campaigns.js';
const config={token:'secret-test',accountId:'act_123'};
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
