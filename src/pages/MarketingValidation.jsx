import { useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { ConfirmDialog, Field } from "../components/UI";
import { AssignmentSelect } from "./MarketingCampaignModal";
import { campaignDuration } from "../lib/marketingCampaigns";
import { api, formatDate } from "../lib/api";
import "./marketing-validation.css";

const money = value => Number(value || 0).toLocaleString("es-PE", { style: "currency", currency: "PEN" });
const labels = { pendiente: "Pendiente", aprobada: "Aprobado", cancelada: "Cancelado" };

export default function MarketingValidation({ data, form, set, submit, saving, view, onValidate, load }) {
  const [status, setStatus] = useState("");
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState(null);
  const remove = async () => {
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await api(`/marketing/validations/${deleting.id}`, { method: "DELETE" });
      setDeleting(null);
      await load();
    } catch (error) { setDeleteError(error.message); }
    finally { setDeleteBusy(false); }
  };
  const [attempted, setAttempted] = useState(false);
  const duration = campaignDuration(form.fecha_inicio, form.fecha_fin);
  const errors = {
    nombre: !form.nombre?.trim() ? "Ingresa el nombre de la campaña." : "",
    presupuesto: String(form.presupuesto ?? "").trim() === "" ? "Ingresa el presupuesto." : !Number.isFinite(Number(form.presupuesto)) || Number(form.presupuesto) < 0 ? "Ingresa un presupuesto mayor o igual a cero." : "",
    fecha_inicio: !form.fecha_inicio ? "Selecciona la fecha de inicio." : "",
    fecha_fin: !form.fecha_fin ? "Selecciona la fecha final." : !duration ? "La fecha final debe ser igual o posterior al inicio." : "",
    tiendas_ids: !form.tiendas_ids?.length ? "Selecciona al menos una tienda o todas las tiendas." : "",
  };
  const error = key => attempted ? errors[key] : undefined;
  if (view === "registro") return <form className="panel marketing-form" noValidate onSubmit={event => {
    event.preventDefault();
    setAttempted(true);
    if (Object.values(errors).some(Boolean)) return;
    setAttempted(false);
    submit(event);
  }}>
    <header className="panel__header"><h2>Registrar proyecto de campaña</h2></header>
    <div className="form-grid">
      <Field label="Campaña" error={error("nombre")}><input required aria-invalid={Boolean(error("nombre"))} value={form.nombre} onChange={e => set("nombre", e.target.value)} /></Field>
      <Field label="Presupuesto" error={error("presupuesto")}><input required aria-invalid={Boolean(error("presupuesto"))} type="number" min="0" step="any" value={form.presupuesto} onChange={e => set("presupuesto", e.target.value)} /></Field>
      <Field label="Estado"><select value={form.estado} onChange={e => set("estado", e.target.value)}>{Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
      <Field label="Fecha de inicio" error={error("fecha_inicio")}><input required aria-invalid={Boolean(error("fecha_inicio"))} type="date" value={form.fecha_inicio || ""} onChange={e => set("fecha_inicio", e.target.value)} /></Field>
      <Field label="Fecha final" error={error("fecha_fin")}><input required aria-invalid={Boolean(error("fecha_fin"))} type="date" min={form.fecha_inicio || undefined} value={form.fecha_fin || ""} onChange={e => set("fecha_fin", e.target.value)} /></Field>
      <Field label="Duración de campaña" hint="Se calcula automáticamente e incluye el día inicial y el final."><output aria-live="polite">{duration ? `${duration} día${duration === 1 ? "" : "s"}` : "Selecciona las fechas de la campaña"}</output></Field>
      <AssignmentSelect label="Tiendas a las que aplica" placeholder="Selecciona una tienda" selectAllLabel="Todas las tiendas" error={error("tiendas_ids")} options={data.stores.map(store => ({ id: store.id, label: store.nombre }))} values={form.tiendas_ids || []} onChange={value => set("tiendas_ids", value)} disabled={saving} />
      <Field label="Descripción (opcional)" className="span-2"><textarea value={form.descripcion || ""} onChange={e => set("descripcion", e.target.value)} /></Field>
    </div>
    <div className="form-actions"><button className="button button--primary" disabled={saving}>{saving ? "Guardando…" : "Guardar registro"}</button></div>
  </form>;
  const rows = data.validations.filter(row => !status || row.estado === status);
  return <section className="panel marketing-table-panel marketing-validation-list">
    <Field label="Filtrar por estado"><select value={status} onChange={e => setStatus(e.target.value)}><option value="">Todos</option>{Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
    <div style={{ overflowX: "auto" }}><table><thead><tr>{["Campaña", "Descripción", "Presupuesto", "Fechas", "Duración", "Tiendas", "Estado", "Acciones"].map(label => <th key={label}>{label}</th>)}</tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}>
        <td>{row.nombre || row.campanas_marketing?.nombre}</td><td>{row.descripcion}</td><td>{money(row.presupuesto)}</td>
        <td>{row.fecha_inicio && row.fecha_fin ? `${formatDate(row.fecha_inicio)} – ${formatDate(row.fecha_fin)}` : "Sin especificar"}</td>
        <td>{campaignDuration(row.fecha_inicio, row.fecha_fin) ? `${campaignDuration(row.fecha_inicio, row.fecha_fin)} días` : "Sin especificar"}</td>
        <td>{(row.tiendas_ids || []).map(id => data.stores.find(store => String(store.id) === String(id))?.nombre || `Tienda ${id}`).join(", ") || "Sin especificar"}</td>
        <td>{labels[row.estado] || row.estado}</td><td><div className="marketing-row-actions"><button type="button" className="button button--ghost marketing-action-icon" aria-label="Editar proyecto" title={row.campana_id ? "Este proyecto ya tiene una campaña registrada." : "Editar proyecto"} disabled={saving || deleteBusy || Boolean(row.campana_id)} onClick={() => onValidate(row)}><Pencil size={18} /></button><button type="button" className="button button--ghost marketing-action-icon" aria-label="Eliminar proyecto" disabled={saving || deleteBusy || Boolean(row.campana_id)} title={row.campana_id ? "Este proyecto ya tiene una campaña registrada." : "Eliminar proyecto"} onClick={() => { setDeleteError(null); setDeleting(row); }}><Trash2 size={18} /></button></div></td>
      </tr>)}</tbody></table></div>
    {!rows.length && <p>No hay proyectos para el estado seleccionado.</p>}
    <ConfirmDialog open={Boolean(deleting)} title="Eliminar proyecto de campaña" message={`¿Eliminar el proyecto «${deleting?.nombre || ""}»? Esta acción no se puede deshacer.`} error={deleteError} busy={deleteBusy} onClose={() => { if (!deleteBusy) setDeleting(null); }} onConfirm={remove} />
  </section>;
}
