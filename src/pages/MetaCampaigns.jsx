import { useEffect, useRef, useState } from "react";
import { api, formatDate } from "../lib/api";
import "./meta-campaigns.css";

const states = { ACTIVE: "Activa", PAUSED: "Pausada", ARCHIVED: "Archivada", DELETED: "Eliminada", IN_PROCESS: "En proceso", WITH_ISSUES: "Con incidencias" };
const objectives = { OUTCOME_AWARENESS: "Reconocimiento", OUTCOME_TRAFFIC: "Tráfico", OUTCOME_ENGAGEMENT: "Interacción", OUTCOME_LEADS: "Clientes potenciales", OUTCOME_SALES: "Ventas", OUTCOME_APP_PROMOTION: "Promoción de app" };
const number = value => value == null ? "—" : new Intl.NumberFormat("es-PE", { maximumFractionDigits: 2 }).format(value);

export default function MetaCampaigns() {
  const [period, setPeriod] = useState("last_30d"), [data, setData] = useState(null), [loading, setLoading] = useState(false), [error, setError] = useState(""), [search, setSearch] = useState(""), [status, setStatus] = useState("all"), [refresh, setRefresh] = useState(0);
  const generation = useRef(0);
  useEffect(() => {
    const id = ++generation.current;
    setData(null); setLoading(true); setError("");
    api(`/marketing/meta-campaigns?period=${period}`).then(result => { if (id === generation.current) setData(result); }).catch(e => { if (id === generation.current) setError(e.message); }).finally(() => { if (id === generation.current) setLoading(false); });
    return () => { generation.current = id + 1; };
  }, [period, refresh]);
  const more = async () => {
    const id = generation.current;
    setLoading(true); setError("");
    try {
      const result = await api(`/marketing/meta-campaigns?period=${period}&after=${encodeURIComponent(data.nextCursor)}`);
      if (id === generation.current) setData(current => ({ ...current, campaigns: [...new Map([...current.campaigns, ...result.campaigns].map(row => [row.id, row])).values()], nextCursor: result.nextCursor }));
    } catch (e) { if (id === generation.current) setError(e.message); }
    finally { if (id === generation.current) setLoading(false); }
  };
  const money = value => value == null || !data?.account.currency ? "—" : new Intl.NumberFormat("es-PE", { style: "currency", currency: data.account.currency }).format(value);
  const rows = (data?.campaigns || []).filter(row => (status === "all" || row.status === status) && row.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
  return <section className="panel meta-campaigns" aria-label="Campañas de Meta Ads">
    <header><div><span className="marketing-home__eyebrow">Meta Ads · Consulta</span><h2>Campañas y rendimiento</h2><p>{data?.account.name || "Cuenta publicitaria"}{data?.range ? ` · ${formatDate(data.range.since)} al ${formatDate(data.range.until)}` : ""}</p></div><button type="button" className="button button--ghost" disabled={loading} onClick={() => setRefresh(value => value + 1)}>Actualizar campañas</button></header>
    <div className="meta-campaigns__filters"><label>Período<select value={period} onChange={e => setPeriod(e.target.value)}><option value="last_7d">Últimos 7 días</option><option value="last_30d">Últimos 30 días</option><option value="this_month">Este mes</option><option value="last_month">Mes anterior</option></select></label><label>Buscar campaña<input value={search} onChange={e => setSearch(e.target.value)} placeholder="Nombre de la campaña" /></label><label>Estado<select value={status} onChange={e => setStatus(e.target.value)}><option value="all">Todos</option>{Object.entries(states).map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></label></div>
    {error && <p role="alert">{error}</p>}
    {loading && <p role="status">Consultando campañas de Meta…</p>}
    {data && <><div className="meta-campaigns__metrics">{[["Gasto", money(data.summary?.spend)], ["Alcance", number(data.summary?.reach)], ["Impresiones", number(data.summary?.impressions)], ["Clics", number(data.summary?.clicks)], ["CTR", data.summary?.ctr == null ? "—" : `${number(data.summary.ctr)} %`], ["Costo por clic", money(data.summary?.cpc)]].map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div><p className="meta-campaigns__note">Totales de la cuenta para el período seleccionado. El alcance corresponde a personas únicas según Meta; los clics incluyen todos los clics del anuncio. Zona horaria: {data.account.timezone}. Moneda: {data.account.currency}.</p>
    <div className="meta-campaigns__table" tabIndex="0" aria-label="Desliza para ver las métricas de campañas"><table><thead><tr>{["Campaña", "Estado actual", "Objetivo", "Gasto", "Alcance", "Impresiones", "Clics", "CTR", "Costo por clic"].map(label => <th key={label}>{label}</th>)}</tr></thead><tbody>{rows.map(row => <tr key={row.id}><td><strong>{row.name}</strong><small>{row.start ? `Inicio: ${formatDate(row.start)}` : ""}{row.end ? ` · Fin: ${formatDate(row.end)}` : ""}</small>{!row.metrics && <small>Sin métricas en este período</small>}</td><td><span className="meta-campaigns__state" data-state={row.status}>{states[row.status] || row.status}</span></td><td>{objectives[row.objective] || row.objective || "—"}</td><td>{money(row.metrics?.spend)}</td><td>{number(row.metrics?.reach)}</td><td>{number(row.metrics?.impressions)}</td><td>{number(row.metrics?.clicks)}</td><td>{row.metrics?.ctr == null ? "—" : `${number(row.metrics.ctr)} %`}</td><td>{money(row.metrics?.cpc)}</td></tr>)}</tbody></table></div>
    {!rows.length && <p>No hay campañas que coincidan entre las cargadas.</p>}<footer><span>{rows.length} de {data.campaigns.length} campañas cargadas · Actualizado: {formatDate(data.fetchedAt, { hour: "2-digit", minute: "2-digit" })}</span>{data.nextCursor && <button className="button button--ghost" type="button" disabled={loading} onClick={more}>Cargar más campañas</button>}</footer></>}
  </section>;
}
