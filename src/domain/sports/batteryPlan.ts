/**
 * What the pathway phase asks for in the battery (spec section 4): which tests, and the LSI target per test.
 * Reads the phase template only; never stores anything.
 */
import { phaseDef } from './aclTemplate';
import { compare, effectiveGate, type Comparison, type GateDef, type Metric } from './gates';
import { libraryEntry } from './testLibrary';
import type { LsiTargetPct, PathwayKind, PhaseNumber } from './types';

function idsOf(m: Metric): string[] {
  switch (m.type) {
    case 'lsi': case 'landing': case 'fitness': return m.measureIds;
    case 'value': case 'involved': case 'deficit': return [m.measureId];
    default: return [];
  }
}

export interface PhaseBatteryItem {
  measureId: string;
  /** Needed by a gate (true) or only offered (false). */
  required: boolean;
}

/** The phase's tests that the battery can show (library tests and linked-card tests; questionnaires are left out). */
export function phaseBattery(kind: PathwayKind, phase: PhaseNumber): PhaseBatteryItem[] {
  const def = phaseDef(kind, phase);
  const seen = new Set<string>();
  const out: PhaseBatteryItem[] = [];
  const add = (id: string, required: boolean) => {
    if (seen.has(id) || !libraryEntry(id)) return;
    seen.add(id);
    out.push({ measureId: id, required });
  };
  for (const g of def.gates) for (const m of g.metrics) for (const id of idsOf(m)) add(id, true);
  for (const id of def.optionalMeasures) add(id, false);
  return out;
}

export interface LsiTarget {
  comparison: Comparison;
  threshold: number;
  text: string;
  /** True when the LSI meets the target. */
  met: (lsi: number) => boolean;
}

const SYMBOL: Record<Comparison, string> = { gte: '≥', gt: '>', lte: '≤', lt: '<', between: '' };

/** The LSI target the phase sets for a test (fresh gates only), or null. A return-to-sport gate follows the pathway's `lsiTarget` (90 or 95). */
export function lsiTargetFor(
  kind: PathwayKind, phase: PhaseNumber, measureId: string, fatigued = false, lsiTarget?: LsiTargetPct,
): LsiTarget | null {
  const found: GateDef | undefined = phaseDef(kind, phase).gates.find((g) =>
    g.metrics.some((m) => m.type === 'lsi' && m.measureIds.includes(measureId) && !!m.fatigued === fatigued),
  );
  if (!found) return null;
  const gate = effectiveGate(found, lsiTarget);
  return {
    comparison: gate.comparison,
    threshold: gate.threshold,
    text: `${SYMBOL[gate.comparison]} ${gate.threshold}%`,
    met: (lsi) => compare(lsi, gate.comparison, gate.threshold, gate.thresholdHigh),
  };
}
