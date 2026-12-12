import { createClient } from 'npm:@supabase/supabase-js@2.39.7';
import { resolveKkOpsAuthorization } from '../_shared/authorization.ts';
import { MANOR_STORES, findPriceAlerts, parseManorCsv } from './parse.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-import-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

// Body: the raw Manor CSV text. Auth: an admin KKOPS session, or the MANOR_IMPORT_SECRET header (email automation).
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  try {
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const secret = Deno.env.get('MANOR_IMPORT_SECRET');
    if (!(secret && req.headers.get('x-import-secret') === secret)) {
      const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
      const { data: { user } } = await supabase.auth.getUser(token);
      if (!user) return json({ error: 'Non authentifié' }, 401);
      const { data: roleRow } = await supabase.from('user_roles').select('role, store_ids').eq('id', user.id).maybeSingle();
      if (resolveKkOpsAuthorization(roleRow, user).role !== 'admin') return json({ error: 'Réservé aux admins' }, 403);
    }

    const csv = await req.text();
    const sales = parseManorCsv(csv);
    const alerts = findPriceAlerts(csv);
    let updated = 0;
    const missing: string[] = [];

    // Manor only lists boxes that sold: every box delivered to the 8 shops on a day covered by the file
    // but absent from it sold 0, otherwise the forecast would read the empty row as "all sold".
    for (const date of new Set(sales.map(s => s.date))) {
      const { data: rows, error } = await supabase
        .from('box_productions')
        .select('id, box_id, quantity, received, store_production_id, store_productions!inner(store_id, delivery_date)')
        .in('store_productions.store_id', Object.values(MANOR_STORES))
        .eq('store_productions.delivery_date', date);
      if (error) throw error;

      const left = new Map(sales.filter(s => s.date === date).map(s => [`${s.storeId}|${s.boxId}`, s.sold]));
      const seen = new Set<string>();
      const deliveries = new Set<string>();
      const rowsLeft = new Map<string, number>();
      for (const row of rows ?? []) {
        const key = `${(row.store_productions as any).store_id}|${row.box_id}`;
        rowsLeft.set(key, (rowsLeft.get(key) ?? 0) + 1);
      }
      // One delivery per store and day is expected; if several exist, sales fill them in order.
      for (const row of rows ?? []) {
        const key = `${(row.store_productions as any).store_id}|${row.box_id}`;
        seen.add(key);
        deliveries.add(row.store_production_id);
        rowsLeft.set(key, rowsLeft.get(key)! - 1);
        const planned = row.received ?? row.quantity ?? 0;
        // Manor sold more than planned: more was actually put on the shelf, so reception = sold (business rule).
        const soldHere = rowsLeft.get(key) === 0 ? (left.get(key) ?? 0) : Math.min(left.get(key) ?? 0, planned);
        const received = Math.max(planned, soldHere);
        if (left.has(key)) left.set(key, left.get(key)! - soldHere);
        const { error: upErr } = await supabase
          .from('box_productions')
          .update({ received, waste: received - soldHere })
          .eq('id', row.id);
        if (upErr) throw upErr;
        updated++;
      }
      // Statistics ignore deliveries that are not confirmed with waste reported, as a shop would do in the app.
      if (deliveries.size) {
        const { error: flagErr } = await supabase.from('store_productions')
          .update({ delivery_confirmed: true, waste_reported: true }).in('id', [...deliveries]);
        if (flagErr) throw flagErr;
      }
      for (const [key, sold] of left) if (!seen.has(key)) missing.push(`${date} ${key} (vendu ${sold}, pas de livraison)`);
    }

    return json({ lines: sales.length, updated, missing, alerts });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Erreur inconnue' }, 400);
  }
});
