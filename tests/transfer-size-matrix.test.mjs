import test from 'node:test';
import assert from 'node:assert/strict';
import { transferSizeMatrix } from '../shared/transfer-size-matrix.js';

const stores = ['A', 'B', 'C'].map(storeId => ({ storeId }));
const position = (storeId, size, goodUnits, units90) => ({ storeId, serie: 'MODEL', size, stockUnits: goodUnits, goodUnits, units90 });
test('recommends the matching size, including a receiver with zero stock', () => {
  const rows = [position('A', '006', 100, 0), position('B', '006', 0, 90), position('C', '006', 20, 90), position('A', '007', 80, 0)];
  const matrix = transferSizeMatrix(rows, 'MODEL', stores, ['A']);
  assert.equal(matrix[0].best, 'B');
  assert.deepEqual(matrix[0].cells[1].routes, [{ source: 'A', quantity: 60 }]);
  assert.equal(matrix[1].best, '');
  assert.equal(matrix[1].cells[1].missing, true);
});
test('respects origin access, usable stock and the 90 day excess threshold', () => {
  const rows = [position('A', '006', 90, 90), position('B', '006', 0, 90), position('C', '006', 200, 90)];
  assert.equal(transferSizeMatrix(rows, 'MODEL', stores, ['A'])[0].best, '');
  assert.equal(transferSizeMatrix(rows, 'MODEL', stores, ['C'], 'A')[0].best, '');
  const matrix = transferSizeMatrix(rows, 'MODEL', stores, ['C']);
  assert.equal(matrix[0].best, 'B');
  assert.equal(matrix[0].cells[1].routes[0].quantity, 60);
});
test('does not recommend stores without sales or treat missing data as a stockout', () => {
  const matrix = transferSizeMatrix([position('A', '006', 100, 0), position('B', '006', 0, 0)], 'MODEL', stores, ['A']);
  assert.equal(matrix[0].best, '');
  assert.equal(matrix[0].cells[2].state, 'missing');
  assert.deepEqual(transferSizeMatrix([{ ...position('A', '006', 100, 0), serie: 'S/C' }], 'S/C', stores, ['A']), []);
});
