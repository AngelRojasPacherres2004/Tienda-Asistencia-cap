import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchFacebookInsights } from '../netlify/lib/facebook-insights.js';

test('consulta Meta desde el servidor sin devolver credenciales', async () => {
 const result=await fetchFacebookInsights(null,null,async(url,options)=>{
  assert.match(url,/graph\.facebook\.com\/v26\.0\/123/);
  assert.equal(options.headers.Authorization,'Bearer private-test-token');
  return Response.json({id:'123',name:'Tienda',followers_count:159742,fan_count:100});
 },{token:'private-test-token',pageId:'123'});
 assert.equal(result.page.followers,159742);
 assert.ok(!JSON.stringify(result).includes('private-test-token'));
});

test('rechaza otra página y tokens vencidos sin mostrar el token', async () => {
 const config={token:'private-test-token',pageId:'123'};
 await assert.rejects(fetchFacebookInsights(null,null,async()=>Response.json({id:'456'}),config),/no válida/);
 await assert.rejects(fetchFacebookInsights(null,null,async()=>Response.json({error:{code:190,message:'private-test-token'}},{status:400}),config),error=>error.status===400&&/venció/.test(error.message)&&!error.message.includes('private-test-token'));
});
