const count=v=>Number.isSafeInteger(v)&&v>=0?v:null;
export async function fetchMetaSocialOverview(config,request=fetch){
 const result={facebook:{error:'Facebook no está configurado.'},instagram:{error:'Instagram no está disponible.'}};
 if(!config.token||!/^\d+$/.test(config.pageId||''))return result;
 const get=async(id,fields,token=config.token,params={})=>{const u=new URL('https://graph.facebook.com/v26.0/'+id);u.searchParams.set('fields',fields);Object.entries(params).forEach(([k,v])=>u.searchParams.set(k,v));const r=await request(u,{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(12000)});const b=await r.json();if(!r.ok||b.error)throw Error('No disponible con los permisos actuales de Meta.');return b;};
 await Promise.all([
  (async()=>{try{const b=await get(config.pageId,'id,name,followers_count,fan_count');if(String(b.id)!==String(config.pageId))throw Error('Página no válida.');result.facebook={name:b.name||'Facebook',followers:count(b.followers_count),pageLikes:count(b.fan_count)};
   result.facebook.followingUnavailable='Meta no permite consultar las cuentas seguidas con los permisos actuales.';
   try{const auth=await get(config.pageId,'id,access_token');if(String(auth.id)!==String(config.pageId))throw Error('Página no válida.');const token=auth.access_token||config.token;
    await Promise.all([
     (async()=>{try{const posts=await get(config.pageId+'/published_posts','id',token,{limit:'1',summary:'true'});result.facebook.posts=count(posts.summary?.total_count);}catch{result.facebook.posts=null;}})(),
     (async()=>{try{const videos=await get(config.pageId+'/videos','id,likes.limit(0).summary(true)',token,{limit:'20'});const rows=videos.data;if(!Array.isArray(rows)||!rows.length)return;
      const counts=rows.map(v=>count(v.likes?.summary?.total_count));result.facebook.videoSampleSize=rows.length;
      result.facebook.videoSampleLikes=counts.every(v=>v!==null)?counts.reduce((a,b)=>a+b,0):null;
     }catch{result.facebook.videoSampleLikes=null;}})()
    ]);
   }catch{ /* Profile counts remain available when extra permissions are missing. */ }
}catch{result.facebook={error:'No se pudo consultar Facebook. Revisa la conexión y sus permisos.'};}})(),
  (async()=>{try{const p=await get(config.pageId,'id,instagram_business_account');if(String(p.id)!==String(config.pageId))throw Error('Página no válida.');const id=p.instagram_business_account?.id;
   if(!/^\d+$/.test(id||'')){result.instagram={error:'Meta no devuelve una cuenta profesional de Instagram vinculada a esta página.'};return;}
   const b=await get(id,'id,name,username,followers_count,follows_count,media_count');if(String(b.id)!==String(id))throw Error('Cuenta no válida.');result.instagram={name:b.name||b.username||'Instagram',username:b.username||null,followers:count(b.followers_count),following:count(b.follows_count),posts:count(b.media_count)};
  }catch{result.instagram={error:'No se pudo consultar Instagram. Revisa la vinculación y los permisos de Instagram en Meta.'};}})()
 ]);return result;
}
