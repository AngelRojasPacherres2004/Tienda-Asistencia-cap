import {readRows} from '../netlify/lib/read-rows.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCommercialDomain } from '../netlify/domains/commercial.js';
import { commercialAccess } from '../netlify/lib/commercial-access.js';
import { aggregateCommercialGoalTotals } from '../netlify/lib/commercial-goals.js';

test('el endpoint conserva las metas de tienda y mes aunque exista una meta corporativa mayor', async () => {
  const tables = {
    usuarios: [{ id: 1, rol: 'jefe_tienda', estado: 'activo', tienda_id: 10 }],
    commercial_user_scopes: [{ usuario_id: 1, scope_type: 'store', scope_value: 'EMA' }],
    commercial_store_map: [{ tienda_id: 10, dashboard_store_id: 'EMA' }, { tienda_id: 20, dashboard_store_id: 'OTHER' }],
    metas_comerciales_anuales: [{ anio: 2026, meta_venta: 70858940.92 }],
    metas_comerciales_tienda: [
      { tienda_id: 10, anio: 2026, mes: 1, rubro: 'TEXTIL', meta_venta: 100 },
      { tienda_id: 10, anio: 2026, mes: 1, rubro: 'CALZADO', meta_venta: 200 },
      { tienda_id: 10, anio: 2026, mes: 2, rubro: 'TEXTIL', meta_venta: 400 },
      { tienda_id: 20, anio: 2026, mes: 1, rubro: 'TEXTIL', meta_venta: 9000 },
    ],
  };
  const supabase = { from(name) {
    let rows = tables[name];
    const query = {
      select() { return query; }, order() { return query; },
      range(from,to){return Promise.resolve({data:rows.slice(from,to+1),error:null});},
      eq(key, value) { rows = rows.filter(row => row[key] === value); return query; },
      in(key, values) { rows = rows.filter(row => values.includes(row[key])); return query; },
      maybeSingle() { return Promise.resolve({ data: rows[0], error: null }); },
      then(resolve, reject) { return Promise.resolve({ data: rows, error: null }).then(resolve, reject); },
    };
    return query;
  } };
  const domain = createCommercialDomain({ supabase, commercialAccess, aggregateCommercialGoalTotals, fetchAllReportPages:readRows,
    cleanText: value => String(value || '').trim(), dbError: error => error,
    httpError: message => new Error(message) });
  const result = await domain.commercialStoreGoals({ id: 1, tienda_id: 10 });
  const totals = result.goals.filter(row => !row.category);
  assert.deepEqual(totals.map(row => [row.storeId, row.periodId, row.target]), [['EMA', 202601, 300], ['EMA', 202602, 400]]);
  assert.equal(totals.reduce((sum, row) => sum + row.target, 0), 700);
  assert.equal(result.annualTargets[0].target, 70858940.92);
  assert.ok(result.goals.every(row => row.storeId === 'EMA'));
  tables.metas_comerciales_tienda.push({tienda_id:10,anio:2026,mes:1,rubro:'',meta_venta:123});
  const imported = await domain.commercialStoreGoals({id:1,tienda_id:10});
  assert.equal(imported.goals.find(row=>!row.category&&row.periodId===202601).target,123);
  assert.equal(imported.goals.find(row=>!row.category&&row.periodId===202602).target,400);
});

test('metas despues de la fila 1000 se incluyen completas sin convertir la brecha en un excedente falso',async()=>{
 const stores=Array.from({length:31},(_,i)=>({tienda_id:i+1,dashboard_store_id:'T'+(i+1)}));const goals=[];for(const anio of [2024,2025,2026])for(let mes=1;mes<=12;mes++)for(const store of stores)goals.push({tienda_id:store.tienda_id,anio,mes,rubro:'',meta_venta:100});
 let pages=0;const tables={usuarios:[{id:1,rol:'gerencia_general',estado:'activo'}],commercial_user_scopes:[],commercial_store_map:stores,metas_comerciales_anuales:[],metas_comerciales_tienda:goals};
 const supabase={from(name){let rows=tables[name];const q={select(){return q;},order(){return q;},eq(k,v){rows=rows.filter(r=>r[k]===v);return q;},in(k,values){rows=rows.filter(r=>values.includes(r[k]));return q;},maybeSingle(){return Promise.resolve({data:rows[0],error:null});},range(from,to){pages++;return Promise.resolve({data:rows.slice(from,to+1),error:null});},then(resolve,reject){return Promise.resolve({data:rows.slice(0,1000),error:null}).then(resolve,reject);}};return q;}};
 const domain=createCommercialDomain({supabase,commercialAccess,aggregateCommercialGoalTotals,fetchAllReportPages:readRows,cleanText:v=>String(v||'').trim(),dbError:e=>e,httpError:m=>Error(m)});const result=await domain.commercialStoreGoals({id:1});const december=result.goals.filter(r=>r.periodId===202612);assert.equal(december.length,31);assert.equal(december.reduce((s,r)=>s+r.target,0),3100);assert.equal(pages,2);
});

test('el listado de administracion conserva las cuotas despues de la primera pagina',async()=>{
 const stores=Array.from({length:90},(_,i)=>({id:i+1,nombre:'Tienda '+(i+1)})),goals=[];for(const store of stores)for(let mes=1;mes<=12;mes++)goals.push({tienda_id:store.id,anio:2026,mes,rubro:'',meta_venta:100});
 const tables={tiendas:stores,commercial_store_map:stores.map(s=>({tienda_id:s.id,dashboard_store_id:'T'+s.id})),metas_comerciales_tienda:goals,metas_comerciales_anuales:[]};let goalPages=0;
 const supabase={from(name){let rows=tables[name];const q={select(){return q;},order(){return q;},eq(k,v){rows=rows.filter(r=>r[k]===v);return q;},in(k,values){rows=rows.filter(r=>values.includes(r[k]));return q;},not(k,_op,v){rows=rows.filter(r=>r[k]!==v);return q;},maybeSingle(){return Promise.resolve({data:rows[0],error:null});},range(from,to){if(name==='metas_comerciales_tienda')goalPages++;return Promise.resolve({data:rows.slice(from,to+1),error:null});},then(resolve,reject){return Promise.resolve({data:rows.slice(0,1000),error:null}).then(resolve,reject);}};return q;}};
 const domain=createCommercialDomain({supabase,aggregateCommercialGoalTotals,fetchAllReportPages:readRows,cleanText:v=>String(v||'').trim(),dbError:e=>e,httpError:m=>Error(m)});const result=await domain.listCommercialGoals({queryStringParameters:{anio:'2026'}},{});assert.equal(result.metas.length,1080);assert.equal(result.meta_anual,108000);assert.equal(goalPages,2);
});
