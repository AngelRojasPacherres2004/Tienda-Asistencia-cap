import { useCallback, useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { api, formatDateTime, todayISO } from "../lib/api";
import { Field, Modal, Notice, PageHeader, Pagination } from "../components/UI";
import { observationTypes, securityAreas, securityLocalDateTime, securityMovements } from "../../shared/security-logs";
import "./security-logs.css";

const sections = {
  personal: { title: "Control de personal", action: "Registrar movimiento", columns: ["Fecha y hora", "Movimiento", "Nombre del trabajador", "Cargo"] },
  observaciones: { title: "Observaciones de tienda", action: "Nueva observación", columns: ["Fecha y hora", "Tipo", "Área", "Observación"] },
  transporte: { title: "Registro y control de transporte", action: "Registrar transporte", columns: ["Fecha y hora", "Movimiento", "Transportista", "Bultos", "Placa"] },
};
const blank = () => ({ movimiento: "ingreso", nombre_trabajador: "", cargo: "", tipo: "requerimiento", area: "piso_venta", observacion: "", nombre_transportista: "", bultos: "", placa: "", fecha: securityLocalDateTime() });
const pageSize = 15;
const entries = values => Object.entries(values).map(([value, label]) => <option key={value} value={value}>{label}</option>);

export default function SecurityLogs({ kind }) {
  const config = sections[kind];
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [clock, setClock] = useState(securityLocalDateTime);
  const [from, setFrom] = useState(() => `${todayISO().slice(0, 7)}-01`);
  const [to, setTo] = useState(todayISO);
  const [search, setSearch] = useState("");
  const [type, setType] = useState("");
  const [page, setPage] = useState(1);
  const formOpen = Boolean(form);
  const load = useCallback(async signal => {
    setLoading(true);
    try { const data = await api(`/seguridad/${kind}?${new URLSearchParams({ desde: from, hasta: to })}`, { signal, cache: "no-store" }); if (!signal?.aborted) { setRows(data); setNotice(null); } }
    catch (exception) { if (!signal?.aborted) { setRows([]); setNotice({ type: "error", text: exception.message }); } }
    finally { if (!signal?.aborted) setLoading(false); }
  }, [kind, from, to]);
  useEffect(() => { const controller = new AbortController(); load(controller.signal); return () => controller.abort(); }, [load]);
  useEffect(() => { setPage(1); }, [from, to, search, type]);
  useEffect(() => {
    if (!formOpen || kind !== "personal") return undefined;
    setClock(securityLocalDateTime());
    const timer = window.setInterval(() => setClock(securityLocalDateTime()), 1000);
    return () => window.clearInterval(timer);
  }, [formOpen, kind]);
  const set = (key, value) => setForm(current => ({ ...current, [key]: value }));
  const filtered = rows.filter(row => (!type || (kind === "observaciones" ? row.tipo : row.movimiento) === type) && (!search.trim() || [row.nombre_trabajador, row.cargo, row.nombre_transportista, row.placa, row.observacion, securityAreas[row.area]].filter(Boolean).join(" ").toLocaleLowerCase("es").includes(search.trim().toLocaleLowerCase("es"))));
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const visible = filtered.slice((Math.min(page, pages) - 1) * pageSize, Math.min(page, pages) * pageSize);
  const save = async event => {
    event.preventDefault(); if (savingRef.current) return;
    savingRef.current = true; setSaving(true); setError("");
    try {
      const payload = kind === "personal" ? { movimiento: form.movimiento, nombre_trabajador: form.nombre_trabajador, cargo: form.cargo }
        : kind === "observaciones" ? { tipo: form.tipo, area: form.area, observacion: form.observacion, fecha: `${form.fecha}:00-05:00` }
          : { movimiento: form.movimiento, nombre_transportista: form.nombre_transportista, bultos: form.bultos, placa: form.placa, fecha: `${form.fecha}:00-05:00` };
      const saved = await api(`/seguridad/${kind}`, { method: "POST", body: payload });
      setForm(null); setPage(1); setSearch(""); setType("");
      const savedDate = securityLocalDateTime(saved.fecha).slice(0, 10);
      if (savedDate < from || savedDate > to) { setFrom(savedDate); setTo(savedDate); } else await load();
      setNotice({ type: "success", text: "Registro guardado." });
    } catch (exception) { setError(exception.message); }
    finally { savingRef.current = false; setSaving(false); }
  };
  return <>
    <PageHeader eyebrow="Seguridad" title={config.title} action={<button className="button button--primary" onClick={() => { setForm(blank()); setError(""); }}><Plus size={16}/>{config.action}</button>}/>
    {notice && <Notice type={notice.type} onClose={() => setNotice(null)}>{notice.text}</Notice>}
    <section className="panel security-logs">
      <div className="security-logs__filters">
        <Field label="Desde"><input aria-label="Desde" type="date" required max={to} value={from} onChange={e => setFrom(e.target.value)}/></Field>
        <Field label="Hasta"><input aria-label="Hasta" type="date" required min={from} max={todayISO()} value={to} onChange={e => setTo(e.target.value)}/></Field>
        <Field label={kind === "observaciones" ? "Tipo" : "Movimiento"}><select aria-label="Filtrar registros por tipo" value={type} onChange={e => setType(e.target.value)}><option value="">Todos</option>{entries(kind === "observaciones" ? observationTypes : securityMovements)}</select></Field>
        <Field label="Buscar"><input aria-label="Buscar registros" type="search" value={search} onChange={e => setSearch(e.target.value)}/></Field>
      </div>
      {loading ? <p role="status">Cargando registros…</p> : <>
        <div className="security-logs__table"><table><thead><tr>{config.columns.map(label => <th key={label}>{label}</th>)}</tr></thead><tbody>{visible.map(row => <tr key={row.id}>
          <td>{formatDateTime(row.fecha)}</td>
          {kind === "observaciones" ? <><td>{observationTypes[row.tipo]}</td><td>{securityAreas[row.area]}</td><td className="security-logs__observation">{row.observacion}</td></> : <><td>{securityMovements[row.movimiento]}{kind === "transporte" ? " de mercadería" : ""}</td><td>{row.nombre_trabajador || row.nombre_transportista}</td>{kind === "personal" && <td>{row.cargo || "Sin registrar"}</td>}{kind === "transporte" && <><td>{row.bultos}</td><td>{row.placa}</td></>}</>}
        </tr>)}</tbody></table></div>
        {!filtered.length && <p className="security-logs__empty">Sin registros.</p>}
        {pages > 1 && <Pagination page={Math.min(page, pages)} pages={pages} onChange={setPage}/>}
      </>}
    </section>
    <Modal open={Boolean(form)} title={config.action} wide={kind === "observaciones"} onClose={() => { if (!savingRef.current) setForm(null); }}>
      {form && <form className="form-grid" onSubmit={save}>
        {error && <div className="span-2"><Notice type="error">{error}</Notice></div>}
        {kind === "personal" ? <>
          <Field label="Movimiento"><select aria-label="Movimiento del trabajador" value={form.movimiento} onChange={e => set("movimiento", e.target.value)}>{entries(securityMovements)}</select></Field>
          <Field label="Fecha y hora automáticas"><input readOnly aria-label="Fecha y hora automáticas" value={`${clock.slice(0, 10)} ${clock.slice(11)}`}/></Field>
          <Field label="Nombre del trabajador" className="span-2"><input aria-label="Nombre del trabajador" required maxLength={200} value={form.nombre_trabajador} onChange={e => set("nombre_trabajador", e.target.value)}/></Field>
          <Field label="Cargo" className="span-2"><input aria-label="Cargo" required maxLength={200} value={form.cargo} onChange={e => set("cargo", e.target.value)}/></Field>
        </> : <>
          <Field label={kind === "observaciones" ? "Tipo" : "Movimiento"}><select aria-label="Tipo de registro" value={kind === "observaciones" ? form.tipo : form.movimiento} onChange={e => set(kind === "observaciones" ? "tipo" : "movimiento", e.target.value)}>{kind === "observaciones" ? entries(observationTypes) : Object.entries(securityMovements).map(([value, label]) => <option key={value} value={value}>{label} de mercadería</option>)}</select></Field>
          <Field label="Fecha y hora"><input aria-label="Fecha y hora" required type="datetime-local" max={securityLocalDateTime()} value={form.fecha} onChange={e => set("fecha", e.target.value)}/></Field>
          {kind === "observaciones" ? <>
            <Field label="Área o ubicación" className="span-2"><select aria-label="Área o ubicación" value={form.area} onChange={e => set("area", e.target.value)}>{entries(securityAreas)}</select></Field>
            <Field label="Observación" className="span-2"><textarea aria-label="Observación" required rows={5} maxLength={5000} value={form.observacion} onChange={e => set("observacion", e.target.value)}/></Field>
          </> : <>
            <Field label="Nombre del transportista" className="span-2"><input aria-label="Nombre del transportista" required maxLength={200} value={form.nombre_transportista} onChange={e => set("nombre_transportista", e.target.value)}/></Field>
            <Field label="Bultos"><input aria-label="Bultos" required type="number" min={1} max={1000000} step={1} value={form.bultos} onChange={e => set("bultos", e.target.value)}/></Field>
            <Field label="Placa"><input aria-label="Placa" required maxLength={15} pattern="[A-Za-z0-9\-]{3,15}" value={form.placa} onChange={e => set("placa", e.target.value.toUpperCase())}/></Field>
          </>}
        </>}
        <div className="form-actions span-2"><button type="button" className="button button--ghost" disabled={saving} onClick={() => setForm(null)}>Cancelar</button><button className="button button--primary" disabled={saving}>{saving ? "Guardando…" : "Guardar"}</button></div>
      </form>}
    </Modal>
  </>;
}
