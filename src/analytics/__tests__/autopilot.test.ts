import test from 'node:test';
import assert from 'node:assert/strict';
import { autopilotQuantity } from '../autopilot.ts';

const days = (rows: Array<[number, number]>) => rows.map(([received, waste]) => ({ received, waste }));

test('Manor box of 2: 4 delivered, ~1.7 sold → steps down to 3 (max -25 % per day)', () => {
  const r = autopilotQuantity(days([[4, 2], [4, 3], [4, 2], [4, 2]]), 'box')!;
  assert.equal(r.recommended, 3);
});

test('box reaches its 20 % waste target once close to it', () => {
  const r = autopilotQuantity(days([[2, 0], [2, 1], [2, 0], [2, 0]]), 'box')!;
  // demand ≈ (2.3+1+2.3+2.3)/4 = 1.98 → /0.8 = 2.5 → 2 (minimum 2 since it sells ≥ 1 a day)
  assert.equal(r.recommended, 2);
});

test('box selling less than one a day may go down to 1', () => {
  const r = autopilotQuantity(days([[2, 2], [2, 1], [2, 2], [2, 1]]), 'box')!;
  assert.equal(r.recommended, 1);
});

test('frequent sell-outs raise a doughnut quantity, kept even and capped at +30 %', () => {
  const r = autopilotQuantity(days([[10, 0], [10, 0], [10, 1]]), 'variety')!;
  assert.equal(r.recommended, 14);
  assert.equal(r.recommended % 2, 0);
});

test('doughnut never goes under 4 and no history gives no proposal', () => {
  assert.equal(autopilotQuantity(days([[4, 4], [4, 3]]), 'variety')!.recommended, 4);
  assert.equal(autopilotQuantity([], 'box'), null);
});
