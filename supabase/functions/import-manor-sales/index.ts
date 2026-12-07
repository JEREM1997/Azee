import { createClient } from 'npm:@supabase/supabase-js@2.39.7';
import { resolveKkOpsAuthorization } from '../_shared/authorization.ts';
import { parseManorCsv } from './parse.ts';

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

    const sales = parseManorCsv(await req.text());
    let updated = 0;
    const missing: string[] = [];

    for (const s of sales) {
      const { data: rows, error } = await supabase
        .from('box_productions')
        .select('id, quantity, received, store_productions!inner(store_id, delivery_date)')
        .eq('store_productions.store_id', s.storeId)
        .eq('store_productions.delivery_date', s.date)
        .eq('box_id', s.boxId);
      if (error) throw error;
      if (!rows?.length) { missing.push(`${s.date} ${s.storeId} ${s.boxId} (vendu ${s.sold}, pas de livraison)`); continue; }

      // One delivery per store and day is expected; if several exist, sales fill them in order.
      let left = s.sold;
      for (const row of rows) {
        const received = row.received ?? row.quantity ?? 0;
        const soldHere = Math.min(left, received);
        left -= soldHere;
        const { error: upErr } = await supabase
          .from('box_productions')
          .update({ received, waste: received - soldHere })
          .eq('id', row.id);
        if (upErr) throw upErr;
        updated++;
      }
    }

    return json({ lines: sales.length, updated, missing });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Erreur inconnue' }, 400);
  }
});
