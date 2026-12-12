import { createClient } from 'npm:@supabase/supabase-js@2.39.7';
import { resolveKkOpsAuthorization } from '../_shared/authorization.ts';
import { MANOR_STORES } from '../import-manor-sales/parse.ts';
import { incompleteStoreIds, reminderDate } from './reminders.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-import-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Secret header (Google Apps Script): list the shops to remind. Admin session: read or set each shop's reminder email.
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  try {
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const secret = Deno.env.get('MANOR_IMPORT_SECRET');

    if (secret && req.headers.get('x-import-secret') === secret) {
      const date = reminderDate(new Date());
      const { data: rows, error } = await supabase.from('store_productions')
        .select('store_id, delivery_confirmed, waste_reported, production_items(received, waste), box_productions(received, waste)')
        .eq('delivery_date', date);
      if (error) throw error;
      // The 8 Manor box shops are filled by the daily Manor import, not by a person.
      const ids = incompleteStoreIds(rows ?? [], Object.values(MANOR_STORES));
      const { data: stores, error: sErr } = ids.length
        ? await supabase.from('stores').select('id, name, reminder_email').in('id', ids)
        : { data: [], error: null };
      if (sErr) throw sErr;
      return json({
        date,
        reminders: (stores ?? []).filter(s => s.reminder_email).map(s => ({ store: s.name, email: s.reminder_email })),
        noEmail: (stores ?? []).filter(s => !s.reminder_email).map(s => s.name),
      });
    }

    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: { user } } = await supabase.auth.getUser(token);
    if (!user) return json({ error: 'Non authentifié' }, 401);
    const { data: roleRow } = await supabase.from('user_roles').select('role, store_ids').eq('id', user.id).maybeSingle();
    if (resolveKkOpsAuthorization(roleRow, user).role !== 'admin') return json({ error: 'Réservé aux admins' }, 403);

    const body = await req.json().catch(() => ({}));
    if (body.action === 'set-email') {
      const email = typeof body.email === 'string' ? body.email.trim() : '';
      if (email && !EMAIL.test(email)) return json({ error: 'Adresse email invalide' }, 400);
      const { error } = await supabase.from('stores').update({ reminder_email: email || null }).eq('id', body.storeId);
      if (error) throw error;
      return json({ ok: true });
    }
    const { data, error } = await supabase.from('stores').select('id, reminder_email');
    if (error) throw error;
    return json({ emails: Object.fromEntries((data ?? []).map(s => [s.id, s.reminder_email ?? ''])) });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Erreur inconnue' }, 400);
  }
});
