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

// Public price per box (CHF). Update here when a price changes, or every sale will raise an alert.
export const MANOR_BOX_PRICES: Record<string, { name: string; price: number }> = {
  '7649995019203': { name: 'Boîte de 2 OG & Biscoff', price: 8.9 },
  '7649995019180': { name: 'Boîte de 2 OG & Chocolate', price: 7.9 },
  '7649995019197': { name: 'Boîte de 2 OG & Strawberry', price: 7.9 },
  '7649995019036': { name: 'Boîte de 6 OG', price: 17.9 },
  '7649995019043': { name: 'Boîte de 6 Assortis', price: 22.9 },
};
const SHOP_NAMES: Record<string, string> = {
  BASS: 'Bâle', BIES: 'Biel', FRIS: 'Fribourg', LUGS: 'Lugano', MARS: 'Marin', MONS: 'Monthey', SIES: 'Sierre',
  SINS: 'Sion', GENS: 'Genève', LAUS: 'Lausanne', VESS: 'Vésenaz', CHAS: 'Chavannes',
};
// Usual staff or small discounts stay above this share of the public price; below it, the sale is flagged.
const MIN_PRICE_SHARE = 0.85;

// Box sales of every Manor shop paid well under the public price (box scanned for something else, big markdown...).
export function findPriceAlerts(text: string): string[] {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
  if (!lines.length) return [];
  const header = lines[0].split(';').map(clean);
  const [iLoc, iDate, iDateTo, iEan, iQty, iPrice] =
    ['LOCATION_ID', 'PERIOD_FROM', 'PERIOD_TO', 'EAN_CODE', 'SALES_QUANTITY', 'REALIZED_SALES_PRICE'].map(n => header.indexOf(n));
  if ([iLoc, iDate, iDateTo, iEan, iQty, iPrice].some(i => i < 0)) return [];
  const chf = (n: number) => n.toFixed(2).replace('.', ',');
  const alerts: string[] = [];
  for (const line of lines.slice(1)) {
    const cells = line.split(';').map(clean);
    const box = MANOR_BOX_PRICES[cells[iEan]];
    const qty = Number(cells[iQty]);
    const paid = Number(cells[iPrice]);
    if (!box || cells[iDate] !== cells[iDateTo] || !(qty > 0) || !Number.isFinite(paid)) continue;
    const expected = qty * box.price;
    if (paid >= expected * MIN_PRICE_SHARE) continue;
    const shop = SHOP_NAMES[cells[iLoc]] ?? cells[iLoc];
    alerts.push(`${cells[iDate].slice(0, 5)}, ${shop} : ${qty} × ${box.name} encaissé ${chf(paid)} CHF au lieu de ${chf(expected)} (écart ${chf(expected - paid)} CHF)`);
  }
  return alerts;
}
