import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Pencil, Search } from "lucide-react";
import { Field, Modal, Notice } from "../components/UI";
import { api, formatDate, todayISO } from "../lib/api";
import { pressMediaTypes, serviceCategory, serviceStatuses, serviceTypes, serviceWebLink } from "../../shared/marketing-options";
import "./marketing-services.css";

const blankService = () => ({ nombre_razon_social: "", telefono: "", tipo_servicio: "", link: "", alcance: "", tipo_medio: "", descripcion: "", fecha_inicio: todayISO(), fecha_fin: todayISO(), estado: "pendiente", campana_id: "" });

export default function MarketingServices({ data }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(null);
  const [customType, setCustomType] = useState(false);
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
  const openForm = row => {
    const tipo = serviceTypes.find(type => serviceCategory(type) === serviceCategory(row?.tipo_servicio)) || row?.tipo_servicio || '';
    setCustomType(Boolean(tipo) && (!serviceTypes.includes(tipo) || tipo === 'Otros'));
    setForm({ ...blankService(), ...row, tipo_servicio: tipo, campana_id: row?.campana_id || '' });
    setError('');
  };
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
      <header className="panel__header"><button className="button button--primary" onClick={() => openForm()}><Plus size={16}/>Registrar servicio</button></header>
      <div className="marketing-services__filters">
        <Field label="Buscar proveedor"><div className="marketing-services__search"><Search size={16}/><input type="search" value={search} onChange={e => setSearch(e.target.value)} /></div></Field>
        <Field label="Estado"><select value={status} onChange={e => setStatus(e.target.value)}><option value="">Todos</option>{Object.entries(serviceStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
        <Field label="Tipo de servicio"><select value={type} onChange={e => setType(e.target.value)}><option value="">Todos</option>{types.map(value => <option key={value} value={value}>{value}</option>)}</select></Field>
        {(status || type || search) && <button type="button" className="button button--ghost" onClick={() => { setStatus(""); setType(""); setSearch(""); }}>Limpiar filtros</button>}
      </div>
      {loading && <p role="status">Cargando servicios…</p>}
      <div className="marketing-services__table"><table><thead><tr>{["Nombre o razón social", "Teléfono", "Tipo de servicio", "Fechas de acción", "Campaña", "Estado", "Acciones"].map(label => <th key={label}>{label}</th>)}</tr></thead><tbody>{filtered.map(row => <tr key={row.id}>
        <td><strong>{row.nombre_razon_social}</strong></td><td>{row.telefono}</td><td><strong>{row.tipo_servicio}</strong>
          {serviceCategory(row.tipo_servicio) === 'influencer' && <div className="marketing-services__details">{serviceWebLink(row.link) && <a href={serviceWebLink(row.link)} target="_blank" rel="noopener noreferrer">Ver enlace</a>}{row.alcance != null && <span>Alcance: {Number(row.alcance).toLocaleString('es-PE')} personas</span>}</div>}
          {serviceCategory(row.tipo_servicio) === 'prensa' && <div className="marketing-services__details"><span>{row.tipo_medio}</span><span>{row.descripcion}</span></div>}
        </td><td>{formatDate(row.fecha_inicio)} — {formatDate(row.fecha_fin)}</td>
        <td>{row.campana_id ? campaigns.find(campaign => String(campaign.id) === String(row.campana_id))?.nombre || "Campaña vinculada" : "Sin campaña"}</td>
        <td><span className="marketing-services__status" data-state={row.estado}>{serviceStatuses[row.estado]}</span></td><td><button className="button button--ghost button--small" aria-label={`Editar servicio de ${row.nombre_razon_social}`} onClick={() => openForm(row)}><Pencil size={15}/>Editar</button></td>
      </tr>)}</tbody></table></div>
      {!loading && !filtered.length && <p className="marketing-services__empty">{rows.length ? "Sin resultados." : "Sin servicios registrados."}</p>}
    </section>
    <Modal open={Boolean(form)} wide title={form?.id ? "Editar servicio" : "Registrar servicio"} onClose={saving ? () => {} : () => setForm(null)}>
      {form && <form className="form-grid" onSubmit={save}>
        {error && <div className="span-2"><Notice type="error">{error}</Notice></div>}
        <Field label="Nombre o razón social" className="span-2"><input required maxLength={200} value={form.nombre_razon_social} onChange={e => set("nombre_razon_social", e.target.value)} /></Field>
        <Field label="Teléfono"><input required type="tel" maxLength={30} value={form.telefono} onChange={e => set("telefono", e.target.value)} /></Field>
        <Field label="Tipo de servicio"><select aria-label="Tipo de servicio" required disabled={saving} value={customType ? 'Otros' : form.tipo_servicio} onChange={e => { setCustomType(e.target.value === 'Otros'); set('tipo_servicio', e.target.value); }}>
          <option value="">Selecciona el tipo de servicio</option>
          <optgroup label="Difusión y medios">{serviceTypes.slice(0, 3).map(value => <option key={value}>{value}</option>)}</optgroup>
          <optgroup label="Contenido y producción">{serviceTypes.slice(3, 7).map(value => <option key={value}>{value}</option>)}</optgroup>
          <optgroup label="Eventos y otros">{serviceTypes.slice(7).map(value => <option key={value}>{value}</option>)}</optgroup>
        </select></Field>
        {customType && <Field label="Especifica el servicio" className="span-2"><input required disabled={saving} maxLength={100} value={form.tipo_servicio} onChange={e => set('tipo_servicio', e.target.value)} /></Field>}
        {serviceCategory(form.tipo_servicio) === 'influencer' && <fieldset className="marketing-services__extra span-2" disabled={saving}><legend>Datos del influencer</legend><div className="form-grid">
          <Field label="Enlace del influencer"><input aria-label="Enlace del influencer" required type="url" maxLength={2000} placeholder="https://…" value={form.link || ''} onChange={e => set('link', e.target.value)} /></Field>
          <Field label="Alcance (personas)"><input aria-label="Alcance (personas)" required type="number" min="0" max={Number.MAX_SAFE_INTEGER} step="1" value={form.alcance ?? ''} onChange={e => set('alcance', e.target.value)} /></Field>
        </div></fieldset>}
        {serviceCategory(form.tipo_servicio) === 'prensa' && <fieldset className="marketing-services__extra span-2" disabled={saving}><legend>Datos de prensa</legend><div className="form-grid">
          <Field label="Tipo de medio" className="span-2"><select aria-label="Tipo de medio" required value={form.tipo_medio || ''} onChange={e => set('tipo_medio', e.target.value)}><option value="">Selecciona el tipo de medio</option>{pressMediaTypes.map(value => <option key={value}>{value}</option>)}</select></Field>
          <Field label="Descripción" className="span-2"><textarea aria-label="Descripción" required maxLength={4000} rows={3} value={form.descripcion || ''} onChange={e => set('descripcion', e.target.value)} /></Field>
        </div></fieldset>}
        <Field label="Inicio de acción"><input required type="date" value={form.fecha_inicio} onChange={e => set("fecha_inicio", e.target.value)} /></Field>
        <Field label="Fin de acción"><input required type="date" min={form.fecha_inicio || undefined} value={form.fecha_fin} onChange={e => set("fecha_fin", e.target.value)} /></Field>
        <Field label="Estado"><select required value={form.estado} onChange={e => set("estado", e.target.value)}>{Object.entries(serviceStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
        <Field label="Campaña (opcional)"><select value={form.campana_id} onChange={e => set("campana_id", e.target.value)}><option value="">Sin campaña</option>{campaigns.map(campaign => <option key={campaign.id} value={campaign.id}>{campaign.nombre}</option>)}</select></Field>
        <div className="form-actions span-2"><button type="button" className="button button--ghost" disabled={saving} onClick={() => setForm(null)}>Cancelar</button><button className="button button--primary" disabled={saving}>{saving ? "Guardando…" : "Guardar"}</button></div>
      </form>}
    </Modal>
  </div>;
}
