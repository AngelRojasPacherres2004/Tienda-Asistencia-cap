import { useState } from "react";
import { Field } from "../components/UI";
import { AssignmentSelect } from "./MarketingCampaignModal";
import { campaignDuration } from "../lib/marketingCampaigns";
import { formatDate } from "../lib/api";
import "./marketing-validation.css";

const money = value => Number(value || 0).toLocaleString("es-PE", { style: "currency", currency: "PEN" });
const labels = { pendiente: "Pendiente", aprobada: "Aprobado", cancelada: "Cancelado" };

export default function MarketingValidation({ data, form, set, submit, saving, view, onValidate }) {
  const [status, setStatus] = useState("");
  const [storeError, setStoreError] = useState(false);
  const duration = campaignDuration(form.fecha_inicio, form.fecha_fin);
  if (view === "registro") return <form className="panel marketing-form" onSubmit={event => {
    if (!form.tiendas_ids?.length) { event.preventDefault(); setStoreError(true); return; }
    submit(event);
  }}>
    <header className="panel__header"><h2>Registrar validación de campaña</h2></header>
    <div className="form-grid">
      <Field label="Campaña"><input required value={form.nombre} onChange={e => set("nombre", e.target.value)} /></Field>
      <Field label="Presupuesto validado"><input required type="number" min="0" step="0.01" value={form.presupuesto} onChange={e => set("presupuesto", e.target.value)} /></Field>
      <Field label="Estado"><select value={form.estado} onChange={e => set("estado", e.target.value)}>{Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
      <Field label="Fecha de inicio"><input required type="date" value={form.fecha_inicio || ""} onChange={e => set("fecha_inicio", e.target.value)} /></Field>
      <Field label="Fecha final"><input required type="date" min={form.fecha_inicio || undefined} value={form.fecha_fin || ""} onChange={e => set("fecha_fin", e.target.value)} /></Field>
      <Field label="Duración de campaña" hint="Incluye el día inicial y el final."><input readOnly value={duration ? `${duration} día${duration === 1 ? "" : "s"}` : ""} /></Field>
      <AssignmentSelect label="Tiendas a las que aplica" placeholder="Selecciona una tienda" options={data.stores.map(store => ({ id: store.id, label: store.nombre }))} values={form.tiendas_ids || []} onChange={value => set("tiendas_ids", value)} disabled={saving} />
      {storeError && !form.tiendas_ids?.length && <p role="alert">Selecciona al menos una tienda.</p>}
      <Field label="Descripción" className="span-2"><textarea required value={form.descripcion} onChange={e => set("descripcion", e.target.value)} /></Field>
    </div>
    <div className="form-actions"><button className="button button--primary" disabled={saving}>{saving ? "Guardando…" : "Guardar registro"}</button></div>
  </form>;
  const rows = data.validations.filter(row => !status || row.estado === status);
  return <section className="panel marketing-table-panel marketing-validation-list">
    <Field label="Filtrar por estado"><select value={status} onChange={e => setStatus(e.target.value)}><option value="">Todos</option>{Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
    <p>{rows.length} registro(s)</p>
    <div style={{ overflowX: "auto" }}><table><thead><tr>{["Campaña", "Descripción", "Presupuesto", "Fechas", "Duración", "Tiendas", "Estado", "Acciones"].map(label => <th key={label}>{label}</th>)}</tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}>
        <td>{row.nombre || row.campanas_marketing?.nombre}</td><td>{row.descripcion}</td><td>{money(row.presupuesto)}</td>
        <td>{row.fecha_inicio && row.fecha_fin ? `${formatDate(row.fecha_inicio)} – ${formatDate(row.fecha_fin)}` : "Sin especificar"}</td>
        <td>{campaignDuration(row.fecha_inicio, row.fecha_fin) ? `${campaignDuration(row.fecha_inicio, row.fecha_fin)} días` : "Sin especificar"}</td>
        <td>{(row.tiendas_ids || []).map(id => data.stores.find(store => String(store.id) === String(id))?.nombre || `Tienda ${id}`).join(", ") || "Sin especificar"}</td>
        <td>{labels[row.estado] || row.estado}</td><td>{!row.campana_id && <button className="button button--ghost button--small" disabled={saving} onClick={() => onValidate(row)}>Editar / validar</button>}</td>
      </tr>)}</tbody></table></div>
    {!rows.length && <p>No hay validaciones para el estado seleccionado.</p>}
  </section>;
}
