/**
 * Key Findings collector for the Clinical Impression strip and Objective fold/print summary.
 *
 * Ported from `clinical-note.html` `collect()` / `window.getKeyFindings` (lines 15414–15460).
 * Pure function over `AssessmentPayloadV14` — no DOM access.
 */
import type { AssessmentPayloadV14, RegionKey, RomRowV14, StrengthRowV14 } from './payload';
import { regionLabel } from './regions';
import { lowerFirst } from './sentences/secondary';
import { HHD_LSI_FLAG, ROM_GAP_FLAG, strengthLsi } from './symmetry';

function joinParts(items: readonly string[]): string {
  return items.filter(Boolean).join(' · ');
}

export interface KeyFinding {
  kind: 'subj' | 'rom' | 'mmt' | 'test' | 'mod';
  text: string;
}

export interface KeyFindingWithPhrase extends KeyFinding {
  phrase?: string;
  /** Region the finding's rows were examined under, when recorded (for the body chart). */
  region?: RegionKey;
}

const SIDE_SHORT: Readonly<Record<string, string>> = {
  Right: 'R',
  Left: 'L',
  Bilateral: 'Bilateral',
};

function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): [string, T[]][] {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = keyOf(item).trim();
    if (!k) continue;
    const list = map.get(k);
    if (list) list.push(item);
    else map.set(k, [item]);
  }
  return [...map.entries()];
}

export function collectKeyFindings(p: AssessmentPayloadV14): KeyFindingWithPhrase[] {
  const out: KeyFindingWithPhrase[] = [];
  const cc = p.chiefComplaint;

  // Subjective summary pill
  const side = cc.side ? (SIDE_SHORT[cc.side] ?? '') : '';
  const region = cc.anatomicalRegion ? regionLabel(cc.anatomicalRegion) : '';
  const nrs = cc.painProfile?.nrs.current;
  const subj = joinParts([
    [side, region].filter(Boolean).join(' '),
    cc.onset ?? '',
    nrs !== undefined ? `NRS ${nrs}/10` : '',
  ]);
  if (subj) out.push({ kind: 'subj', text: subj });

  // Range of motion: painful on any side OR bilateral active gap > ROM_GAP_FLAG (10°)
  for (const [name, rows] of groupBy<RomRowV14>(p.objective.rom ?? [], (r) => r.movement)) {
    const info = rows.map((row) => {
      const wnl = Boolean(row.full);
      const v = !wnl && typeof row.active === 'number' && Number.isFinite(row.active) ? row.active : null;
      const tag = row.side && row.side !== 'Value' ? row.side : '';
      return { tag, v, pain: Boolean(row.painful), wnl };
    });
    const nums = info.filter((i): i is typeof i & { v: number } => i.v !== null);
    const gap = nums.length === 2 ? Math.abs(nums[0].v - nums[1].v) : 0;
    const painful = info.some((i) => i.pain);
    if (!painful && !(gap > ROM_GAP_FLAG)) continue;

    const active = info.filter((i) => i.v !== null || i.wnl || i.pain);
    const body = active
      .map((i) => [i.tag, i.v !== null ? `${i.v}°` : i.wnl ? 'WNL' : '', i.pain ? '⚡' : ''].filter(Boolean).join(' '))
      .join(' · ');
    const phraseBody = active
      .map((i) =>
        [i.tag, i.v !== null ? `${i.v}°` : i.wnl ? 'WNL' : '', i.pain ? 'painful' : ''].filter(Boolean).join(' '),
      )
      .join(', ');

    out.push({
      kind: 'rom',
      region: rows.find((r) => r.region)?.region,
      text: `${name} ${body}${gap > ROM_GAP_FLAG ? ` (Δ${gap}°)` : ''}`,
      phrase: `${lowerFirst(name)} ${phraseBody}${gap > ROM_GAP_FLAG ? ` (${gap}° difference)` : ''}`,
    });
  }

  // Strength / MMT: dynamometer LSI < HHD_LSI_FLAG (90%) and/or MRC grade < 5 (unless gradeHidden)
  for (const [name, rows] of groupBy<StrengthRowV14>(p.objective.strength ?? [], (r) => r.muscle)) {
    const hasHhd = rows.some(
      (r) =>
        r.peak !== undefined ||
        (r.trials !== undefined && r.trials.length > 0) ||
        Boolean(r.gradeHidden),
    );
    if (hasHhd) {
      const lsi = strengthLsi(rows, cc.side);
      if (lsi && lsi.pct < HHD_LSI_FLAG) {
        out.push({
          kind: 'mmt',
          region: rows.find((r) => r.region)?.region,
          text: `${name} ${lsi.label} ${lsi.pct}%`,
          phrase: `${lowerFirst(name)} ${lsi.label} ${lsi.pct}%`,
        });
      }
      if (rows.some((r) => r.gradeHidden)) continue;
    }

    const weak = rows
      .map((row) => {
        const g = row.grade;
        if (!g) return null;
        const n = /^[0-5]/.test(g) ? Number(g[0]) : 5;
        if (n >= 5) return null;
        const tag = row.side && row.side !== 'Value' ? row.side : '';
        return `${tag ? `${tag} ` : ''}${g}/5`;
      })
      .filter((x): x is string => x !== null);

    if (weak.length) {
      out.push({
        kind: 'mmt',
        region: rows.find((r) => r.region)?.region,
        text: `${name} ${weak.join(' · ')}`,
        phrase: `${lowerFirst(name)} ${weak.join(', ')}`,
      });
    }
  }

  // Special tests: Positive
  for (const st of p.objective.specialTests ?? []) {
    const name = st.test.trim();
    if (name && st.result === 'Positive') {
      out.push({ kind: 'test', region: st.region, text: `${name} positive`, phrase: `${name} positive` });
    }
  }

  // Neurodynamic tests (owner, 2026-11-24): a positive one is a key finding, like a positive special test.
  // Not in the prototype, which never exported neurodynamics.
  for (const r of p.objective.neurodynamics ?? []) {
    const name = (r.name ?? '').trim();
    if (!name || !/^pos/i.test((r.value ?? '').trim())) continue;
    const label = `${name}${r.side ? ` ${r.side}` : ''} positive`;
    out.push({ kind: 'test', text: label, phrase: label });
  }

  return out;
}

export function keyFindings(p: AssessmentPayloadV14): KeyFinding[] {
  return collectKeyFindings(p).map(({ kind, text }) => ({ kind, text }));
}
