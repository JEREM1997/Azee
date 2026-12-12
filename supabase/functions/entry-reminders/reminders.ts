export interface DeliveryRow {
  store_id: string;
  delivery_confirmed: boolean | null;
  waste_reported: boolean | null;
  production_items: { received: number | null; waste: number | null }[] | null;
  box_productions: { received: number | null; waste: number | null }[] | null;
}

// Same rule as the "Contrôle des saisies" page: confirmed, waste reported, every line with received + waste.
export function incompleteStoreIds(rows: DeliveryRow[], skip: string[]): string[] {
  const ids = new Set<string>();
  for (const r of rows) {
    const lines = [...(r.production_items ?? []), ...(r.box_productions ?? [])];
    if (!lines.length || skip.includes(r.store_id)) continue;
    const filled = lines.every(l => l.received != null && l.waste != null);
    if (!(r.delivery_confirmed && r.waste_reported && filled)) ids.add(r.store_id);
  }
  return [...ids];
}

// Delivery date checked today: 48h after delivery, in Swiss time.
export function reminderDate(now: Date): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich' }).format(now);
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 2);
  return d.toISOString().slice(0, 10);
}
