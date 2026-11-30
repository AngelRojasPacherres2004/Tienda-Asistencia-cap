import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Pencil, Search } from "lucide-react";
import { Field, Modal, Notice } from "../components/UI";
import { api, formatDate, todayISO } from "../lib/api";
import { serviceStatuses, serviceTypes } from "../../shared/marketing-options";
import "./marketing-services.css";

const blankService = () => ({ nombre_razon_social: "", telefono: "", tipo_servicio: "", fecha_inicio: todayISO(), fecha_fin: todayISO(), estado: "pendiente", campana_id: "" });

export default function MarketingServices({ data }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(null);
  const [status, setStatus] = useState("");
  const [type, setType] = useState("");
  const [search, setSearch] = useState("");
  const load = useCallback(async () => {
    setLoading(true);
    try { setRows(await api("/marketing/services")); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load().catch(exception => setNotice({ type: "error", text: exception.message })); }, [load, data]);
  const set = (key, value) => setForm(current => ({ ...current, [key]: value }));
  const campaigns = data.campaigns.filter(row => row.registro_completado);
  const types = useMemo(() => [...new Set(rows.map(row => row.tipo_servicio))].sort((a, b) => a.localeCompare(b, "es")), [rows]);
  const filtered = rows.filter(row => (!status || row.estado === status) && (!type || row.tipo_servicio === type) && (!search.trim() || row.nombre_razon_social.toLocaleLowerCase("es").includes(search.trim().toLocaleLowerCase("es"))));
  const save = async event => {
    event.preventDefault(); setSaving(true); setError("");
    try {
      await api(`/marketing/services${form.id ? `/${form.id}` : ""}`, { method: form.id ? "PUT" : "POST", body: form });
      setForm(null); setNotice({ type: "success", text: "Servicio guardado." });
      try { await load(); } catch (exception) { setNotice({ type: "error", text: `El servicio se guardó, pero no se pudo actualizar la lista: ${exception.message}` }); }
    } catch (exception) { setError(exception.message); }
    finally { setSaving(false); }
  };
  return <div className="marketing-services">
    {notice && <Notice type={notice.type} onClose={() => setNotice(null)}>{notice.text}</Notice>}
    <section className="panel marketing-services__panel">
      <header className="panel__header"><button className="button button--primary" onClick={() => { setForm(blankService()); setError(""); }}><Plus size={16}/>Registrar servicio</button></header>
      <div className="marketing-services__filters">
        <Field label="Buscar proveedor"><div className="marketing-services__search"><Search size={16}/><input type="search" value={search} onChange={e => setSearch(e.target.value)} /></div></Field>
        <Field label="Estado"><select value={status} onChange={e => setStatus(e.target.value)}><option value="">Todos</option>{Object.entries(serviceStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
        <Field label="Tipo de servicio"><select value={type} onChange={e => setType(e.target.value)}><option value="">Todos</option>{types.map(value => <option key={value} value={value}>{value}</option>)}</select></Field>
        {(status || type || search) && <button type="button" className="button button--ghost" onClick={() => { setStatus(""); setType(""); setSearch(""); }}>Limpiar filtros</button>}
      </div>
      {loading && <p role="status">Cargando servicios…</p>}
      <div className="marketing-services__table"><table><thead><tr>{["Nombre o razón social", "Teléfono", "Tipo de servicio", "Fechas de acción", "Campaña", "Estado", "Acciones"].map(label => <th key={label}>{label}</th>)}</tr></thead><tbody>{filtered.map(row => <tr key={row.id}>
        <td><strong>{row.nombre_razon_social}</strong></td><td>{row.telefono}</td><td>{row.tipo_servicio}</td><td>{formatDate(row.fecha_inicio)} — {formatDate(row.fecha_fin)}</td>
        <td>{row.campana_id ? campaigns.find(campaign => String(campaign.id) === String(row.campana_id))?.nombre || "Campaña vinculada" : "Sin campaña"}</td>
        <td><span className="marketing-services__status" data-state={row.estado}>{serviceStatuses[row.estado]}</span></td><td><button className="button button--ghost button--small" aria-label={`Editar servicio de ${row.nombre_razon_social}`} onClick={() => { setForm({ ...row, campana_id: row.campana_id || "" }); setError(""); }}><Pencil size={15}/>Editar</button></td>
      </tr>)}</tbody></table></div>
      {!loading && !filtered.length && <p className="marketing-services__empty">{rows.length ? "Sin resultados." : "Sin servicios registrados."}</p>}
    </section>
    <Modal open={Boolean(form)} wide title={form?.id ? "Editar servicio" : "Registrar servicio"} onClose={saving ? () => {} : () => setForm(null)}>
      {form && <form className="form-grid" onSubmit={save}>
        {error && <div className="span-2"><Notice type="error">{error}</Notice></div>}
        <Field label="Nombre o razón social" className="span-2"><input required maxLength={200} value={form.nombre_razon_social} onChange={e => set("nombre_razon_social", e.target.value)} /></Field>
        <Field label="Teléfono"><input required type="tel" maxLength={30} value={form.telefono} onChange={e => set("telefono", e.target.value)} /></Field>
        <Field label="Tipo de servicio"><input required maxLength={100} list="marketing-service-types" value={form.tipo_servicio} onChange={e => set("tipo_servicio", e.target.value)} /><datalist id="marketing-service-types">{serviceTypes.map(value => <option key={value} value={value}/>)}</datalist></Field>
        <Field label="Inicio de acción"><input required type="date" value={form.fecha_inicio} onChange={e => set("fecha_inicio", e.target.value)} /></Field>
        <Field label="Fin de acción"><input required type="date" min={form.fecha_inicio || undefined} value={form.fecha_fin} onChange={e => set("fecha_fin", e.target.value)} /></Field>
        <Field label="Estado"><select required value={form.estado} onChange={e => set("estado", e.target.value)}>{Object.entries(serviceStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
        <Field label="Campaña (opcional)"><select value={form.campana_id} onChange={e => set("campana_id", e.target.value)}><option value="">Sin campaña</option>{campaigns.map(campaign => <option key={campaign.id} value={campaign.id}>{campaign.nombre}</option>)}</select></Field>
        <div className="form-actions span-2"><button type="button" className="button button--ghost" disabled={saving} onClick={() => setForm(null)}>Cancelar</button><button className="button button--primary" disabled={saving}>{saving ? "Guardando…" : "Guardar"}</button></div>
      </form>}
    </Modal>
  </div>;
}
