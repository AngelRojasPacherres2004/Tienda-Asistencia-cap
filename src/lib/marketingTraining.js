export function marketingTrainingAssignments(people, courses, trainings) {
  const history = [...trainings].sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)) || String(b.created_at || '').localeCompare(String(a.created_at || '')) || Number(b.id) - Number(a.id));
  return people.filter(person => person.estado === 'activo').flatMap(person => courses.map(course => {
    const record = history.find(row => String(row.curso_id) === String(course.id) && row.personal_ids?.some(id => String(id) === String(person.id)) && row.estado !== 'cancelada');
    return { person, course, record, estado: record?.estado || 'pendiente' };
  }));
}
