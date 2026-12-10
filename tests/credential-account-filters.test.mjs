import test from 'node:test';
import assert from 'node:assert/strict';
import { filterCredentialAccounts } from '../src/lib/credentialAccountFilters.js';

const accounts = [
  { id: 1, tienda_id: 7, rol: 'seguridad', usuario: 'uno' },
  { id: 2, tienda_id: '7', rol: 'jefe_tienda', usuario: 'dos' },
  { id: 3, tienda_id: 17, rol: 'seguridad', usuario: 'tres' },
  { id: 4, tienda_id: null, rol: 'sistemas', usuario: 'cuatro' },
];
test('store includes every role in that store and excludes other stores and unassigned users', () => {
  assert.deepEqual(filterCredentialAccounts(accounts, { store: '7' }).map(a => a.id), [1, 2]);
  assert.deepEqual(filterCredentialAccounts(accounts, { store: '17' }).map(a => a.id), [3]);
  assert.deepEqual(filterCredentialAccounts(accounts, { store: 'unassigned' }).map(a => a.id), [4]);
  assert.deepEqual(filterCredentialAccounts(accounts, { store: '999' }), []);
  assert.equal(filterCredentialAccounts(accounts).length, 4);
});
test('further role and search filters never leak accounts from another store', () => {
  assert.deepEqual(filterCredentialAccounts(accounts, { store: '7', role: 'seguridad' }).map(a => a.id), [1]);
  assert.deepEqual(filterCredentialAccounts(accounts, { store: '7', search: 'tres' }), []);
});
