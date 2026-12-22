import {useCallback,useEffect,useRef,useState} from 'react';
import {api,formatDate} from '../lib/api';
import {Modal,Notice} from '../components/UI';
import SocialVideoPreview from '../components/SocialVideoPreview';
import './tiktok-followers.css';
export default function FacebookVideos(){
 const [data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[detail,setDetail]=useState(null),[kind,setKind]=useState('videos');const version=useRef(0);
 const load=useCallback(async(after)=>{const id=++version.current;setLoading(true);setError('');try{const r=await api(`/marketing/facebook-videos?kind=${kind}${after?'&after='+encodeURIComponent(after):''}`,{cacheTtlMs:0});if(id===version.current)setData(old=>({...r,videos:after?[...new Map([...(old?.videos||[]),...r.videos].map(v=>[v.id,v])).values()]:r.videos}));}catch(e){if(id===version.current)setError(e.message);}finally{if(id===version.current)setLoading(false);}},[kind]);
 useEffect(()=>{const requestVersion=version;setData(null);setDetail(null);load();return()=>{requestVersion.current++;};},[load]);
 return <section className="panel facebook-videos" aria-label="Videos de Facebook"><header><div><span className="marketing-home__eyebrow">Facebook · Publicaciones</span><h2>Videos de la página</h2><p>Videos devueltos por Meta para la página conectada.</p></div><button type="button" className="button button--ghost" disabled={loading} onClick={()=>load()}>Actualizar videos</button></header><label className="field"><span>Tipo de publicación</span><select aria-label="Tipo de publicación de Facebook" value={kind} onChange={e=>setKind(e.target.value)}><option value="videos">Videos</option><option value="reels">Reels</option></select></label>{error&&<Notice type="error">{error}</Notice>}{loading&&<p role="status">Consultando videos…</p>}<div className="facebook-video-grid">{data?.videos.map(v=><article key={v.id} className="facebook-video-card">{v.cover&&<img src={v.cover} alt="Portada del video de Facebook" loading="lazy" referrerPolicy="no-referrer"/>}<h3>{v.title}</h3><p>{v.publishedAt?formatDate(v.publishedAt):'Fecha no disponible'}</p><button type="button" className="button button--ghost" onClick={()=>setDetail(v)}>Ver video y resultados</button></article>)}</div>{data&&!loading&&!data.videos.length&&!error&&<p>Meta no devolvió videos para esta página con los permisos actuales.</p>}{data?.nextCursor&&<button type="button" className="button button--ghost" disabled={loading} onClick={()=>load(data.nextCursor)}>Ver más videos</button>}<Modal open={!!detail} title="Video de Facebook" extraWide className="social-detail-modal" onClose={()=>setDetail(null)}>{detail&&<div className="tiktok-followers__detail"><SocialVideoPreview key={detail.id} {...detail} provider="facebook"/><div className="social-detail-copy"><h3>{detail.title}</h3><p className="social-detail-date">{detail.publishedAt?formatDate(detail.publishedAt):''}</p><FacebookVideoResults key={detail.id} videoId={detail.id} kind={kind}/><details className="social-detail-description"><summary>Descripción completa</summary><p>{detail.description||detail.title}</p></details></div></div>}</Modal></section>;
}

function FacebookVideoResults({videoId,kind}){
 const [data,setData]=useState(null),[error,setError]=useState('');
 useEffect(()=>{let active=true;api('/marketing/facebook-videos?videoId='+encodeURIComponent(videoId)+'&kind='+kind,{cacheTtlMs:60000}).then(r=>{if(active)setData(r);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[videoId,kind]);
 if(error)return <Notice type="error">{error}</Notice>;
 if(!data)return <p role="status">Consultando rendimiento y campañas vinculadas…</p>;
 const number=value=>value==null?'No disponible':new Intl.NumberFormat('es-PE').format(value);
 const money=value=>value==null?'No disponible':data.advertising.currency?new Intl.NumberFormat('es-PE',{style:'currency',currency:data.advertising.currency}).format(value):number(value);
 const ads=data.advertising;
 const label={paid:'Inversión publicitaria confirmada',linked:'Vinculado a anuncios · inversión no confirmada',not_found:'No se encontraron anuncios vinculados',unavailable:'Publicidad no verificable con los permisos actuales'}[ads.status];
 return <div className="facebook-video-results">
  <section><h4>Rendimiento del video</h4><p className="facebook-video-results__note">Totales disponibles desde su publicación. Pueden incluir distribución orgánica y pagada.</p>
  <dl>{[[data.kind==='reels'?'Reproducciones · incluye repeticiones':'Reproducciones · 3 segundos',data.metrics.views],['Alcance · personas',data.metrics.reach],['Reacciones',data.metrics.reactions],['Me gusta',data.metrics.likes],['Comentarios',data.metrics.comments],['Compartidos',data.metrics.shares],['Reproducciones pagadas · 3 segundos',data.metrics.paidViews]].map(([name,value])=><div key={name}><dt>{name}</dt><dd>{number(value)}</dd></div>)}</dl></section>
  <section><h4>Publicidad y campañas</h4><p className={'facebook-video-results__badge'+(ads.status==='paid'?' is-paid':'')}>{label}</p>
   <p className="facebook-video-results__note">Se revisa la cuenta publicitaria conectada. No encontrar un anuncio no demuestra que nunca se haya promocionado el video.{!ads.complete&&' La comprobación es parcial por permisos o límites de consulta.'}</p>
   {ads.ads.map(ad=><article className="facebook-video-results__ad" key={ad.id}><span className="marketing-home__eyebrow">Anuncio · {ad.status==='ACTIVE'?'Activo':ad.status||'Estado no disponible'}</span><h5>{ad.name}</h5><p><strong>Campaña:</strong> {ad.campaign?.name||'No disponible'}<br/><strong>Conjunto:</strong> {ad.adset?.name||'No disponible'}</p>
   <p className="facebook-video-results__note">{ad.metrics?.since&&ad.metrics?.until?formatDate(ad.metrics.since+'T12:00:00')+' al '+formatDate(ad.metrics.until+'T12:00:00'):ads.period}</p>
   <dl>{[['Importe gastado',money(ad.metrics?.spend)],['Alcance pagado',number(ad.metrics?.reach)],['Impresiones',number(ad.metrics?.impressions)],['Clics · todos',number(ad.metrics?.clicks)],['Clics en enlace',number(ad.metrics?.linkClicks)]].map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
   <p className="facebook-video-results__note">Resultados del anuncio completo; en anuncios con varios recursos no se atribuyen exclusivamente a este video.</p></article>)}
  </section><p className="facebook-video-results__note">Los alcances no se suman: una misma persona puede ver varios anuncios. “No disponible” significa que Meta no proporcionó ese dato.</p>
 </div>;
}
