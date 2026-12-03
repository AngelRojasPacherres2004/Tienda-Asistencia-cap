import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage({ timezoneId: 'America/Lima' });
  page.setDefaultTimeout(15000);
  const rows = [{ id: 1, fecha: new Date().toISOString(), movimiento: 'ingreso', nombre_trabajador: 'Registro anterior', cargo: null }];
  let payload;
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    let body = [];
    if (path.endsWith('/auth/me')) body = { user: { id: 7, rol: 'seguridad', tienda_id: 12, nombres: 'Seguridad', apellidos: 'Prueba' } };
    if (path.endsWith('/seguridad/personal')) {
      if (route.request().method() === 'POST') {
        payload = route.request().postDataJSON();
        body = { id: 2, ...payload, fecha: new Date().toISOString() };
        rows.unshift(body);
      } else body = rows;
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto('http://127.0.0.1:5180/');
  await page.getByRole('button', { name: 'Control de personal', exact: true }).click();
  await page.getByRole('columnheader', { name: 'Cargo', exact: true }).waitFor();
  assert.match(await page.getByRole('row').filter({ hasText: 'Registro anterior' }).innerText(), /Sin registrar/);
  await page.getByRole('button', { name: 'Registrar movimiento', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Nombre del trabajador', { exact: true }).fill('Ana Perez');
  await dialog.getByLabel('Cargo', { exact: true }).fill('Vendedora');
  await dialog.getByRole('button', { name: 'Guardar', exact: true }).click();
  await page.getByRole('cell', { name: 'Vendedora', exact: true }).waitFor();
  assert.equal(payload.cargo, 'Vendedora');
  await page.getByRole('searchbox', { name: 'Buscar registros' }).fill('Vendedora');
  assert.equal(await page.getByRole('cell', { name: 'Registro anterior', exact: true }).count(), 0);
  assert.equal(await page.getByRole('cell', { name: 'Ana Perez', exact: true }).count(), 1);
  console.log('PASS: Cargo is saved, displayed and searchable; legacy rows remain visible.');
} finally {
  await browser.close();
}
