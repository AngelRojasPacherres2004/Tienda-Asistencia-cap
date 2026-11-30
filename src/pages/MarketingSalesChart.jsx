import { useEffect, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Field, Notice } from "../components/UI";
import { api, formatDate } from "../lib/api";
import "./marketing-sales-chart.css";

const money = value => value == null ? "—" : Number(value).toLocaleString("es-PE", { style: "currency", currency: "PEN" });
const date = value => formatDate(value, { day: "2-digit", month: "short" });

function SalesTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return <div className="marketing-sales__tooltip"><strong>{formatDate(row.date)}</strong><p>{money(row.sales)}</p></div>;
}

export default function MarketingSalesChart({ stores }) {
  const [form, setForm] = useState({ desde: "", hasta: "", rubro: "", marca: "", tienda_id: "" });
  const [query, setQuery] = useState({});
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError("");
    api(`/marketing/sales?${new URLSearchParams(query)}`, { signal: controller.signal, cache: "no-store" })
      .then(value => {
        if (controller.signal.aborted) return;
        setResult(value);
        setForm(current => ({ ...current, desde: current.desde || value.period.start, hasta: current.hasta || value.period.end }));
      })
      .catch(exception => { if (!controller.signal.aborted) { setError(exception.message); setResult(null); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [query, refresh]);
  const set = (key, value) => setForm(current => ({ ...current, [key]: value, ...(key === "rubro" ? { marca: "" } : {}) }));
  const brands = form.rubro ? result?.brandsByCategory?.[form.rubro] || [] : result?.brands || [];
  const summary = result?.summary;
  return <section className="panel marketing-sales" aria-label="Evolución de ventas" aria-busy={loading}>
    <header className="marketing-home__panel-header"><h2>Evolución de ventas</h2>{result && <small>Datos hasta el {formatDate(result.cutoff)}</small>}</header>
    <form className="marketing-sales__filters" onSubmit={event => { event.preventDefault(); setQuery({ ...form }); setRefresh(value => value + 1); }}>
      <Field label="Desde"><input aria-label="Desde" required type="date" min={result?.earliest} max={form.hasta || result?.cutoff} value={form.desde} onChange={e => set("desde", e.target.value)} /></Field>
      <Field label="Hasta"><input aria-label="Hasta" required type="date" min={form.desde || result?.earliest} max={result?.cutoff} value={form.hasta} onChange={e => set("hasta", e.target.value)} /></Field>
      <Field label="Rubro"><select aria-label="Rubro" value={form.rubro} onChange={e => set("rubro", e.target.value)}><option value="">Todos los rubros</option>{(result?.categories || []).map(value => <option key={value} value={value}>{value}</option>)}</select></Field>
      <Field label="Marca"><select aria-label="Marca" value={form.marca} onChange={e => set("marca", e.target.value)}><option value="">Todas las marcas</option>{brands.map(value => <option key={value} value={value}>{value}</option>)}</select></Field>
      <Field label="Tienda"><select aria-label="Tienda" value={form.tienda_id} onChange={e => set("tienda_id", e.target.value)}><option value="">Todas mis tiendas</option>{stores.filter(store => (result?.mappedStoreIds || []).includes(store.id)).map(store => <option key={store.id} value={store.id}>{store.nombre}</option>)}</select></Field>
      <button className="button button--primary" disabled={loading}>{loading ? "Consultando…" : "Aplicar filtros"}</button>
    </form>
    {error && <Notice type="error">{error}<button className="button button--ghost button--small" onClick={() => setRefresh(value => value + 1)}>Reintentar</button></Notice>}
    {loading && <p role="status">Consultando ventas publicadas…</p>}
    {!loading && result && <>
      {result.incomplete && <p role="status">Hay fechas sin datos publicados.</p>}
      <div className="marketing-sales__chart" role="img" aria-label={`Ventas diarias del ${result.period.start} al ${result.period.end}, en soles.`}>
        <ResponsiveContainer width="100%" height="100%"><LineChart data={result.series} margin={{ top: 12, right: 16, bottom: 12, left: 12 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="date" tickFormatter={date} minTickGap={32}/><YAxis width={66} domain={["auto", "auto"]} tickFormatter={value => new Intl.NumberFormat("es-PE", { notation: "compact", maximumFractionDigits: 1 }).format(value)}/>
          <Tooltip content={<SalesTooltip/>}/>
          <Line type="linear" dataKey="sales" name="Ventas (S/)" stroke="#245b91" strokeWidth={3} dot={false} connectNulls={false} isAnimationActive={false}/>
        </LineChart></ResponsiveContainer>
      </div>
      {summary.sales === 0 && <p>No se registran ventas netas para esta selección.</p>}
    </>}
  </section>;
}
