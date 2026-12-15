import test from 'node:test';
import assert from 'node:assert/strict';
import { stockSnapshotConflict } from '../shared/stockSnapshotConflict.js';

test('explains existing snapshot conflict without suggesting relabelling old stock', () => {
  const message = stockSnapshotConflict('2026-11-30', { row_count: 242199 }, 161930);
  assert.match(message, /242199/);
  assert.match(message, /161930/);
  assert.match(message, /saldo real del nuevo corte/);
  assert.match(message, /No cambies la fecha de un Stock antiguo/);
});
