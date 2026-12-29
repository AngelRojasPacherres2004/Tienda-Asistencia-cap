import {Folder,Layers,Video,ChevronRight} from 'lucide-react';
import {apiUrl} from '../lib/api';
import {reportPerformance} from '../../shared/tiktok-ads-report.js';

const levels={campaigns:['Campaña',Folder],adgroups:['Grupo de anuncios',Layers],ads:['Anuncio',Video]};
export default function TikTokReportTable({rows,level,summary,count,money,number,statusLabel,onEnter,onDetail}){
  const [label,Icon]=levels[level];
  const columns=[['spend','Gasto',money],['cpc','CPC (destino)',money],['cpm','CPM',money],['impressions','Impresiones',number],['clicks','Clics de destino',number],['reach','Alcance',number]];
  const values=metrics=>({...metrics,...reportPerformance(metrics)});
  const totals=values(summary);
  return <div className="tiktok-ads__table tiktok-report__table tiktok-report__manager">
    <table aria-label={`Listado de ${label.toLowerCase()}`}>
      <thead><tr><th>Nombre</th><th>Estado al exportar</th>{level==='adgroups'&&<th>ID del grupo de anuncios</th>}{level==='ads'&&<><th>ID del grupo de anuncios</th><th>Nombre del grupo de anuncios</th></>}{level!=='campaigns'&&<th>Campaña</th>}{columns.map(([key,title])=><th key={key}>{title}</th>)}<th>Detalle</th></tr></thead>
      <tbody>{rows.map(row=>{
        const metrics=values(row.metrics);
        const videoId=row.videoUrl?.match(/\/video\/(\d+)/)?.[1];
        return <tr key={row.id}>
          <td><div className="tiktok-report__entity"><button type="button" className="tiktok-report__entity-open" aria-label={`${row.derived?'Abrir':'Ver detalle de'} ${row.name}`} onClick={()=>row.derived?onEnter(row):onDetail(row)}><ChevronRight size={16}/></button>{level==='ads'&&videoId?<img className="tiktok-report__entity-cover" src={apiUrl(`/marketing/tiktok-cover?id=${videoId}`)} alt="" loading="lazy" onError={event=>{event.currentTarget.style.visibility='hidden';}}/>:<Icon size={20} aria-hidden="true"/>}<div><button type="button" className="tiktok-report__entity-name" onClick={()=>row.derived?onEnter(row):onDetail(row)}>{row.name}</button>{!row.id.startsWith('unassigned')&&<small>ID: {row.id}</small>}{row.derived&&<small>{row.adCount} anuncios{level==='campaigns'?` · ${row.groupCount} grupos`:''}</small>}</div></div></td>
          <td><span className={`tiktok-report__state ${row.active===true?'is-active':row.active===false?'is-inactive':''}`}>{statusLabel(row)}</span>{row.delivery&&<small>{row.delivery}</small>}</td>
          {level==='adgroups'&&<td>{row.adgroupId||'No informado'}</td>}
          {level==='ads'&&<><td>{row.adgroupId||'No informado'}</td><td>{row.adgroupName||'Sin grupo informado'}</td></>}
          {level!=='campaigns'&&<td>{row.campaignName||'Sin campaña informada'}</td>}
          {columns.map(([key,,format])=><td key={key}>{format(metrics[key])}</td>)}
          <td><button type="button" className="button button--ghost" onClick={()=>row.derived?onEnter(row):onDetail(row)}>{row.derived?(level==='campaigns'?'Ver grupos':'Ver anuncios'):'Video y detalle'}</button></td>
        </tr>;
      })}</tbody>
      <tfoot><tr><th scope="row">Total: {number(count)} {count===1?label.toLowerCase():({campaigns:'campañas',adgroups:'grupos de anuncios',ads:'anuncios'})[level]}</th><td>Todos los registros filtrados</td>{level==='adgroups'&&<td/>}{level==='ads'&&<><td/><td/></>}{level!=='campaigns'&&<td/>}{columns.map(([key,,format])=><td key={key}>{key==='reach'?'—':format(totals[key])}</td>)}<td/></tr></tfoot>
    </table>
  </div>;
}
