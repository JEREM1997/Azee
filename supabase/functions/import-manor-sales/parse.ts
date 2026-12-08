// Manor daily sales report (SLSRPT, ";" separated, values wrapped as ="...").
// Only the 8 box-of-2 Manor shops delivered by Manor are imported: the other Manor shops fill KKOPS themselves.
export const MANOR_STORES: Record<string, string> = {
  BASS: '735659a3-52be-426a-8e98-28b0b7782bb6', // Manor - Bâle
  BIES: '1c78c747-09e0-4d75-8d5b-8cbfd7807840', // Manor - Biel
  FRIS: '10c600b5-1fa6-40d8-9bc9-e3b1188ad485', // Manor - Fribourg
  LUGS: '301e28e0-3a65-4318-b4ef-d4a8b860649c', // Manor - Lugano
  MARS: 'c45023f9-bbd8-4445-9002-cd320f16ac8e', // Manor - Marin
  MONS: 'e7ec4cad-8bc2-4680-85aa-b2928a6d2865', // Manor - Monthey
  SIES: '09850426-80cd-4715-bab3-1568985d1006', // Manor - Sierre
  SINS: '6a645b3d-15f7-4b58-83ed-c984cdf4eb63', // Manor - Sion
};

export const MANOR_BOXES: Record<string, string> = {
  '7649995019203': '19960242-bb09-484d-aacb-842c298bb3d6', // Boîte de 2 - OG & Biscoff
  '7649995019180': '1202023a-d0a1-4960-abd2-ba2ff27d084a', // Boîte de 2 - OG & Chocolate
  '7649995019197': '30ed09f9-a8d7-4bf1-a437-e5885610052b', // Boîte de 2 - OG & Strawberry
  '7649995019036': '56db66c5-bae4-4116-8990-190780f5703e', // Boîte de 6 OG
  '7649995019043': '1e24ce2b-6323-4ae6-aed1-87a23b204627', // Boîte de 6 Assortis
};

export interface ManorSale { storeId: string; boxId: string; date: string; sold: number }

const clean = (v: string) => v.trim().replace(/^="?|"$/g, '');

export function parseManorCsv(text: string): ManorSale[] {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
  if (!lines.length) return [];
  const header = lines[0].split(';').map(clean);
  // Other Manor reports (e.g. the weekly consignment recap) have no LOCATION_ID: nothing to import, not an error.
  if (!header.includes('LOCATION_ID')) return [];
  const col = (name: string) => {
    const i = header.indexOf(name);
    if (i < 0) throw new Error(`Colonne manquante dans le fichier Manor : ${name}`);
    return i;
  };
  const [iLoc, iDate, iDateTo, iEan, iQty] = ['LOCATION_ID', 'PERIOD_FROM', 'PERIOD_TO', 'EAN_CODE', 'SALES_QUANTITY'].map(col);

  const totals = new Map<string, ManorSale>();
  for (const line of lines.slice(1)) {
    const cells = line.split(';').map(clean);
    const storeId = MANOR_STORES[cells[iLoc]];
    const boxId = MANOR_BOXES[cells[iEan]];
    // Weekly recap lines span several days (PERIOD_FROM != PERIOD_TO): skip them, daily files already hold those sales.
    if (!storeId || !boxId || cells[iDate] !== cells[iDateTo]) continue;
    const m = cells[iDate].match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    const sold = Number(cells[iQty]);
    if (!m || !Number.isFinite(sold)) throw new Error(`Ligne Manor illisible : ${line}`);
    const date = `${m[3]}-${m[2]}-${m[1]}`;
    const key = `${storeId}|${boxId}|${date}`;
    const prev = totals.get(key);
    if (prev) prev.sold += sold; else totals.set(key, { storeId, boxId, date, sold });
  }
  return [...totals.values()];
}
