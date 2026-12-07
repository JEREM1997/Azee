import test from 'node:test';
import assert from 'node:assert/strict';
import { parseManorCsv, MANOR_STORES, MANOR_BOXES } from '../../../supabase/functions/import-manor-sales/parse.ts';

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

test('parseManorCsv ignores the weekly consignment recap format', () => {
  assert.deepEqual(parseManorCsv('INVOICING_RECIPIENT;CUSTOMER;CONTACT_CUSTOMER;PERDIOD_FROM;EAN_CODE;ORDER_QUANTITY\n="1";="2";="BASS-245";="02.11.2026";="7649995019036";="4.000"'), []);
});
