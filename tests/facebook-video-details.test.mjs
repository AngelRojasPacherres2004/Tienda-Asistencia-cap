import test from 'node:test';import assert from 'node:assert/strict';import {fetchFacebookVideoDetails} from '../netlify/lib/facebook-video-details.js';
const config={token:'private',pageId:'123',accountId:'act_123'};
function mock({wrongPage=false,failMetric=false,unmatched=false,paged=false}={}){return async(url,opts)=>{const u=new URL(url),path=u.pathname;const fields=u.searchParams.get('fields');
 if(path==='/v26.0/123')return Response.json({id:'123',access_token:'page-private'});
 if(path==='/v26.0/456')return Response.json({id:'456',from:{id:wrongPage?'999':'123'}});
 if(path.endsWith('/video_insights')){assert.equal(opts.headers.Authorization,'Bearer page-private');return failMetric?Response.json({error:{code:10}},{status:403}):Response.json({data:Object.entries({total_video_views:100,total_video_impressions_unique:100,total_video_reactions_by_type_total:{like:10,love:2},total_video_stories_by_action_type:{share:7,comment:3}}).map(([name,value])=>({name,values:[{value}]}))});}
 if(path==='/v26.0/act_123')return Response.json({id:'act_123',currency:'PEN'});
 if(path.endsWith('/ads'))return Response.json({data:unmatched?[]:[{id:'777',name:'Anuncio',campaign:{id:'888',name:'Campaña'},creative:{object_story_spec:{video_data:{video_id:'456'}}}}],...(paged?{paging:{next:'https://graph.facebook.com/?access_token=private',cursors:{after:'same'}}}:{})});
 if(path.endsWith('/insights'))return Response.json({data:[{spend:'25.50',reach:'100',clicks:'9',date_start:'2026-01-01',date_stop:'2026-12-21'}]});
 throw Error('Unexpected request '+path+' '+fields);
};}
test('video details separates lifetime video totals from paid ad results and confirms actual spend',async()=>{const r=await fetchFacebookVideoDetails(config,'456',mock());assert.equal(r.metrics.shares,7);assert.equal(r.metrics.reactions,12);assert.equal(r.advertising.status,'paid');assert.equal(r.advertising.ads[0].metrics.spend,25.5);assert.equal(r.advertising.ads[0].metrics.linkClicks,null);assert.equal(r.advertising.currency,'PEN');assert.ok(!JSON.stringify(r).includes('private'));});
test('permission gaps remain null and unmatched video is not labelled organic',async()=>{const r=await fetchFacebookVideoDetails(config,'456',mock({failMetric:true,unmatched:true}));assert.equal(r.metrics.reach,null);assert.equal(r.advertising.status,'not_found');assert.equal(r.advertising.ads.length,0);});
test('rejects other pages before fetching analytics and bounds account pagination',async()=>{await assert.rejects(fetchFacebookVideoDetails(config,'456',mock({wrongPage:true})),/no pertenece/);const r=await fetchFacebookVideoDetails(config,'456',mock({paged:true}));assert.equal(r.advertising.complete,false);assert.equal(r.advertising.ads.length,1);});

test('detects reels inside the video listing and narrows ads by publication date',async()=>{
 let narrowed=false;const base=mock({unmatched:true});const r=await fetchFacebookVideoDetails(config,'456',async(url,opts)=>{
 const u=new URL(url);
 if(u.pathname==='/v26.0/456'&&u.searchParams.get('fields').includes('from'))return Response.json({id:'456',from:{id:'123'},created_time:'2026-12-21T12:00:00Z'});
 if(u.pathname.endsWith('/video_insights'))return Response.json({data:[{name:'fb_reels_total_plays',values:[{value:874}]},{name:'post_video_likes_by_reaction_type',values:[{value:{REACTION_LIKE:3}}]}]});
 if(u.pathname.endsWith('/ads'))narrowed=Number(u.searchParams.get('updated_since'))>0;
 return base(url,opts);
 });assert.equal(r.kind,'reels');assert.equal(r.metrics.views,874);assert.equal(r.metrics.reactions,3);assert.equal(r.metrics.shares,null);assert.equal(narrowed,true);
});
