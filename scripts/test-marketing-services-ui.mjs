import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage({ timezoneId: 'America/Lima' });
  const rows = [];
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    let body = [];
    if (path.endsWith('/auth/me')) body = { user: { id: 7, rol: 'marketing', nombres: 'Prueba', secciones_permitidas: ['marketing-servicios'] } };
    if (path === '/api/marketing') body = Object.fromEntries(['stores', 'people', 'traffic', 'attendance', 'warnings', 'errors', 'campaigns', 'validations', 'incidents', 'deliverables', 'followers', 'trainings', 'trainingCourses'].map(key => [key, []]));
    if (path.startsWith('/api/marketing/services')) {
      if (request.method() === 'GET') body = rows;
      else {
        body = { ...request.postDataJSON(), id: path.split('/')[4] || String(rows.length + 1) };
        const index = rows.findIndex(row => String(row.id) === String(body.id));
        if (index < 0) rows.push(body); else rows[index] = body;
      }
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto('http://127.0.0.1:5180/');
  await page.getByRole('button', { name: 'Registrar servicio', exact: true }).click();
  const modal = page.getByRole('dialog');
  const type = modal.getByRole('combobox', { name: 'Tipo de servicio', exact: true });
  assert.equal(await type.locator('optgroup').count(), 3);
  await modal.getByLabel('Nombre o razón social', { exact: true }).fill('Proveedor de prueba');
  await modal.getByLabel('Teléfono', { exact: true }).fill('999888777');
  await type.selectOption('Influencer');
  await modal.getByLabel('Enlace del influencer', { exact: true }).fill('https://example.com/perfil');
  await modal.getByLabel('Alcance (personas)', { exact: true }).fill('12000');
  assert.equal(await modal.getByLabel('Tipo de medio', { exact: true }).count(), 0);
  await modal.getByRole('button', { name: 'Guardar', exact: true }).click();
  await page.getByText('Servicio guardado.', { exact: true }).waitFor();
  assert.equal(rows[0].link, 'https://example.com/perfil');
  assert.equal(rows[0].alcance, '12000');
  await page.getByRole('link', { name: 'Ver enlace', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Editar servicio de Proveedor de prueba', exact: true }).click();
  assert.equal(await modal.getByLabel('Alcance (personas)', { exact: true }).inputValue(), '12000');
  await type.selectOption('Prensa');
  assert.equal(await modal.getByLabel('Enlace del influencer', { exact: true }).count(), 0);
  await modal.getByLabel('Tipo de medio', { exact: true }).selectOption('Radio');
  await modal.getByLabel('Descripción', { exact: true }).fill('Entrevista de lanzamiento.');
  await modal.getByRole('button', { name: 'Guardar', exact: true }).click();
  await page.getByRole('cell', { name: /Entrevista de lanzamiento/ }).waitFor();
  assert.equal(rows[0].tipo_medio, 'Radio');
  await page.getByRole('button', { name: 'Editar servicio de Proveedor de prueba', exact: true }).click();
  assert.equal(await modal.getByLabel('Descripción', { exact: true }).inputValue(), 'Entrevista de lanzamiento.');
  await type.selectOption('Otros');
  await modal.getByLabel('Especifica el servicio', { exact: true }).fill('Locución');
  await modal.getByRole('button', { name: 'Guardar', exact: true }).click();
  await page.getByRole('cell', { name: 'Locución', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Editar servicio de Proveedor de prueba', exact: true }).click();
  assert.equal(await type.inputValue(), 'Otros');
  assert.equal(await modal.getByLabel('Especifica el servicio', { exact: true }).inputValue(), 'Locución');
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await modal.evaluate(el => el.getBoundingClientRect().width <= window.innerWidth), true);
  assert.deepEqual(errors, []);
  console.log('PASS: service categories, conditional fields, save/edit, custom types and mobile dialog. API mocked; no database records created.');
} finally { await browser.close(); }
