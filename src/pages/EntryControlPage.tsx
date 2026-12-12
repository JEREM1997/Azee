import React, { useEffect, useMemo, useState } from 'react';
import { ClipboardCheck, RefreshCw } from 'lucide-react';
import { productionService } from '../services/productionService';
import { apiService } from '../services/apiService';
import { computeEntryCompleteness, StoreCompleteness } from '../analytics/entryCompleteness';
import { addDays, toIsoDate } from '../analytics/salesDate';
import { MetricStrip, PageError, PageHeader } from '../components/PageExperience';
import ContentSkeleton from '../components/ContentSkeleton';

const fmt = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;
const inputClass = 'w-full rounded-md border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-krispy-green focus:outline-none focus:ring-1 focus:ring-krispy-green';

const EntryControlPage: React.FC = () => {
  const today = toIsoDate(new Date());
  const [start, setStart] = useState(addDays(today, -30));
  const [end, setEnd] = useState(addDays(today, -1));
  const [rows, setRows] = useState<StoreCompleteness[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [emails, setEmails] = useState<Record<string, string>>({});
  const [savedEmails, setSavedEmails] = useState<Record<string, string>>({});
  const [justSaved, setJustSaved] = useState<string | null>(null);

  const saveEmail = async (storeId: string) => {
    const email = (emails[storeId] || '').trim();
    if (email === (savedEmails[storeId] || '')) return;
    try {
      await apiService.invoke('entry-reminders', { action: 'set-email', storeId, email });
      setSavedEmails(prev => ({ ...prev, [storeId]: email }));
      setJustSaved(storeId);
      setTimeout(() => setJustSaved(cur => (cur === storeId ? null : cur)), 2500);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Impossible d'enregistrer l'email");
      setEmails(prev => ({ ...prev, [storeId]: savedEmails[storeId] || '' }));
    }
  };

  const load = async () => {
    try {
      setLoading(true);
      setError(null);
      // Deliveries are dated the day after production, so start one day earlier.
      const plans = await productionService.getProductionPlans(addDays(start, -1), end, true);
      const before = addDays(end, 1) < today ? addDays(end, 1) : today;
      setRows(computeEntryCompleteness(plans, start, before));
      const { data } = await apiService.invoke<{ emails: Record<string, string> }>('entry-reminders', {});
      setEmails(data?.emails || {});
      setSavedEmails(data?.emails || {});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger les livraisons');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const totals = useMemo(() => {
    const all = rows || [];
    const deliveries = all.reduce((s, r) => s + r.deliveries, 0);
    const complete = all.reduce((s, r) => s + r.complete, 0);
    return { deliveries, complete, late: all.filter(r => r.complete < r.deliveries).length };
  }, [rows]);

  if (!rows && loading) return <ContentSkeleton variant="table" label="Chargement des saisies…" />;

  return (
    <div className="px-4 sm:px-0">
      <PageHeader eyebrow="Qualité des données" title="Contrôle des saisies"
        description="Réceptions et déchets non saisis par magasin. Sans ces saisies, les statistiques et la prévision IA ignorent la livraison. Un email de rappel part 48 h après une livraison incomplète."
        icon={ClipboardCheck}
        actions={<button onClick={load} disabled={loading} className="mt-4 inline-flex items-center rounded-md bg-krispy-green px-4 py-2 text-sm font-medium text-white hover:bg-krispy-green-dark disabled:opacity-50 sm:mt-0">
          <RefreshCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />Actualiser</button>} />

      <div className="mt-6 grid grid-cols-1 gap-4 rounded-lg border border-gray-200 bg-white p-4 shadow-sm sm:grid-cols-3">
        <label className="text-sm font-medium text-gray-700">Du<input type="date" value={start} max={end} onChange={e => setStart(e.target.value)} className={`mt-1 ${inputClass}`} /></label>
        <label className="text-sm font-medium text-gray-700">Au<input type="date" value={end} min={start} onChange={e => setEnd(e.target.value)} className={`mt-1 ${inputClass}`} /></label>
        <div className="flex items-end"><button onClick={load} disabled={loading} className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">Appliquer</button></div>
      </div>

      {error ? <div className="mt-6"><PageError message={error} onRetry={load} /></div> : <>
        <div className="mt-6"><MetricStrip items={[
          { label: 'Livraisons', value: totals.deliveries },
          { label: 'Complètes', value: totals.deliveries ? `${Math.round(totals.complete / totals.deliveries * 100)} %` : '–', detail: `${totals.complete} sur ${totals.deliveries}`, tone: 'green' },
          { label: 'À compléter', value: totals.deliveries - totals.complete, tone: totals.deliveries > totals.complete ? 'red' : 'green' },
          { label: 'Magasins à relancer', value: totals.late, tone: totals.late ? 'amber' : 'green' },
        ]} /></div>

        <div className="mt-6 overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="responsive-table min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50"><tr>
                {['Magasin', 'Livraisons', 'Complètes', 'Incomplètes', 'Jours à compléter', 'Email de rappel'].map(h =>
                  <th key={h} className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">{h}</th>)}
              </tr></thead>
              <tbody className="divide-y divide-gray-200 bg-white">
                {!rows?.length && <tr><td colSpan={6} className="px-4 py-8 text-center text-sm text-gray-500">Aucune livraison sur cette période.</td></tr>}
                {rows?.map(r => {
                  const missing = r.deliveries - r.complete;
                  return <tr key={r.storeId} className={missing ? 'bg-red-50/40' : ''}>
                    <td data-label="Magasin" className="px-4 py-3 text-sm font-medium text-gray-900">{r.storeName}</td>
                    <td data-label="Livraisons" className="px-4 py-3 text-sm text-gray-700">{r.deliveries}</td>
                    <td data-label="Complètes" className="px-4 py-3 text-sm text-gray-700">{r.complete}</td>
                    <td data-label="Incomplètes" className={`px-4 py-3 text-sm font-semibold ${missing ? 'text-krispy-red' : 'text-krispy-green'}`}>{missing || '✓'}</td>
                    <td data-label="Jours à compléter" className="px-4 py-3 text-sm">
                      <div className="flex flex-wrap gap-1">{r.missingDates.map(d =>
                        <span key={d} className="rounded bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-700">{fmt(d)}</span>)}</div>
                    </td>
                    <td data-label="Email de rappel" className="px-4 py-3 text-sm">
                      <input type="email" value={emails[r.storeId] || ''} placeholder="Pas de rappel"
                        aria-label={`Email de rappel ${r.storeName}`}
                        onChange={e => setEmails(prev => ({ ...prev, [r.storeId]: e.target.value }))}
                        onBlur={() => saveEmail(r.storeId)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                        className={`${inputClass} min-w-[200px]`} />
                      {justSaved === r.storeId && <p role="status" className="mt-1 text-xs font-medium text-krispy-green">✓ Enregistré</p>}
                    </td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
        </div>
      </>}
    </div>
  );
};

export default EntryControlPage;
