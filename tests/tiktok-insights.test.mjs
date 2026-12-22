import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchTikTokInsights,fetchTikTokVideos,fetchTikTokCover,tikTokAssetUrl} from '../netlify/lib/tiktok-insights.js';
import {refreshTikTokToken} from '../netlify/lib/tiktok-connection.js';
import {allowsSectionRequest} from '../shared/section-api-access.js';
const connection={accessToken:'private-access',openId:'account'};
test('las portadas firmadas se entregan como imagen sin exponer sus parametros y rechazan hosts ajenos',async()=>{
 const signed='https://p16-common-sign.tiktokcdn.com/image.webp?refresh_token=cdn-secret&x-signature=private';
 const page=await fetchTikTokVideos('access',null,async()=>Response.json({data:{videos:[{id:'123',cover_image_url:signed}]}}));
 assert.equal(page.videos[0].cover,'/api/marketing/tiktok-cover?id=123');
 assert.ok(!JSON.stringify(page).includes('cdn-secret'));
 let calls=0;
 const image=await fetchTikTokCover('access','123',async(url,options)=>{
  calls++;if(calls===1)return Response.json({data:{videos:[{id:'123',cover_image_url:signed}]}});
  assert.equal(options.redirect,'error');assert.equal(options.headers,undefined);
  return new Response(new Uint8Array([1,2,3]),{headers:{'content-type':'image/webp'}});
 });
 assert.equal(image.type,'image/webp');assert.equal(image.body,'AQID');
 await assert.rejects(fetchTikTokCover('access','123',async()=>Response.json({data:{videos:[{id:'123',cover_image_url:'https://evil.example/image.webp'}]}})),/no válida/);
 await assert.rejects(fetchTikTokCover('access','../anything'),/no válida/);
 assert.equal(allowsSectionRequest({rol:'marketing',secciones_permitidas:['marketing-inicio']},'GET','/marketing/tiktok-cover'),false);
});
test('consulta solo TikTok y pagina 20 videos sin devolver credenciales ni convertir ausencias en cero',async()=>{
 const result=await fetchTikTokInsights(connection,{cursor:'1700000000000'},async(url,options)=>{
  assert.equal(new URL(url).origin,'https://open.tiktokapis.com');
  assert.equal(options.headers.Authorization,'Bearer private-access');
  if(new URL(url).pathname.includes('/user/'))return Response.json({data:{user:{open_id:'account',display_name:'Cuenta',follower_count:0}},error:{code:'ok'}});
  assert.deepEqual(JSON.parse(options.body),{max_count:20,cursor:1700000000000});
  return Response.json({data:{videos:[{id:'123',title:'Video',create_time:1700000000,view_count:0,cover_image_url:'javascript:alert(1)',share_url:'https://evil.example/private-access'}],has_more:true,cursor:1600000000000},error:{code:'ok'}});
 });
 assert.equal(result.profile.followers,0);assert.equal(result.profile.likes,null);assert.equal(result.videos[0].views,0);
 assert.equal(result.videos[0].likes,null);assert.equal(result.videos[0].cover,null);assert.equal(result.videos[0].url,null);
 assert.equal(result.nextCursor,'1600000000000');assert.ok(!JSON.stringify(result).includes('private-access'));
});
test('valida cursores antes de consultar y no permite saltar a servidores ajenos',async()=>{
 let calls=0;await assert.rejects(fetchTikTokInsights(connection,{cursor:'https://evil.example'},async()=>{calls++;}),/no es válida/);assert.equal(calls,0);
 assert.equal(tikTokAssetUrl('https://www.tiktok.com/@cuenta/video/123'),'https://www.tiktok.com/@cuenta/video/123');
 assert.equal(tikTokAssetUrl('https://www.tiktok.com/@cuenta/video/123?access_token=secret#tracking'),'https://www.tiktok.com/@cuenta/video/123');
 assert.equal(tikTokAssetUrl('https://p16.tiktokcdn.com/image.jpg?access_token=secret',true),null);
 assert.equal(tikTokAssetUrl('https://www.tiktok.com.evil.example/video/123'),null);
 assert.equal(tikTokAssetUrl('https://secret@www.tiktok.com/video/123'),null);
 assert.equal(tikTokAssetUrl('https://p16-sign.tiktokcdn-us.com/image.jpg',true),'https://p16-sign.tiktokcdn-us.com/image.jpg');
});
test('un fallo de videos mantiene el perfil, no inventa resultados y no devuelve mensajes externos',async()=>{
 const result=await fetchTikTokInsights(connection,{},async url=>new URL(url).pathname.includes('/user/')?
  Response.json({data:{user:{open_id:'account',follower_count:20}},error:{code:'ok'}}):Response.json({error:{code:'scope_not_authorized',message:'private-access'}},{status:403}));
 assert.equal(result.profile.followers,20);assert.deepEqual(result.videos,[]);assert.ok(result.videoError);assert.ok(!JSON.stringify(result).includes('private-access'));
 await assert.rejects(fetchTikTokInsights(connection,{},async()=>Response.json({data:{user:{open_id:'different'}},error:{code:'ok'}})),/no coincide/);
});
test('la API no repite el mismo cursor ni falla por fechas fuera de rango',async()=>{
 const result=await fetchTikTokVideos('test','1700000000000',async()=>Response.json({data:{videos:[{id:'123',create_time:1e20}],has_more:true,cursor:1700000000000},error:{code:'ok'}}));
 assert.equal(result.nextCursor,null);assert.equal(result.videos[0].publishedAt,null);
});
test('renovar conserva identidad y persiste el refresh token nuevo sin exponer secretos',async()=>{
 const config={clientKey:'key',clientSecret:'private-secret',refreshToken:'old-refresh',refreshExpiresAt:10000,openId:'account'};
 const refreshed=await refreshTikTokToken(config,async(_url,opts)=>{
  assert.equal(opts.body.get('refresh_token'),'old-refresh');assert.equal(opts.body.get('grant_type'),'refresh_token');
  return Response.json({access_token:'new-access',refresh_token:'new-refresh',open_id:'account',scope:'user.info.basic,user.info.stats,video.list',expires_in:3600,refresh_expires_in:7200});
 },100);
 assert.equal(refreshed.refreshToken,'new-refresh');assert.equal(refreshed.expiresAt,3600100);
 await assert.rejects(refreshTikTokToken(config,async()=>Response.json({error:'private-secret'},{status:400}),100),e=>!e.message.includes('private-secret'));
});
test('solo Seguidores tiene permiso de lectura, sin habilitar escrituras',()=>{
 assert.equal(allowsSectionRequest({rol:'marketing',secciones_permitidas:['marketing-seguidores']},'GET','/marketing/tiktok-insights'),true);
 assert.equal(allowsSectionRequest({rol:'marketing',secciones_permitidas:['marketing-inicio']},'GET','/marketing/tiktok-insights'),false);
 assert.equal(allowsSectionRequest({rol:'marketing',secciones_permitidas:['marketing-seguidores']},'POST','/marketing/tiktok-insights'),false);
});
