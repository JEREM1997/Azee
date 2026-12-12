import test from 'node:test';
import assert from 'node:assert/strict';
import { incompleteStoreIds, reminderDate } from '../../../supabase/functions/entry-reminders/reminders.ts';

test('incompleteStoreIds flags unconfirmed or unfilled deliveries, skips Manor and empty ones', () => {
  const ok = { received: 5, waste: 1 };
  const ids = incompleteStoreIds([
    { store_id: 'a', delivery_confirmed: true, waste_reported: true, production_items: [ok], box_productions: [] },
    { store_id: 'b', delivery_confirmed: true, waste_reported: false, production_items: [ok], box_productions: [] },
    { store_id: 'c', delivery_confirmed: true, waste_reported: true, production_items: [], box_productions: [{ received: 2, waste: null }] },
    { store_id: 'd', delivery_confirmed: false, waste_reported: false, production_items: [], box_productions: [] },
    { store_id: 'manor', delivery_confirmed: false, waste_reported: false, production_items: [ok], box_productions: [] },
  ], ['manor']);
  assert.deepEqual(ids, ['b', 'c']);
});

test('reminderDate is two days back in Swiss time', () => {
  assert.equal(reminderDate(new Date('2026-12-14T08:00:00Z')), '2026-12-12');
  assert.equal(reminderDate(new Date('2026-12-13T23:30:00Z')), '2026-12-12'); // already the 14th in Zurich
});
