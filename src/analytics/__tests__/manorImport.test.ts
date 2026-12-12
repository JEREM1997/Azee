import test from 'node:test';
import assert from 'node:assert/strict';
import { parseManorCsv, findPriceAlerts, MANOR_STORES, MANOR_BOXES } from '../../../supabase/functions/import-manor-sales/parse.ts';

const csv = [
  'LOCATION_ID;LOCATION_GLN;SLSRPT_ID;MPC_LEVEL_3;MPC_LEVEL_4;PERIOD_FROM;PERIOD_TO;CUSTOMER_ITEM_ID;BRAND_ID;VENDOR_ITEM_ID;EAN_CODE;SALES_QUANTITY;REALIZED_SALES_PRICE;',
  '="BASS";="1";="X";="245";="2283";="05.12.2026";="05.12.2026";="1";="NA";;="7649995019203";="6.00";="52.50";',
  '="BASS";="1";="X";="245";="2283";="05.12.2026";="05.12.2026";="1";="NA";;="7649995019203";="2.00";="17.50";',
  '="CHAS";="1";="X";="245";="2283";="05.12.2026";="05.12.2026";="1";="NA";="Boite de 6 Original";="7649995019036";="6.00";="107.05";',
  '="SINS";="1";="X";="245";="2283";="05.12.2026";="05.12.2026";="1";="NA";="Boite de 6 Original";="7649995019036";="1.00";="17.90";',
  '="LUGS";="1";="X";="245";="2283";="30.11.2026";="06.12.2026";="1";="NA";;="7649995019203";="40.00";="356.00";',
].join('\r\n');

test('parseManorCsv keeps only the 8 box shops, sums duplicates, converts dates', () => {
  const sales = parseManorCsv(csv);
  assert.deepEqual(sales, [
    { storeId: MANOR_STORES.BASS, boxId: MANOR_BOXES['7649995019203'], date: '2026-12-05', sold: 8 },
    { storeId: MANOR_STORES.SINS, boxId: MANOR_BOXES['7649995019036'], date: '2026-12-05', sold: 1 },
  ]);
});

test('findPriceAlerts flags box sales paid more than 15% under the public price, in every Manor shop', () => {
  const head = 'LOCATION_ID;LOCATION_GLN;SLSRPT_ID;MPC_LEVEL_3;MPC_LEVEL_4;PERIOD_FROM;PERIOD_TO;CUSTOMER_ITEM_ID;BRAND_ID;VENDOR_ITEM_ID;EAN_CODE;SALES_QUANTITY;REALIZED_SALES_PRICE;';
  const row = (loc: string, ean: string, qty: string, price: string, to = '07.11.2026') =>
    `="${loc}";="1";="X";="245";="2283";="07.11.2026";="${to}";="1";="NA";;="${ean}";="${qty}";="${price}";`;
  const alerts = findPriceAlerts([head,
    row('BASS', '7649995019043', '4.00', '4.40'),   // 1,10 per Assortis: flagged
    row('GENS', '7649995019043', '3.00', '45.80'),  // other Manor shops are checked too
    row('SIES', '7649995019036', '2.00', '34.00'),  // small discount: ok
    row('LUGS', '7649995019203', '1.00', '0.50', '13.11.2026'), // weekly line: ignored
  ].join('\n'));
  assert.equal(alerts.length, 2);
  assert.match(alerts[0], /07\.11, Bâle : 4 × Boîte de 6 Assortis encaissé 4,40 CHF au lieu de 91,60/);
  assert.match(alerts[1], /Genève/);
});
