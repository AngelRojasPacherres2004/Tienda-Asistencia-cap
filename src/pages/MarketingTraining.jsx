import { useState } from 'react';
import { api, formatDate, todayISO } from '../lib/api';
import { marketingTrainingAssignments } from '../lib/marketingTraining';
import { Field, Notice } from '../components/UI';
import { AssignmentSelect } from './MarketingCampaignModal';

const blank = () => ({ curso_id: '', personal_ids: [], fecha: todayISO(), estado: 'realizada', instructor: '', descripcion: '' });
const labels = { pendiente: 'Pendiente', programada: 'Programada', realizada: 'Completada', cancelada: 'Cancelada' };

export default function MarketingTraining({ data, view, load }) {
  const [form, setForm] = useState(blank);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);
  const [attempted, setAttempted] = useState(false);
  const [personId, setPersonId] = useState('');
  const set = (key, value) => setForm(current => ({ ...current, [key]: value }));
  const courses = data.trainingCourses || [];
  const people = data.people.filter(person => person.estado === 'activo');
  const errors = {
    curso_id: !form.curso_id ? 'Selecciona una capacitación obligatoria.' : '',
    personal_ids: !form.personal_ids.length ? 'Selecciona al menos un trabajador.' : '',
    fecha: !form.fecha ? 'Selecciona una fecha.' : form.estado === 'realizada' && form.fecha > todayISO() ? 'La fecha de una capacitación completada no puede ser futura.' : '',
  };
  const submit = async event => {
    event.preventDefault();
    setAttempted(true);
    if (Object.values(errors).some(Boolean)) return;
    setSaving(true);
    setNotice(null);
    try {
      await api('/marketing/trainings', { method: 'POST', body: form });
      setForm(blank());
      setAttempted(false);
      setNotice({ type: 'success', text: 'Capacitación registrada para el personal seleccionado.' });
      await load();
    } catch (error) { setNotice({ type: 'error', text: error.message }); }
    finally { setSaving(false); }
  };
  const assignments = marketingTrainingAssignments(people, courses, data.trainings).filter(row => !personId || String(row.person.id) === personId);
  return <>
    {notice && <Notice type={notice.type} onClose={() => setNotice(null)}>{notice.text}</Notice>}
    {view === 'registro' ? <form className="panel marketing-form" noValidate onSubmit={submit}>
      <header className="panel__header"><h2>Registrar capacitación obligatoria</h2></header>
      <p>Las capacitaciones obligatorias se asignan a todo el personal de Marketing.</p>
      <div className="form-grid">
        <Field label="Capacitación" error={attempted && errors.curso_id}><select aria-label="Capacitación" aria-invalid={attempted && Boolean(errors.curso_id)} required disabled={saving} value={form.curso_id} onChange={event => set('curso_id', event.target.value)}><option value="">Selecciona una capacitación</option>{courses.map(course => <option key={course.id} value={course.id}>{course.nombre}</option>)}</select></Field>
        <Field label="Fecha" error={attempted && errors.fecha}><input required disabled={saving} type="date" max={form.estado === 'realizada' ? todayISO() : undefined} value={form.fecha} onChange={event => set('fecha', event.target.value)} /></Field>
        <Field label="Estado"><select disabled={saving} value={form.estado} onChange={event => set('estado', event.target.value)}>{['realizada', 'programada', 'cancelada'].map(state => <option key={state} value={state}>{labels[state]}</option>)}</select></Field>
        <Field label="Instructor (opcional)"><input disabled={saving} value={form.instructor} onChange={event => set('instructor', event.target.value)} /></Field>
        <AssignmentSelect label="Personal de Marketing" placeholder="Selecciona un trabajador" selectAllLabel="Todo el personal" options={people.map(person => ({ id: person.id, label: `${person.nombres} ${person.apellidos}` }))} values={form.personal_ids} onChange={value => set('personal_ids', value)} disabled={saving} error={attempted && errors.personal_ids} />
        <Field label="Descripción (opcional)" className="span-2"><textarea disabled={saving} value={form.descripcion} onChange={event => set('descripcion', event.target.value)} /></Field>
      </div>
      {!courses.length && <p>No hay capacitaciones obligatorias activas en el catálogo.</p>}
      {!people.length && <p>No hay personal activo para registrar capacitaciones.</p>}
      <div className="form-actions"><button className="button button--primary" disabled={saving || !courses.length || !people.length}>{saving ? 'Guardando…' : 'Guardar registro'}</button></div>
    </form> : <section className="panel marketing-validation-list">
      <h2>Capacitaciones obligatorias del equipo</h2>
      <Field label="Trabajador"><select value={personId} onChange={event => setPersonId(event.target.value)}><option value="">Todo el personal</option>{people.map(person => <option key={person.id} value={person.id}>{person.nombres} {person.apellidos}</option>)}</select></Field>
      <div style={{ overflowX: 'auto' }}><table><thead><tr>{['Trabajador', 'Capacitación', 'Estado', 'Fecha', 'Instructor'].map(label => <th key={label}>{label}</th>)}</tr></thead><tbody>{assignments.map(({ person, course, record, estado }) => <tr key={`${person.id}:${course.id}`}><td>{person.nombres} {person.apellidos}</td><td>{course.nombre}</td><td>{labels[estado]}</td><td>{record ? formatDate(record.fecha) : 'Sin registrar'}</td><td>{record?.instructor || '—'}</td></tr>)}</tbody></table></div>
      {!assignments.length && <p>No hay asignaciones para mostrar.</p>}
      <h3>Historial de registros</h3>
      <div style={{ overflowX: 'auto' }}><table><thead><tr>{['Capacitación', 'Fecha', 'Personal', 'Estado'].map(label => <th key={label}>{label}</th>)}</tr></thead><tbody>{data.trainings.filter(row => !personId || row.personal_ids?.some(id => String(id) === personId)).map(row => <tr key={row.id}><td>{row.titulo}</td><td>{formatDate(row.fecha)}</td><td>{row.personal_ids?.map(id => { const person = data.people.find(person => String(person.id) === String(id)); return person ? `${person.nombres} ${person.apellidos}` : 'Personal retirado'; }).join(', ')}</td><td>{labels[row.estado] || row.estado}</td></tr>)}</tbody></table></div>
    </section>}
  </>;
}
