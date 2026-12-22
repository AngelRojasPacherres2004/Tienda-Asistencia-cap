export async function fetchFacebookFollowerHistory(meta, year, request = fetch, now = new Date()) {
  const currentYear = Number(now.toLocaleDateString('en-CA',{timeZone:'America/Lima',year:'numeric'}));
  if (!/^\d{4}$/.test(String(year)) || Number(year)<2000 || Number(year)>currentYear) throw Object.assign(new Error('Selecciona un año válido.'),{status:400});
  if(!meta.token || !/^\d+$/.test(meta.pageId||'')) throw Object.assign(new Error('Falta configurar la conexión con Meta.'),{status:503});
  const authUrl=new URL(`https://graph.facebook.com/v26.0/${meta.pageId}`);authUrl.searchParams.set('fields','id,access_token');
  const authResponse=await request(authUrl,{headers:{Authorization:`Bearer ${meta.token}`},signal:AbortSignal.timeout(10000)});
  const auth=await authResponse.json().catch(()=>({}));
  if(!authResponse.ok||auth.error)throw Object.assign(new Error(auth.error?.code===190?'El token de Meta venció. Actualízalo en Ajustes para consultar el historial.':'Meta no permitió autorizar la lectura del historial de la página.'),{status:502});
  if(String(auth.id)!==String(meta.pageId))throw Object.assign(new Error('La página del historial no coincide con la configurada.'),{status:502});
  const pageToken=auth.access_token||meta.token;
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
  const months=[];
  for(let m=1;m<=12;m++) {
    const since=`${year}-${String(m).padStart(2,'0')}-01`;
    if(since>today)break;
    const until=new Date(Date.UTC(Number(year),m,1)).toISOString().slice(0,10);
    const url=new URL(`https://graph.facebook.com/v26.0/${meta.pageId}/insights`);
    Object.entries({metric:'page_follows',period:'day',since,until:until>today?today:until}).forEach(([k,v])=>url.searchParams.set(k,v));
    const response=await request(url,{headers:{Authorization:`Bearer ${pageToken}`},signal:AbortSignal.timeout(10000)});
    const body=await response.json().catch(()=>({}));
    if(!response.ok || body.error)throw Object.assign(new Error(body.error?.code===190?'El token de Meta venció. Actualízalo en Ajustes para consultar el historial.':'Meta no permitió consultar el historial. Revisa el permiso read_insights y el acceso a la página.'),{status:502});
    const values=(body.data||[]).find(x=>x.name==='page_follows')?.values||[];
    // Meta end_time marks the next day: associate the value with the day closed.
    const observations=values.filter(x=>Number.isFinite(Date.parse(x.end_time))).map(x=>({date:new Date(Date.parse(x.end_time)-86400000).toISOString().slice(0,10),followers:x.value})).filter(x=>x.date.startsWith(since.slice(0,7))&&x.date<=today&&Number.isSafeInteger(x.followers)&&x.followers>=0).sort((a,b)=>a.date.localeCompare(b.date));
    const last=observations.at(-1);months.push({month:since.slice(0,7),followers:last?.followers??null,date:last?.date??null});
  }
  return {year:Number(year),months};
}
