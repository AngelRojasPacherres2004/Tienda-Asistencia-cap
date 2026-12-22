const count=value=>value==null||value===''||!Number.isFinite(Number(value))?null:Number(value);
export async function fetchFacebookVideoDetails(config,id,request=fetch,kind='videos'){
 if(!['videos','reels'].includes(kind))throw Error('Tipo de publicación no válido.');
 if(!config.token||!/^\d+$/.test(config.pageId||'')||!/^\d{1,30}$/.test(id||''))throw Error('Video no válido.');
 const get=async(path,params={},token=config.token)=>{
  const url=new URL('https://graph.facebook.com/v26.0/'+path);Object.entries(params).forEach(([k,v])=>url.searchParams.set(k,v));
  const r=await request(url,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(15000)});const b=await r.json();if(!r.ok||b.error)throw Error('Meta no permitió consultar esta información.');return b;
 };
 const page=await get(config.pageId,{fields:'id,access_token'});
 if(String(page.id)!==String(config.pageId))throw Error('La página no coincide con la conexión.');
 const token=page.access_token||config.token;
 const video=await get(id,{fields:'id,from,created_time'},token);
 if(String(video.from?.id)!==String(config.pageId))throw Error('El video no pertenece a la página configurada.');
 const metrics={views:null,reach:null,reactions:null,likes:null,comments:null,shares:null,paidViews:null};
 let metricKind=kind;
 const names=kind==='reels'?{views:'fb_reels_total_plays',reach:'post_impressions_unique',reactions:'post_video_likes_by_reaction_type',stories:'post_video_social_actions'}:{views:'total_video_views',reach:'total_video_impressions_unique',reactions:'total_video_reactions_by_type_total',stories:'total_video_stories_by_action_type',paidViews:'total_video_views_paid'};
 try{const b=await get(id+'/video_insights',{},token);
  if(kind==='videos'&&b.data?.some(x=>x.name==='fb_reels_total_plays')){metricKind='reels';Object.assign(names,{views:'fb_reels_total_plays',reach:'post_impressions_unique',reactions:'post_video_likes_by_reaction_type',stories:'post_video_social_actions'});delete names.paidViews;}
  for(const [key,metric] of Object.entries(names)){
   const value=b.data?.find(x=>x.name===metric)?.values?.at(-1)?.value;
   if(key==='stories'){metrics.shares=count(value?.share??value?.shares);metrics.comments=count(value?.comment??value?.comments);}
   else if(key==='reactions'&&value&&typeof value==='object'){const values=Object.values(value).map(count);metrics.reactions=values.length&&values.every(x=>x!==null)?values.reduce((a,b)=>a+b,0):null;}
   else metrics[key]=count(value);
  }
 }catch{ /* Metrics restricted by Meta remain unavailable. */ }
 try{const b=await get(id,{fields:'comments.limit(0).summary(true),likes.limit(0).summary(true)'},token);metrics.likes=count(b.likes?.summary?.total_count);if(metrics.comments===null)metrics.comments=count(b.comments?.summary?.total_count);}catch{ /* Meta may restrict public engagement counts. */ }
 const advertising={status:'unavailable',complete:false,currency:null,ads:[],period:'Historial disponible de Meta'};
 if(/^act_\d+$/.test(config.accountId||'')){
  try{
   const account=await get(config.accountId,{fields:'id,currency'});if(account.id!==config.accountId)throw Error('Cuenta no válida.');advertising.currency=account.currency||null;
   let after=null,complete=false;const rows=[];
   const published=Date.parse(video.created_time||'');
   const updatedSince=Number.isFinite(published)?String(Math.max(0,Math.floor(published/1000)-86400)):null;
   for(let n=0;n<5;n++){
    const b=await get(config.accountId+'/ads',{fields:'id,name,effective_status,campaign{id,name},adset{id,name},creative{object_story_spec,asset_feed_spec,effective_object_story_id}',limit:'100',...(updatedSince?{updated_since:updatedSince}:{}),...(after?{after}:{})});
    if(!Array.isArray(b.data))throw Error('Respuesta no válida.');rows.push(...b.data);
    if(!b.paging?.next){complete=true;break;}
    const next=b.paging?.cursors?.after;if(!/^[\w=-]{1,4096}$/.test(next||'')||next===after)break;after=next;
   }
   const matches=[];const posts=new Map();
   for(const ad of rows){const c=ad.creative||{},s=c.object_story_spec;const ids=[s?.video_data?.video_id,...(s?.link_data?.child_attachments||[]).map(x=>x.video_id),...(c.asset_feed_spec?.videos||[]).map(x=>x.video_id)];
    if(ids.some(v=>String(v)===id))matches.push(ad);
    else if(/^\d+_\d+$/.test(c.effective_object_story_id||'')){const items=posts.get(c.effective_object_story_id)||[];items.push(ad);posts.set(c.effective_object_story_id,items);}
   }
   // Existing posts may expose their video only through attachments. Bound extra work.
   const postEntries=[...posts];if(postEntries.length>20)complete=false;
   for(let start=0;start<Math.min(20,postEntries.length);start+=5){await Promise.all(postEntries.slice(start,Math.min(start+5,20)).map(async([post,ads])=>{
    try{const b=await get(post,{fields:'attachments{media_type,target,subattachments{media_type,target}}'},token);
     const contains=items=>(items||[]).some(x=>(/video/i.test(x.media_type||'')&&String(x.target?.id)===id)||contains(x.subattachments?.data));
     if(contains(b.attachments?.data))matches.push(...ads);
    }catch{complete=false;}
   }));}
   const unique=[...new Map(matches.map(x=>[x.id,x])).values()];
   for(let start=0;start<unique.length;start+=5){const group=await Promise.all(unique.slice(start,start+5).map(async ad=>{
    let paid=null;try{const b=await get(ad.id+'/insights',{fields:'spend,reach,impressions,clicks,inline_link_clicks,date_start,date_stop',date_preset:'maximum'});const row=b.data?.[0];if(row)paid={spend:count(row.spend),reach:count(row.reach),impressions:count(row.impressions),clicks:count(row.clicks),linkClicks:count(row.inline_link_clicks),since:row.date_start,until:row.date_stop};}catch{ /* Keep the relationship even when insights are restricted. */ }
    return {id:ad.id,name:ad.name,status:ad.effective_status,campaign:ad.campaign||null,adset:ad.adset||null,metrics:paid};
   }));advertising.ads.push(...group);}
   advertising.status=advertising.ads.some(x=>x.metrics?.spend>0)?'paid':advertising.ads.length?'linked':'not_found';advertising.complete=complete;
  }catch{advertising.status='unavailable';}
 }
 if(metrics.paidViews>0)advertising.status='paid';
 return {id,kind:metricKind,metrics,advertising,fetchedAt:new Date().toISOString()};
}
