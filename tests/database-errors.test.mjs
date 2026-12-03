import test from 'node:test';
import assert from 'node:assert/strict';
import { databaseErrorResponse } from '../netlify/lib/database-errors.js';

test('incident constraints explain the relevant field without database instructions', () => {
  for (const [constraint, expected] of [
    ['incidencias_tipo_check', /tipo de incidencia/],
    ['incidencias_area_check', /área/],
    ['incidencia_productos_cantidad_check', /cantidad.*mayor a cero/],
    ['incidencia_personas_nombre_no_vacio', /nombre.*persona/],
  ]) {
    const result = databaseErrorResponse({ code: '23514', message: `new row violates check constraint "${constraint}"` });
    assert.equal(result.status, 400);
    assert.match(result.message, expected);
    assert.doesNotMatch(result.message, /SQL|Supabase|migraci|constraint/i);
  }
});

test('unexpected, unavailable and invalid data errors never expose internal details', () => {
  for (const code of ['23514', '23502', '22P02', '22003', '42P01', '42703', 'PGRST204', '42501', 'UNKNOWN']) {
    const result = databaseErrorResponse({ code, message: 'private_table secret internal SQL details' });
    assert.ok(result.status >= 400);
    assert.doesNotMatch(result.message, /private_table|secret|SQL|Supabase|migraci|constraint/i);
  }
});
