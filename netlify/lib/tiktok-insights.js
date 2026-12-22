import {fetchTikTokProfile} from './tiktok-oauth.js';
const fail=(message,status=502)=>Object.assign(new Error(message),{status});
const count=value=>Number.isSafeInteger(value)&&value>=0?value:null;
export async function fetchTikTokCover(accessToken,id,fetchImpl=fetch){
  if(typeof id!=='string'||!/^\d{1,25}$/.test(id))throw fail('Publicación no válida.',400);
  const response=await fetchImpl('https://open.tiktokapis.com/v2/video/query/?fields=id,cover_image_url',{method:'POST',headers:{Authorization:`Bearer ${accessToken}`,'Content-Type':'application/json'},body:JSON.stringify({filters:{video_ids:[id]}}),signal:AbortSignal.timeout(12000)});
  const result=await response.json();
  const video=result.data?.videos?.find(v=>v.id===id);
  if(!response.ok||!video)throw fail('Portada no disponible.',404);
  let url;try{url=new URL(video.cover_image_url);}catch{throw fail('Portada no disponible.',404);}
  // Los parámetros firmados de la CDN se usan solo en el servidor.
  if(!tikTokAssetUrl(url.origin+url.pathname,true))throw fail('Portada no válida.',502);
  const image=await fetchImpl(url,{redirect:'error',signal:AbortSignal.timeout(10000)});
  const type=(image.headers.get('content-type')||'').split(';')[0];
  if(!image.ok||!['image/jpeg','image/png','image/webp','image/avif'].includes(type))throw fail('Portada no disponible.',502);
  const chunks=[];let size=0;
  for await(const chunk of image.body){size+=chunk.length;if(size>2*1024*1024)throw fail('Portada demasiado grande.',502);chunks.push(Buffer.from(chunk));}
  return {type,body:Buffer.concat(chunks).toString('base64')};
}
export function tikTokAssetUrl(value, image=false) {
  try {
    const url=new URL(value);
    const suffixes=image?['tiktokcdn.com','tiktokcdn-us.com','tiktokcdn-eu.com','tiktokcdn-us.net','tiktokcdn-eu.net','ibytedtos.com','byteoversea.com']:['tiktok.com'];
    if (!(url.protocol==='https:'&&!url.username&&!url.password&&(!url.port||url.port==='443')&&suffixes.some(host=>url.hostname===host||url.hostname.endsWith('.'+host)))) return null;
    // TikTok puede incluir el access_token de OAuth en share_url. Nunca enviarlo al navegador.
    if (!image) {url.search='';url.hash='';}
    else if ([...url.searchParams.keys()].some(key=>/^(access_token|refresh_token|client_secret|authorization|token)$/i.test(key))) return null;
    return url.href;
  } catch {return null;}
}
export function tikTokCursor(value) {
  if (value==null||value==='') return undefined;
  if (!/^\d{1,16}$/.test(String(value))||!Number.isSafeInteger(Number(value))) throw fail('La página de videos no es válida.',400);
  return Number(value);
}
export async function fetchTikTokVideos(accessToken, cursor, fetchImpl=fetch) {
  const next=tikTokCursor(cursor);
  const url=new URL('https://open.tiktokapis.com/v2/video/list/');
  url.searchParams.set('fields','id,title,video_description,create_time,cover_image_url,share_url,duration,view_count,like_count,comment_count,share_count');
  const response=await fetchImpl(url,{method:'POST',headers:{Authorization:`Bearer ${accessToken}`,'Content-Type':'application/json'},
    body:JSON.stringify({max_count:20,...(next!==undefined?{cursor:next}:{})}),signal:AbortSignal.timeout(12000)});
  const result=await response.json();
  if (!response.ok||(result.error?.code&&result.error.code!=='ok')||!Array.isArray(result.data?.videos)) throw fail('No se pudieron consultar los videos de TikTok. Revisa el permiso de videos públicos.');
  const page=result.data;
  const nextCursor=page.has_more===true&&count(page.cursor)!==null&&String(page.cursor)!==String(cursor)?String(page.cursor):null;
  return {videos:page.videos.filter(v=>typeof v.id==='string'&&/^\d+$/.test(v.id)).map(v=>({id:v.id,
    title:typeof v.title==='string'&&v.title?v.title:typeof v.video_description==='string'?v.video_description:'Video de TikTok',
    publishedAt:count(v.create_time)!==null&&v.create_time<=8640000000000?new Date(v.create_time*1000).toISOString():null,
    cover:tikTokAssetUrl(v.cover_image_url?.split('?')[0],true)?`/api/marketing/tiktok-cover?id=${encodeURIComponent(v.id)}`:null,url:tikTokAssetUrl(v.share_url),duration:count(v.duration),
    views:count(v.view_count),likes:count(v.like_count),comments:count(v.comment_count),shares:count(v.share_count)})),nextCursor};
}
export async function fetchTikTokInsights(connection, params={}, fetchImpl=fetch) {
  tikTokCursor(params.cursor); // Validar antes de realizar consultas de terceros.
  const [profileResult,videoResult]=await Promise.allSettled([
    fetchTikTokProfile(connection.accessToken,fetchImpl),fetchTikTokVideos(connection.accessToken,params.cursor,fetchImpl),
  ]);
  if (profileResult.status==='rejected') throw fail('No se pudieron actualizar los datos de TikTok. Revisa la autorización de la cuenta.');
  if (profileResult.value.id!==connection.openId) throw fail('La cuenta devuelta por TikTok no coincide con la conexión autorizada.');
  return {profile:profileResult.value,videos:videoResult.status==='fulfilled'?videoResult.value.videos:[],
    nextCursor:videoResult.status==='fulfilled'?videoResult.value.nextCursor:null,
    videoError:videoResult.status==='rejected'?'No se pudieron cargar los videos. El perfil sí se actualizó desde TikTok.':null,
    source:'TikTok API',fetchedAt:new Date().toISOString()};
}
