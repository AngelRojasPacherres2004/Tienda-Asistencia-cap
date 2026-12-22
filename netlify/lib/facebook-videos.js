export function facebookMediaUrl(value,media=false){
 try{const u=new URL(value,'https://www.facebook.com');if(typeof value!=='string'||!value||u.protocol!=='https:'||u.username||u.password||u.port||!(media?/(^|\.)(fbcdn\.net|facebook\.com|fbsbx\.com)$/:/(^|\.)facebook\.com$/).test(u.hostname)||[...u.searchParams.keys()].some(k=>/^(access_token|refresh_token|client_secret|authorization|token)$/i.test(k)))return null;return u.href;}catch{return null;}
}
export async function fetchFacebookVideos(config,query={},request=fetch){
 if(!config.token||!/^\d+$/.test(config.pageId||''))throw Error('Configura la conexión de Facebook en Ajustes.');
 if(query.after&&(!/^[\w=-]{1,4096}$/.test(query.after)))throw Error('Página de videos no válida.');
 const kind=query.kind||'videos';if(!['videos','reels'].includes(kind))throw Error('Tipo de publicación no válido.');
 const auth=await request(`https://graph.facebook.com/v26.0/${config.pageId}?fields=id,access_token`,{headers:{Authorization:`Bearer ${config.token}`},signal:AbortSignal.timeout(15000)});
 const page=await auth.json();
 if(!auth.ok||page.error)throw Error(page.error?.code===190?'El token de Meta no es válido o venció. Actualízalo en Ajustes.':'No se pudo autorizar la lectura de videos de la página. Revisa sus permisos en Meta.');
 if(String(page.id)!==String(config.pageId))throw Error('La página de Facebook no coincide con la conexión configurada.');
 const pageToken=page.access_token||config.token;
 const url=new URL(`https://graph.facebook.com/v26.0/${config.pageId}/${kind==='reels'?'video_reels':'videos'}`);
 const fields='id,title,description,picture,permalink_url,created_time,length';
 url.searchParams.set('fields',fields+',source');url.searchParams.set('limit','20');if(query.after)url.searchParams.set('after',query.after);
 const get=async()=>{const r=await request(url,{headers:{Authorization:`Bearer ${pageToken}`},signal:AbortSignal.timeout(15000)});return {r,b:await r.json()};};
 let {r,b}=await get();
 if((!r.ok||b.error)&&b.error?.code!==190){url.searchParams.set('fields',fields);({r,b}=await get());}
 if(!r.ok||b.error||!Array.isArray(b.data))throw Error(b.error?.code===190?'El token de Meta no es válido o venció. Actualízalo en Ajustes.':'No se pudieron consultar los videos de Facebook. Revisa los permisos de lectura de la página.');
 return {videos:b.data.filter(v=>/^\d+$/.test(v.id||'')).map(v=>({id:v.id,title:v.title||v.description||'Video de Facebook',description:v.description||'',cover:facebookMediaUrl(v.picture,true),source:facebookMediaUrl(v.source,true),url:facebookMediaUrl(v.permalink_url)||`https://www.facebook.com/watch/?v=${v.id}`,publishedAt:typeof v.created_time==='string'&&!Number.isNaN(Date.parse(v.created_time))?new Date(v.created_time).toISOString():null})),nextCursor:b.paging?.next&&/^[\w=-]{1,4096}$/.test(b.paging?.cursors?.after||'')?b.paging.cursors.after:null};
}
