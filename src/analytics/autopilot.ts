import { ANALYTICS_RULES } from './businessRules.ts';

// Quantity autopilot: size each store × product so that about `targetWaste` of it ends up unsold.
// history = same delivery weekday, most recent first, only days where received and waste are known.
export interface AutopilotDay { received: number; waste: number }
export interface AutopilotResult { predictedSales: number; recommended: number; reasoning: string }

export const AUTOPILOT_TARGET_WASTE = 0.2;
const STOCKOUT_DEMAND_UPLIFT = 1.15; // sold out = real demand was at least what was received

export function autopilotQuantity(
  history: AutopilotDay[],
  type: 'variety' | 'box',
  external = 1,
  targetWaste = AUTOPILOT_TARGET_WASTE,
): AutopilotResult | null {
  const days = history.filter(d => d.received > 0);
  if (!days.length) return null;

  const demand = days.map(d => (d.waste === 0 ? d.received * STOCKOUT_DEMAND_UPLIFT : d.received - d.waste));
  const avgDemand = (demand.reduce((s, v) => s + v, 0) / demand.length) * external;
  let target = avgDemand / (1 - targetWaste);

  // Move gradually from what was delivered last time, as the existing forecast rules require.
  const last = days[0].received;
  target = Math.min(Math.max(target, Math.floor(last * (1 - ANALYTICS_RULES.maxDecrease))), Math.ceil(last * (1 + ANALYTICS_RULES.maxIncrease)));

  let recommended: number;
  if (type === 'variety') {
    // Doughnuts are filled 2 by 2, minimum 4.
    recommended = Math.max(ANALYTICS_RULES.minimumVariety, Math.round(target));
    if (recommended % 2) recommended++;
  } else {
    // Boxes selling less than one a day may go down to 1 (validated with the business).
    recommended = Math.max(avgDemand < 1 ? 1 : ANALYTICS_RULES.minimumBox, Math.round(target));
  }

  const realizedWaste = days.reduce((s, d) => s + d.waste, 0) / days.reduce((s, d) => s + d.received, 0);
  const stockouts = days.filter(d => d.waste === 0).length;
  const reasoning = `Pilote ${Math.round(targetWaste * 100)} % déchets : demande moyenne ${avgDemand.toFixed(1)} sur ${days.length} ${days.length > 1 ? 'jours comparables' : 'jour comparable'}`
    + ` (déchets réels ${Math.round(realizedWaste * 100)} %${stockouts ? `, ${stockouts} rupture${stockouts > 1 ? 's' : ''}` : ''}) → ${recommended} au lieu de ${last}`;

  return { predictedSales: Math.round(avgDemand), recommended, reasoning };
}
