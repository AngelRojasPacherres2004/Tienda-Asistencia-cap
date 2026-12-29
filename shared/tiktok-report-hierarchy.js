import {reportMetrics} from './tiktok-ads-report.js';

export function applyTikTokHierarchy(report,catalog){
  if(!catalog)return report;
  if(catalog.accountId!==report.accountId)throw new Error('La jerarquía no pertenece a la cuenta del reporte.');
  return {...report,rows:report.rows.map(row=>{
    const parent=catalog.ads?.[row.id]||catalog.groups?.[row.adgroupId];
    if(!parent)return row;
    if(!/^\d{1,30}$/.test(parent.campaignId||'')||!/^\d{1,30}$/.test(parent.adgroupId||''))throw new Error('La jerarquía contiene identificadores inválidos.');
    if(row.campaignId&&row.campaignId!==parent.campaignId||row.adgroupId&&row.adgroupId!==parent.adgroupId)throw new Error(`El anuncio ${row.id} tiene una relación de campaña o grupo contradictoria.`);
    return {...row,campaignId:parent.campaignId,campaignName:row.campaignName||parent.campaignName,
      adgroupId:parent.adgroupId,adgroupName:row.adgroupName||parent.adgroupName};
  })};
}

export function tikTokHierarchyRows(rows,level,selection={}){
  const campaignKey=row=>row.campaignId||'unassigned-campaign';
  const groupKey=row=>row.adgroupId||`unassigned-group:${row.id}`;
  const selected=rows.filter(row=>(!selection.campaignId||campaignKey(row)===selection.campaignId)
    &&(!selection.adgroupId||groupKey(row)===selection.adgroupId));
  if(level==='ads')return selected;
  const groups=new Map();
  for(const row of selected){
    const id=level==='campaigns'?campaignKey(row):groupKey(row);
    if(!groups.has(id))groups.set(id,[]);
    groups.get(id).push(row);
  }
  return [...groups].map(([id,children])=>{
    const first=children[0];
    const active=children.some(row=>row.active===true)?true:children.every(row=>row.active===false)?false:null;
    return {id,name:level==='campaigns'?(first.campaignName||first.campaignId||'Sin campaña informada'):
      (first.adgroupName||first.adgroupId||'Sin grupo informado'),campaignId:first.campaignId,campaignName:first.campaignName,
      adgroupId:level==='adgroups'?first.adgroupId:null,adgroupName:level==='adgroups'?first.adgroupName:null,
      active,status:active===true?'Contiene anuncios activos':active===false?'Todos los anuncios inactivos':'Estado no informado',
      metrics:{...reportMetrics(children),reach:null},adCount:children.length,groupCount:new Set(children.map(groupKey)).size,
      videoUrl:null,videoUrls:[],derived:true};
  });
}
