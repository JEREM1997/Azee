import test from 'node:test';
import assert from 'node:assert/strict';
import { computeEntryCompleteness } from '../entryCompleteness.ts';

const entry = (store_id: string, delivery_date: string, over: Record<string, unknown> = {}) => ({
  store_id, store_name: store_id, delivery_date, delivery_confirmed: true, waste_reported: true,
  production_items: [{ received: 4, waste: 1 }], box_productions: [{ received: 2, waste: 0 }], ...over,
});

test('computeEntryCompleteness flags unconfirmed or partially filled deliveries and skips today', () => {
  const plans = [{ date: '2026-12-01', stores: [
    entry('A', '2026-12-02'),
    entry('B', '2026-12-02', { waste_reported: false }),
    entry('B', '2026-12-03', { box_productions: [{ received: 2, waste: null }] }),
    entry('B', '2026-12-07'),
    entry('A', '2026-12-01', { waste_reported: false }),
    entry('C', '2026-12-02', { production_items: [], box_productions: [] }),
  ] }];
  assert.deepEqual(computeEntryCompleteness(plans, '2026-12-02', '2026-12-07'), [
    { storeId: 'B', storeName: 'B', deliveries: 2, complete: 0, missingDates: ['2026-12-02', '2026-12-03'] },
    { storeId: 'A', storeName: 'A', deliveries: 1, complete: 1, missingDates: [] },
  ]);
});

test('computeEntryCompleteness ignores approved customer orders merged into a delivery', () => {
  const plans = [{ date: '2026-11-26',
    stores: [entry('P', '2026-11-27', { production_items: [{ received: 4, waste: 1 }, { quantity: 6 }] })],
    delivery_entries: [
      { ...entry('P', '2026-11-27'), source_type: 'plan' },
      { ...entry('P', '2026-11-27', { production_items: [{ quantity: 6, received: 6, waste: 0 }] }), source_type: 'order' },
    ] }];
  assert.deepEqual(computeEntryCompleteness(plans, '2026-11-01', '2026-12-07'), [
    { storeId: 'P', storeName: 'P', deliveries: 1, complete: 1, missingDates: [] },
  ]);
});
