import {useCallback,useEffect,useRef,useState} from 'react';
import {Facebook,Instagram,Users,RefreshCw,Music2} from 'lucide-react';
import {api,formatDate} from '../lib/api';
import {Notice} from '../components/UI';
import './social-overview.css';
const networks=[['tiktok','TikTok',Music2],['facebook','Facebook',Facebook],['instagram','Instagram',Instagram]];
const number=v=>v==null?'No disponible':new Intl.NumberFormat('es-PE').format(v);
export default function SocialOverview(){
 const [data,setData]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState('');const generation=useRef(0);
 const load=useCallback(async()=>{const id=++generation.current;setLoading(true);setError('');try{const r=await api('/marketing/social-overview',{cacheTtlMs:0});if(id===generation.current)setData(r);}catch(e){if(id===generation.current)setError(e.message);}finally{if(id===generation.current)setLoading(false);}},[]);
 useEffect(()=>{const requestGeneration=generation;load();return()=>{requestGeneration.current++;};},[load]);
 const valid=networks.map(([id])=>data?.[id]?.followers).filter(v=>Number.isSafeInteger(v)&&v>=0);const total=valid.reduce((a,b)=>a+b,0);const complete=valid.length===3;
 return <section className="panel social-overview" aria-label="Comparativa de redes sociales">
 <header><div><span className="marketing-home__eyebrow">Presencia digital · Datos de las APIs</span><h2>TikTok, Facebook e Instagram</h2><p>Seguidores actuales y datos disponibles de las cuentas conectadas.</p></div><button type="button" className="button button--ghost" disabled={loading} onClick={load}><RefreshCw size={16}/>{loading?'Consultando…':'Actualizar comparativa'}</button></header>
 {error&&<Notice type="error">{error}{data?' Se conserva la última consulta correcta.':''}</Notice>}
 <div className="social-overview__total"><div><Users size={28}/><span>{complete?'Seguidores totales':'Seguidores · subtotal disponible'}</span><strong>{!data&&loading?'…':valid.length?number(total):'No disponible'}</strong></div><p>{valid.length} de 3 redes con datos. La suma cuenta seguidores por cuenta; una persona puede seguir varias redes.</p></div>
 <div className="social-overview__cards">{networks.map(([id,label,Icon])=>{const account=data?.[id],followers=account?.followers;const share=Number.isSafeInteger(followers)&&total>0?followers/total*100:null;return <article key={id} className={'social-overview__card is-'+id}><div className="social-overview__brand"><Icon size={22}/><h3>{label}</h3><span>{account?.error?'Sin datos':account?'API conectada':'Consultando'}</span></div><p className="social-overview__account">{account?.username?'@'+account.username:account?.name||'Cuenta conectada'}</p><strong className="social-overview__count">{!data&&loading?'…':number(followers)}</strong><span>Seguidores</span><div className="social-overview__track" aria-hidden="true"><span style={{width:(share||0)+'%'}}/></div><small>{share==null?'Participación no disponible':share.toLocaleString('es-PE',{maximumFractionDigits:1})+'% del '+(complete?'total':'subtotal disponible')}</small>{account?.error&&<p className="social-overview__error" role="status">{account.error}</p>}</article>;})}</div>
 <div className="social-overview__table"><table><caption>Datos de cuenta · consulta actual</caption><thead><tr><th scope="col">Métrica</th>{networks.map(([,name])=><th scope="col" key={name}>{name}</th>)}</tr></thead><tbody>
 <tr><th scope="row">Seguidores</th>{networks.map(([id])=><td key={id}>{number(data?.[id]?.followers)}</td>)}</tr>
 <tr><th scope="row">Cuentas que sigue</th>{networks.map(([id])=><td key={id}>{id==='facebook'&&data?.facebook?.followingUnavailable?<span title={data.facebook.followingUnavailable}>Restringido por Meta</span>:number(data?.[id]?.following)}</td>)}</tr>
 <tr><th scope="row">Contenido publicado</th><td>{number(data?.tiktok?.videos)}{data?.tiktok?.videos!=null?' videos':''}</td><td>{number(data?.facebook?.posts)}{data?.facebook?.posts!=null?' publicaciones accesibles':''}</td><td>{number(data?.instagram?.posts)}{data?.instagram?.posts!=null?' publicaciones':''}</td></tr>
 <tr><th scope="row">Me gusta recibidos en videos · ver cobertura</th><td>{number(data?.tiktok?.likes)}<small className="social-overview__coverage">Acumulados de la cuenta</small></td><td>{number(data?.facebook?.videoSampleLikes)}{data?.facebook?.videoSampleSize!=null&&<small className="social-overview__coverage">En los {data.facebook.videoSampleSize} últimos videos consultados · muestra parcial</small>}</td><td>No comparable</td></tr>
 <tr><th scope="row">Me gusta de la página</th><td>No aplica</td><td>{number(data?.facebook?.pageLikes)}</td><td>No aplica</td></tr>
 </tbody></table></div>
 <p className="social-overview__note">Facebook muestra el conteo de publicaciones accesibles que devuelve Meta y los Me gusta de una muestra de videos recientes, no un total histórico de videos. Las cuentas seguidas requieren acceso que Meta no concede actualmente. El número de publicaciones de Instagram incluye distintos formatos; TikTok cuenta videos. Los “Me gusta” de una página no equivalen a los “Me gusta” recibidos por videos. No se mezclan ni suman esas métricas.</p>
 <p className="social-overview__note">Alcance, reproducciones, clics e interacciones de campañas se muestran abajo en sus respectivos detalles. Las APIs no proporcionan esos totales con la misma definición para las tres redes; no se presenta una comparación engañosa.</p>
 {data&&<footer>Última consulta: {formatDate(data.fetchedAt,{hour:'2-digit',minute:'2-digit'})} · Fuente: Meta Graph API y TikTok API. Los datos no disponibles no se consideran cero.</footer>}
 </section>;
}
