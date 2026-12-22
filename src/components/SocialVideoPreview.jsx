import {useState} from 'react';
import {ExternalLink,Play} from 'lucide-react';

export default function SocialVideoPreview({id,provider='tiktok',url,cover,source}){
  const [playing,setPlaying]=useState(false),[failed,setFailed]=useState(false);
  const valid=/^\d{1,30}$/.test(String(id||''));
  return <div className="social-video-preview">
    <div className="social-video-preview__screen">
      {playing&&!failed ? source ? <video controls playsInline autoPlay preload="metadata" poster={cover||undefined} onError={()=>setFailed(true)} src={source}/> : valid&&<iframe title={`Video de ${provider==='tiktok'?'TikTok':'Facebook'}`} src={provider==='tiktok'?`https://www.tiktok.com/player/v1/${id}?autoplay=1&muted=1&controls=1&description=0&music_info=0&rel=0`:`https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(url)}&show_text=false&autoplay=true`} allow="autoplay; fullscreen; encrypted-media; picture-in-picture; web-share" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" onError={()=>setFailed(true)}/> : <button type="button" className="social-video-preview__play" onClick={()=>{setPlaying(true);setFailed(false);}} aria-label="Reproducir publicación">{cover&&<img src={cover} alt="Portada de la publicación"/>}<span><Play size={24}/>Reproducir</span></button>}
    </div>
    {url&&<a className="button button--primary" href={url} target="_blank" rel="noopener noreferrer"><ExternalLink size={16}/>Abrir video en {provider==='tiktok'?'TikTok':'Facebook'}</a>}
    <p className="social-video-preview__note">{failed?'No se pudo reproducir aquí. Abre el video original con el botón de arriba.':provider==='tiktok'?'Si TikTok muestra «Ver ahora» o restringe la reproducción, abre el video original. La reproducción dentro de esta página depende de TikTok.':'La reproducción depende de los permisos y la disponibilidad del video en Facebook.'}</p>
  </div>;
}
