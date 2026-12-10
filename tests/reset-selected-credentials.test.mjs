import test from 'node:test';
import assert from 'node:assert/strict';
import { resetSelectedCredentials } from '../src/lib/resetSelectedCredentials.js';

const accounts = [{ id: 1, usuario: 'uno' }, { id: 2, usuario: 'dos' }];
for (const cancelAt of [1, 2]) {
  test(`cancelling confirmation ${cancelAt} sends no reset requests`, async () => {
    let confirmations = 0;
    let requests = 0;
    const result = await resetSelectedCredentials(accounts, {
      confirm: () => ++confirmations !== cancelAt,
      reset: async () => { requests++; },
      onSuccess: () => assert.fail('must not update accounts'),
    });
    assert.equal(result, null);
    assert.equal(confirmations, cancelAt);
    assert.equal(requests, 0);
  });
}
test('both confirmations precede requests and partial failures preserve individual results', async () => {
  const events = [];
  const updated = [];
  const result = await resetSelectedCredentials(accounts, {
    confirm: text => { events.push('confirm'); assert.match(text, /2/); return true; },
    reset: async account => {
      events.push(account.usuario);
      if (account.id === 1) throw new Error('Sin permiso');
      return { ...account, cambio_credenciales_pendiente: true };
    },
    onSuccess: account => updated.push(account),
  });
  assert.deepEqual(events, ['confirm', 'confirm', 'uno', 'dos']);
  assert.deepEqual(result.succeeded, [accounts[1]]);
  assert.equal(result.failed[0].account.id, 1);
  assert.equal(result.failed[0].message, 'Sin permiso');
  assert.equal(updated[0].cambio_credenciales_pendiente, true);
});
test('empty selection does not prompt or mutate accounts', async () => {
  assert.equal(await resetSelectedCredentials([], {
    confirm: () => assert.fail('no confirmation'),
    reset: () => assert.fail('no reset'),
    onSuccess: () => assert.fail('no update'),
  }), null);
});
