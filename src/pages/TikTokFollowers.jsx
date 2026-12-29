import SocialVideoPreview from '../components/SocialVideoPreview';
import TikTokAds from './TikTokAds';
import {useCallback,useEffect,useRef,useState} from 'react';
import {RefreshCw,Users,Heart,Video,UserPlus} from 'lucide-react';
import {api,formatDate} from '../lib/api';
import {Modal,Notice} from '../components/UI';
import './tiktok-followers.css';
const number=value=>value==null?'—':Number(value).toLocaleString('es-PE');
const metrics=[['followers','Seguidores',Users],['likes','Me gusta de la cuenta',Heart],['videos','Videos',Video],['following','Siguiendo',UserPlus]];
const VIDEO_PAGE_SIZE=10;

export default function TikTokFollowers(){
  const [data,setData]=useState(null),[loading,setLoading]=useState(false),[error,setError]=useState(''),[detail,setDetail]=useState(null);
  const [page,setPage]=useState(1);
  const generation=useRef(0);
  const load=useCallback(async(cursor=null)=>{
    const id=++generation.current;
    setLoading(true);setError('');
    if(!cursor)setDetail(null);
    try{
      const result=await api(`/marketing/tiktok-insights${cursor?`?cursor=${encodeURIComponent(cursor)}`:''}`,{cacheTtlMs:0});
      if(id!==generation.current)return;
      setData(current=>({...result,videos:cursor&&current?.profile.id===result.profile.id?
        [...new Map([...current.videos,...result.videos].map(video=>[video.id,video])).values()]:result.videos}));
      if(!cursor)setPage(1);
      return result;
    }catch(e){if(id===generation.current)setError(e.message||'No se pudo consultar TikTok.');}
    finally{if(id===generation.current)setLoading(false);}
  },[]);
  useEffect(()=>{load();return()=>{generation.current+=1;};},[load]);
  const currentPage=Math.min(page,Math.max(1,Math.ceil((data?.videos.length||0)/VIDEO_PAGE_SIZE)));
  const pageStart=(currentPage-1)*VIDEO_PAGE_SIZE;
  const visibleVideos=data?.videos.slice(pageStart,pageStart+VIDEO_PAGE_SIZE)||[];
  const hasLoadedNext=currentPage*VIDEO_PAGE_SIZE<(data?.videos.length||0);
  const nextPage=async()=>{
    setDetail(null);
    if(hasLoadedNext){setPage(currentPage+1);return;}
    if(!data?.nextCursor)return;
    const result=await load(data.nextCursor);
    if(result&&!result.videoError){
      if(result.profile.id!==data.profile.id){setPage(1);return;}
      const total=new Set([...data.videos,...result.videos].map(video=>video.id)).size;
      if(total>currentPage*VIDEO_PAGE_SIZE)setPage(currentPage+1);
    }
  };
  return <section className="panel tiktok-followers" aria-label="Datos de TikTok">
    <header className="tiktok-followers__header"><div><span className="marketing-home__eyebrow">TikTok · Datos de la cuenta</span><h2>{data?.profile.name||'TikTok'}</h2><p>Estadísticas consultadas directamente en TikTok.</p></div><button type="button" className="button button--ghost" disabled={loading} onClick={()=>load()}><RefreshCw size={16}/>{loading?'Consultando…':'Actualizar TikTok'}</button></header>
    {error&&<Notice type="error">{error}{data?' Se muestran los datos de la última consulta correcta.':''}</Notice>}
    <div className="tiktok-followers__metrics">{metrics.map(([key,label,Icon])=><div key={key}><Icon size={20} aria-hidden="true"/><span>{label}</span><strong>{!data&&loading?'…':number(data?.profile[key])}</strong></div>)}</div>
    {data&&<p className="tiktok-followers__updated">Última consulta: {formatDate(data.fetchedAt,{hour:'2-digit',minute:'2-digit'})} · Fuente: {data.source}</p>}
    <TikTokAds/>
    <div className="tiktok-followers__videos-heading"><h3>Videos públicos</h3><p>Más recientes primero. Las métricas de cada video son acumuladas desde su publicación.</p></div>
    {data?.videoError&&<Notice type="error">{data.videoError}</Notice>}
    {!!data?.videos.length&&<><div className="tiktok-followers__table-wrap"><table><thead><tr><th>Video</th><th>Publicado</th><th>Reproducciones</th><th>Me gusta</th><th>Comentarios</th><th>Compartidos</th><th>Detalle</th></tr></thead><tbody>{visibleVideos.map(video=><tr key={video.id}><td data-label="Video"><div className="tiktok-followers__video">{video.cover?<img src={video.cover} loading="lazy" alt="" referrerPolicy="no-referrer" onError={event=>{event.currentTarget.style.display='none';}}/>:<Video size={24} aria-hidden="true"/>}<span>{video.title||'Video sin título'}</span></div></td><td data-label="Publicado">{video.publishedAt?formatDate(video.publishedAt):'—'}</td><td data-label="Reproducciones">{number(video.views)}</td><td data-label="Me gusta">{number(video.likes)}</td><td data-label="Comentarios">{number(video.comments)}</td><td data-label="Compartidos">{number(video.shares)}</td><td data-label="Detalle"><button className="button button--ghost" type="button" onClick={()=>setDetail(video)}>Ver detalle</button></td></tr>)}</tbody></table></div><div className="tiktok-followers__pagination"><span aria-live="polite">Página {currentPage} · Videos {number(pageStart+1)}–{number(pageStart+visibleVideos.length)} de {number(data.videos.length)}{data.nextCursor?'+':''}</span><nav aria-label="Paginación de videos públicos"><button type="button" className="button button--ghost" disabled={loading||currentPage===1} onClick={()=>{setPage(currentPage-1);setDetail(null);}}>Anterior</button><button type="button" className="button button--ghost" disabled={loading||(!hasLoadedNext&&!data.nextCursor)} onClick={nextPage}>{loading?'Cargando…':'Siguiente'}</button></nav></div></>}
    {data&&!data.videoError&&!data.videos.length&&<p className="tiktok-followers__empty">TikTok no devolvió videos públicos para esta consulta.</p>}
    <Modal open={Boolean(detail)} onClose={()=>setDetail(null)} title="Publicación de TikTok" extraWide className="social-detail-modal"><div className="tiktok-followers__detail">
      {detail&&<SocialVideoPreview key={detail.id} id={detail.id} cover={detail.cover} url={detail.url}/>}
      <div className="social-detail-copy"><span className="marketing-home__eyebrow">TikTok · Publicación</span><h3>{detail?.title?.split('\n')[0]||'Video de TikTok'}</h3><p className="social-detail-date">{detail?.publishedAt?formatDate(detail.publishedAt,{hour:'2-digit',minute:'2-digit'}):'Fecha no disponible'}</p><dl>{[['Reproducciones',detail?.views],['Me gusta',detail?.likes],['Comentarios',detail?.comments],['Compartidos',detail?.shares]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{number(value)}</dd></div>)}</dl><details className="social-detail-description"><summary>Descripción completa</summary><p>{detail?.title||'Sin descripción'}</p></details></div>
    </div></Modal>
  </section>;
}
