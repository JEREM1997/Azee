// Which deliveries still miss their reception / waste entry, per store.
// A delivery is complete when the shop confirmed it, reported waste, and every line has received + waste.
export interface StoreCompleteness {
  storeId: string;
  storeName: string;
  deliveries: number;
  complete: number;
  missingDates: string[];
}

export function computeEntryCompleteness(plans: any[], from: string, before: string): StoreCompleteness[] {
  const byStore = new Map<string, StoreCompleteness>();
  for (const plan of plans || []) {
    // plan.stores has approved customer orders merged in (no reception/waste to enter);
    // delivery_entries keeps plan deliveries separate, like the statistics engine uses them.
    const entries = Array.isArray(plan?.delivery_entries) && plan.delivery_entries.length ? plan.delivery_entries : plan?.stores || [];
    for (const store of entries) {
      if (store.source_type === 'order') continue;
      const date: string | undefined = (store.delivery_date || store.deliverydate || plan.date)?.slice(0, 10);
      const lines = [...(store.production_items || []), ...(store.box_productions || [])];
      // Only past sales days with something delivered can be checked.
      if (!date || date < from || date >= before || !lines.length) continue;
      const row: StoreCompleteness = byStore.get(store.store_id) ?? { storeId: store.store_id, storeName: store.store_name, deliveries: 0, complete: 0, missingDates: [] };
      row.deliveries++;
      const filled = lines.every((l: any) => l.received != null && l.waste != null);
      if (store.delivery_confirmed && store.waste_reported && filled) row.complete++;
      else row.missingDates.push(date);
      byStore.set(store.store_id, row);
    }
  }
  return [...byStore.values()]
    .map(r => ({ ...r, missingDates: [...new Set(r.missingDates)].sort() }))
    .sort((a, b) => (b.deliveries - b.complete) - (a.deliveries - a.complete) || a.storeName.localeCompare(b.storeName));
}
