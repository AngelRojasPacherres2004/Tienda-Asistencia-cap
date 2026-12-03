import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { databaseErrorResponse } from '../netlify/lib/database-errors.js';

const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  for (const scenario of ['previous-month', 'filtered-page']) {
    const page = await browser.newPage({ timezoneId: 'America/Lima' });
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const currentMonth = today.slice(0, 7);
    let saved = null;
    let rejectedOnce = false;
    let documentLoads = 0;
    const reads = [];
    page.on('request', request => { if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documentLoads++; });
    await page.route('**/api/**', route => {
      const request = route.request();
      const url = new URL(request.url());
      let body = [];
      if (url.pathname.endsWith('/auth/me')) body = { user: { id: 1, rol: 'seguridad', tienda_id: 12, tienda_nombre: 'AYACUCHO', nombres: 'Seguridad', apellidos: 'Prueba' } };
      if (url.pathname.endsWith('/incidencias')) {
        if (request.method() === 'POST') {
          if (scenario === 'previous-month' && !rejectedOnce) {
            rejectedOnce = true;
            const error = databaseErrorResponse({ code: '23514', constraint: 'incidencias_tipo_check' });
            return route.fulfill({ status: error.status, contentType: 'application/json', body: JSON.stringify({ error: error.message }) });
          }
          saved = { ...request.postDataJSON(), id: 999, codigo: 'INC-REGRESSION', estado: 'abierta' };
          body = saved;
        } else {
          const from = url.searchParams.get('desde');
          const to = url.searchParams.get('hasta');
          reads.push(from);
          const date = scenario === 'previous-month' ? `${from.slice(0, 7)}-01` : today;
          body = scenario === 'previous-month' && from.startsWith(currentMonth) ? [] : Array.from({ length: 16 }, (_, i) => ({ id: i + 1, codigo: `OLD-${i}`, fecha: `${date}T09:00:00-05:00`, tipo: 'robo', area: 'textil', estado: 'abierta', descripcion: 'Registro anterior' }));
          if (saved && saved.fecha_incidente >= from && saved.fecha_incidente <= to) body.unshift(saved);
        }
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    });
    await page.goto('http://127.0.0.1:5180/');
    await page.getByRole('button', { name: 'Incidencias', exact: true }).click();
    await page.getByText('OLD-0', { exact: true }).waitFor();
    if (scenario === 'previous-month') assert.ok(reads.some(from => !from.startsWith(currentMonth)), 'History must fall back to previous month');
    else {
      await page.getByPlaceholder('Código, tipo o detalle').fill('Registro anterior');
      await page.getByRole('combobox', { name: 'Filtrar por tipo' }).selectOption('robo');
      await page.getByRole('combobox', { name: 'Filtrar por área' }).selectOption('textil');
      await page.getByRole('combobox', { name: 'Filtrar por estado' }).selectOption('abierta');
      await page.locator('.pagination button').last().click();
      await page.getByText('OLD-15', { exact: true }).waitFor();
    }
    await page.getByRole('button', { name: 'Nueva incidencia', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('select').first().selectOption('asalto');
    await dialog.locator('textarea').fill('asd');
    await dialog.getByRole('button', { name: 'Continuar', exact: true }).click();
    await dialog.getByRole('button', { name: 'Agregar persona', exact: true }).click();
    await dialog.locator('.incident-person input').first().fill('angel');
    await dialog.getByRole('button', { name: 'Continuar', exact: true }).click();
    await dialog.getByRole('button', { name: 'Enviar incidencia', exact: true }).click();
    if (scenario === 'previous-month') {
      await dialog.getByText('No se pudo guardar el tipo de incidencia seleccionado. Comunícate con el administrador para habilitarlo.', { exact: true }).waitFor();
      assert.equal(await dialog.isVisible(), true, 'A failed save keeps the form open');
      assert.equal(await dialog.getByRole('button', { name: 'Enviar incidencia', exact: true }).isEnabled(), true);
      await dialog.getByRole('button', { name: 'Enviar incidencia', exact: true }).click();
    }
    await page.getByText('INC-REGRESSION', { exact: true }).waitFor();
    assert.equal(documentLoads, 1, 'Must show new incident without reloading');
    assert.equal(reads.at(-1), `${currentMonth}-01`);
    assert.equal(saved.tipo, 'asalto');
    assert.equal(saved.area, 'piso_venta');
    assert.equal(saved.productos.length, 0);
    assert.equal(saved.personas[0].nombre, 'angel');
    assert.equal(saved.personas[0].rol, 'Testigo');
    assert.deepEqual(errors, []);
    console.log(`PASS ${scenario}: saved incident visible without reload`);
    await page.close();
  }
} finally {
  await browser.close();
}
