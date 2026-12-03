import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage({ timezoneId: 'America/Lima' });
  page.setDefaultTimeout(15000);
  const data = {
    stores: [], people: [{ id: 4, nombres: 'Ana', apellidos: 'Prueba', estado: 'activo', rol: 'disenador' }],
    trainingCourses: [{ id: 2, nombre: 'Inducción general', competencia: 'OBLIGATORIO' }, { id: 3, nombre: 'Seguridad y salud', competencia: 'OBLIGATORIO' }],
    trainings: [], attendance: [], warnings: [], errors: [], campaigns: [], validations: [], incidents: [], deliverables: [], followers: [], traffic: [],
  };
  let payload;
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    let body = [];
    if (path.endsWith('/auth/me')) body = { user: { id: 7, rol: 'marketing', nombres: 'Marketing', apellidos: 'Prueba', secciones_permitidas: ['marketing-capacitaciones'] } };
    if (path === '/api/marketing') body = data;
    if (path === '/api/marketing/trainings') {
      payload = route.request().postDataJSON();
      body = { id: 10, ...payload, titulo: 'Inducción general', curso_id: Number(payload.curso_id) };
      data.trainings.unshift(body);
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto('http://127.0.0.1:5180/');
  await page.getByRole('button', { name: 'Capacitaciones', exact: true }).click();
  await page.getByRole('heading', { name: 'Capacitaciones obligatorias del equipo' }).waitFor();
  assert.equal(await page.getByRole('cell', { name: 'Pendiente', exact: true }).count(), 2);
  await page.getByRole('tab', { name: 'Registrar', exact: true }).click();
  await page.getByRole('button', { name: 'Guardar registro', exact: true }).click();
  await page.getByText('Selecciona una capacitación obligatoria.', { exact: true }).waitFor();
  await page.getByLabel('Capacitación', { exact: true }).selectOption('2');
  await page.getByLabel('Personal de Marketing', { exact: true }).selectOption('all');
  await page.getByRole('button', { name: 'Guardar registro', exact: true }).click();
  await page.getByText('Capacitación registrada para el personal seleccionado.').waitFor();
  assert.deepEqual(payload.personal_ids, [4]);
  assert.equal(payload.curso_id, '2');
  assert.equal(payload.estado, 'realizada');
  await page.getByRole('tab', { name: 'Lista', exact: true }).click();
  await page.getByRole('heading', { name: 'Capacitaciones obligatorias del equipo' }).waitFor();
  const progressTable = page.getByRole('table').first();
  assert.equal(await progressTable.getByRole('cell', { name: 'Completada', exact: true }).count(), 1);
  assert.equal(await progressTable.getByRole('cell', { name: 'Pendiente', exact: true }).count(), 1);
  console.log('PASS: Marketing sees assigned courses, field errors, registers its staff and sees updated progress.');
} finally { await browser.close(); }
