import { fieldWarning, marketingError } from "./marketingErrors";
import { MarketingFeedback } from "./marketingFeedback";
import { useState } from "react";
import { Field, Modal } from "../components/UI";
import { campaignCategories, selectedCampaignCategories } from "../../shared/marketing-options";

export default function MarketingCampaignModal({ open, campaign, set, people, stores, saving, error, onClose, onSubmit, registration = false, approved = [], onSelect }) {
  const [validationError, setValidationError] = useState(null);
  if (!open) return null;
  const validation = registration ? approved.find(row => String(row.id) === String(campaign.validacion_id)) : null;
  const categories = selectedCampaignCategories(campaign.rubros);
  const submit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    if (registration && (!validation?.fecha_inicio || !validation?.fecha_fin)) {
      setValidationError("Selecciona una campaña aprobada con fechas de inicio y final. Si faltan, complétalas en Proyectos de campaña.");
      return;
    }
    if (!categories.length) { setValidationError("Selecciona al menos un rubro para la campaña."); return; }
    const invalid = [...form.elements].find(control => control.willValidate && !control.checkValidity());
    if (invalid) {

      setValidationError(fieldWarning(invalid));
      invalid.focus();
      form.querySelector(".campaign-feedback")?.scrollIntoView({ block: "nearest" });
      return;
    }
    setValidationError(null);
    try {
      await onSubmit(event);
    } catch (exception) {
      setValidationError(marketingError(exception));
    }
  };
  return <Modal open={open} wide title={registration ? "Registrar campaña aprobada" : "Crear campaña"} subtitle={registration ? "Selecciona una campaña aprobada y completa su registro." : "La campaña se crea con estado Pendiente para su aprobación."} onClose={saving ? () => {} : onClose}>
    <form className="form-grid" noValidate onSubmit={submit}>
      <MarketingFeedback message={validationError || error} />
      {registration ? <Field label="Campaña aprobada" className="span-2"><select required value={campaign.validacion_id || ""} disabled={saving} onChange={e => onSelect(e.target.value)}><option value="">Selecciona una campaña aprobada</option>{approved.map(row => <option key={row.id} value={row.id}>{row.nombre}</option>)}</select>{!approved.length && <span>No hay campañas aprobadas pendientes de registro. Crea y aprueba una campaña en Proyectos de campaña.</span>}</Field> : <Field label="Nombre"><input required value={campaign.nombre} onChange={e => set("nombre", e.target.value)} /></Field>}
      <fieldset className="field span-2" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <legend>Rubros</legend>
        <div className="campaign-selections">{campaignCategories.map(category => <label key={category} style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: 8 }}><input type="checkbox" style={{ width: 18, minHeight: 18 }} checked={categories.includes(category)} disabled={saving} onChange={event => set("rubros", event.target.checked ? [...categories, category] : categories.filter(value => value !== category))} />{category}</label>)}</div>
        <small>Selecciona uno o varios rubros.</small>
      </fieldset>
      <Field label="Fecha de inicio" hint={registration ? "Se carga desde el proyecto aprobado." : undefined}><input required readOnly={registration} type="date" value={registration ? validation?.fecha_inicio || "" : campaign.fecha_inicio} onChange={e => set("fecha_inicio", e.target.value)} /></Field>
      <Field label="Fecha final" hint={registration ? "Se carga desde el proyecto aprobado." : undefined}><input required readOnly={registration} type="date" min={campaign.fecha_inicio || undefined} value={registration ? validation?.fecha_fin || "" : campaign.fecha_fin} onChange={e => set("fecha_fin", e.target.value)} /></Field>
      <Field label="Presupuesto inicial" hint={registration ? "Se carga desde el proyecto aprobado." : undefined}><input required readOnly={registration} type="number" min="0" step="0.01" value={campaign.presupuesto_previsto} onChange={e => set("presupuesto_previsto", e.target.value)} /></Field>
      <Field label="Presupuesto gastado"><input type="number" min="0" step="0.01" value={campaign.presupuesto_real} onChange={e => set("presupuesto_real", e.target.value)} /></Field>
      <AssignmentSelect label="Personal de Marketing" placeholder="Selecciona personal" options={people.map(person => ({ id: person.id, label: `${person.nombres} ${person.apellidos}` }))} values={campaign.trabajadores_ids} onChange={values => set("trabajadores_ids", values)} disabled={saving} />
      <AssignmentSelect label="Tiendas" placeholder="Selecciona una tienda" options={stores.map(store => ({ id: store.id, label: store.nombre }))} values={campaign.tiendas_ids} onChange={values => set("tiendas_ids", values)} disabled={saving || Boolean(validation?.tiendas_ids?.length)} />
      <Field label="Descripción" className="span-2"><textarea rows={3} value={campaign.descripcion} onChange={e => set("descripcion", e.target.value)} /></Field>
      <div className="form-actions span-2"><button type="button" className="button button--ghost" disabled={saving} onClick={onClose}>Cancelar</button><button className="button button--primary" disabled={saving}>{saving ? "Guardando…" : "Guardar"}</button></div>
    </form>
  </Modal>;
}

export function AssignmentSelect({ label, placeholder, options, values, onChange, disabled, selectAllLabel, error }) {
  const ids = values.map(String);
  const available = options.filter(option => !ids.includes(String(option.id)));
  return <Field label={label} className="span-2" error={error} hint="Agrega una o varias opciones desde la lista.">
    <select value="" aria-label={label} aria-invalid={Boolean(error)} disabled={disabled || !available.length} onChange={event => {
      if (event.target.value === "all") onChange(options.map(option => Number(option.id)));
      else if (event.target.value) onChange([...values, Number(event.target.value)]);
    }}><option value="">{available.length ? placeholder : "No hay más opciones disponibles"}</option>{selectAllLabel && available.length > 0 && <option value="all">{selectAllLabel}</option>}{available.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}</select>
    {values.length > 0 && <div className="campaign-selections">{values.map(id => <button key={id} type="button" className="button button--ghost button--small" disabled={disabled} aria-label={`Quitar ${options.find(option => String(option.id) === String(id))?.label || id}`} onClick={() => onChange(values.filter(value => String(value) !== String(id)))}>{options.find(option => String(option.id) === String(id))?.label || id} ×</button>)}</div>}
  </Field>;
}
