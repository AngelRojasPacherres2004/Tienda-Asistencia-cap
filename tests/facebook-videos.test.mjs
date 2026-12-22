import test from 'node:test';import assert from 'node:assert/strict';
import {fetchFacebookVideos,facebookMediaUrl} from '../netlify/lib/facebook-videos.js';
import {fetchMetaAdPreview} from '../netlify/lib/meta-campaigns.js';
const config={token:'private',pageId:'123',accountId:'act_123'};
test('pagina solo la pagina conectada, devuelve videos y no expone tokens de paginacion',async()=>{
 const r=await fetchFacebookVideos(config,{},async(url,opts)=>{if(new URL(url).searchParams.get('fields')==='id,access_token')return Response.json({id:'123',access_token:'private-page'});assert.equal(new URL(url).pathname,'/v26.0/123/videos');assert.equal(opts.headers.Authorization,'Bearer private-page');return Response.json({data:[{id:'456',source:'https://video.xx.fbcdn.net/file.mp4',permalink_url:'/videos/456',picture:'https://scontent.xx.fbcdn.net/cover.jpg'}],paging:{next:'https://graph.facebook.com/?access_token=private',cursors:{after:'next_1'}}});});
 assert.equal(r.videos[0].source,'https://video.xx.fbcdn.net/file.mp4');assert.equal(r.nextCursor,'next_1');assert.ok(!JSON.stringify(r).includes('private'));
 assert.equal(facebookMediaUrl('https://evil.example/a',true),null);assert.equal(facebookMediaUrl('https://video.xx.fbcdn.net/a?access_token=private',true),null);
});
test('permiso de fuente ausente conserva el listado, token vencido no se confunde con sin videos',async()=>{
 let n=0;const r=await fetchFacebookVideos(config,{},async url=>new URL(url).searchParams.get('fields')==='id,access_token'?Response.json({id:'123',access_token:'private-page'}):++n===1?Response.json({error:{code:10}},{status:403}):Response.json({data:[{id:'456'}]}));assert.equal(n,2);assert.equal(r.videos[0].source,null);
 await assert.rejects(fetchFacebookVideos(config,{},async()=>Response.json({error:{code:190,message:'private'}},{status:400})),/venció/);
 await assert.rejects(fetchFacebookVideos(config,{after:'../bad'}),/no válida/);
});
test('reels usa su endpoint y valida la identidad de la pagina',async()=>{
 let path;await fetchFacebookVideos(config,{kind:'reels'},async url=>{const u=new URL(url);if(u.searchParams.get('fields')==='id,access_token')return Response.json({id:'123',access_token:'private-page'});path=u.pathname;return Response.json({data:[]});});assert.equal(path,'/v26.0/123/video_reels');
 await assert.rejects(fetchFacebookVideos(config,{},async()=>Response.json({id:'999',access_token:'private-page'})),/no coincide/);
});
test('anuncio de video conserva la fuente o el enlace publico si falta permiso',async()=>{
 const request=async url=>{const u=new URL(url);return Response.json(u.pathname.endsWith('/111')?{account_id:'123',creative:{id:'222'}}:u.pathname.endsWith('/222')?{object_story_spec:{video_data:{video_id:'333'}}}:{source:'https://video.xx.fbcdn.net/file.mp4',permalink_url:'https://www.facebook.com/watch/?v=333'});};
 const r=await fetchMetaAdPreview(config,'111',request);assert.equal(r.videos[0].id,'333');assert.ok(r.videos[0].source.endsWith('.mp4'));
});

test('anuncios mixtos detectan carrusel, recursos dinamicos y publicaciones sin duplicar videos',async()=>{
 const request=async url=>{const path=new URL(url).pathname;
 if(path.endsWith('/111'))return Response.json({account_id:'123',creative:{id:'222'}});
 if(path.endsWith('/222'))return Response.json({image_url:'https://scontent.xx.fbcdn.net/image.jpg',object_story_spec:{link_data:{child_attachments:[{video_id:'333'}]}},asset_feed_spec:{videos:[{video_id:'333'},{video_id:'444'}]},effective_object_story_id:'123_555'});
 if(path.endsWith('/123_555'))return Response.json({attachments:{data:[{media_type:'album',subattachments:{data:[{media_type:'video',target:{id:'666'}}]}}]}});
 return Response.json({source:'https://video.xx.fbcdn.net/file.mp4'});
 };
 const r=await fetchMetaAdPreview(config,'111',request);assert.deepEqual(r.videos.map(x=>x.id),['333','444','666']);assert.equal(r.images.length,1);
});
test('un video sin permiso conserva enlace y no impide consultar los demas',async()=>{
 const r=await fetchMetaAdPreview(config,'111',async url=>{
 const path=new URL(url).pathname;
 if(path.endsWith('/111'))return Response.json({account_id:'123',creative:{id:'222'}});
 if(path.endsWith('/222'))return Response.json({asset_feed_spec:{videos:[{video_id:'333'},{video_id:'444'}]}});
 return path.endsWith('/333')?Response.json({error:{code:10}},{status:403}):Response.json({source:'https://video.xx.fbcdn.net/file.mp4'});
 });assert.equal(r.videos[0].source,null);assert.equal(r.videos[0].url,'https://www.facebook.com/watch/?v=333');assert.ok(r.videos[1].source);
});
