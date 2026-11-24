/**
 * What the body chart shows on each segment — derived from the payload, never stored.
 *
 * Owner decisions (2026-11-24, plan "Build plan from 2026-11-24"):
 * - colour = symptom type; strength = how recent (today's primary strongest, then today's secondary and
 *   marked areas, then past pain episodes within a year, then older ones);
 * - past surgery / injury = a muted line pattern on the segment, lighter when older;
 * - key findings = one dot each, on the primary complaint's segments.
 * The chart draws exactly what this returns; it never decides anything clinical itself.
 */
import { CHART_SYMPTOMS, type AssessmentPayloadV14, type ChartSymptom } from './payload';
import { MIDLINE_SEGMENTS, REGION_TO_SEGMENTS, segmentKeysForRegion } from './bodyChartSegments';
import { collectKeyFindings } from './keyFindings';

/** Strongest first. */
export const FILL_STRENGTHS = ['primary', 'current', 'recent', 'older'] as const;
export type FillStrength = (typeof FILL_STRENGTHS)[number];

export interface SegmentFill {
  symptom: ChartSymptom;
  strength: FillStrength;
}
export interface SegmentHistory {
  /** Surgery wins the pattern when a segment has both. */
  pattern: 'surgery' | 'injury';
  strength: 'recent' | 'older';
}
export interface SegmentLayer {
  /** The primary complaint's region: drawn with the primary outline even before a symptom is chosen. */
  primary?: boolean;
  fill?: SegmentFill;
  history?: SegmentHistory;
  /** Key-finding texts placed on this segment (one dot each). */
  findings: string[];
  /** Everything recorded here, for the detail card, in a stable order. */
  items: { layer: 'complaint' | 'history' | 'finding'; text: string }[];
}

/** A past pain episode counts as "recent" within this many months. */
export const RECENT_PAIN_MONTHS = 12;
/** A past surgery or injury draws at full strength within this many months. */
export const RECENT_EVENT_MONTHS = 36;

const isChartSymptom = (s: string): s is ChartSymptom => (CHART_SYMPTOMS as readonly string[]).includes(s);
const firstChartSymptom = (list: readonly string[] | undefined): ChartSymptom | undefined =>
  (list ?? []).find(isChartSymptom);

/** Whole months from a partial ISO date (`YYYY`, `YYYY-MM`, `YYYY-MM-DD`) to `today` (`YYYY-MM-DD`).
 *  A missing month counts as January of that year (the oldest reading, so nothing looks newer than it is).
 *  Undated or unreadable → Infinity (treated as old). */
export function monthsAgo(date: string | undefined, today: string): number {
  const m = /^(\d{4})(?:-(\d{2}))?/.exec((date ?? '').trim());
  const t = /^(\d{4})-(\d{2})/.exec(today);
  if (!m || !t) return Infinity;
  const months = (Number(t[1]) - Number(m[1])) * 12 + (Number(t[2]) - Number(m[2] ?? '01'));
  return Math.max(0, months);
}

const strengthRank = (s: FillStrength) => FILL_STRENGTHS.indexOf(s);

/** Segments for a region and side. A one-sided limb region does not take the shared midline segment
 *  (a left hip complaint must not colour the whole pelvis); the midline one is used for spine / head regions,
 *  and for a limb region only when the side is bilateral or not set. */
export function chartKeysFor(region: string, side?: string): string[] {
  const keys = segmentKeysForRegion(region, side);
  const codes = REGION_TO_SEGMENTS[region as keyof typeof REGION_TO_SEGMENTS] ?? [];
  const limb = codes.some((c) => !MIDLINE_SEGMENTS.has(c));
  if (limb && (side === 'Left' || side === 'Right')) return keys.filter((k) => !k.endsWith('|N/A'));
  return keys;
}

export function chartLayers(p: AssessmentPayloadV14, today: string): Map<string, SegmentLayer> {
  const out = new Map<string, SegmentLayer>();
  const at = (key: string): SegmentLayer => {
    let l = out.get(key);
    if (!l) {
      l = { findings: [], items: [] };
      out.set(key, l);
    }
    return l;
  };
  const paint = (keys: string[], fill: SegmentFill, text: string) => {
    for (const k of keys) {
      const l = at(k);
      if (!l.fill || strengthRank(fill.strength) < strengthRank(l.fill.strength)) l.fill = fill;
      l.items.push({ layer: 'complaint', text });
    }
  };
  const cc = p.chiefComplaint;

  // 1. Primary complaint
  const primaryKeys = cc.anatomicalRegion ? chartKeysFor(cc.anatomicalRegion, cc.side) : [];
  // The outline shows as soon as a region is chosen, so "Set as primary" gives feedback before a symptom is picked;
  // the colour comes only with a chart symptom (no symptom = no colour).
  for (const k of primaryKeys) at(k).primary = true;
  const primarySymptom = firstChartSymptom(cc.primaryComplaint);
  if (primaryKeys.length && primarySymptom) {
    const nrs = cc.painProfile?.nrs.current;
    const syms = (cc.primaryComplaint ?? []).join(', ');
    paint(primaryKeys, { symptom: primarySymptom, strength: 'primary' },
      `Primary complaint · ${syms}${nrs !== undefined ? ` · NRS ${nrs}/10` : ''}`);
  }

  // 2. Secondary complaints and "Mark symptom here" marks (today)
  for (const s of cc.secondaryComplaints ?? []) {
    const sym = firstChartSymptom(s.symptoms);
    if (!s.region || !sym) continue;
    paint(chartKeysFor(s.region, s.side), { symptom: sym, strength: 'current' },
      `Secondary complaint · ${(s.symptoms ?? []).join(', ')}`);
  }
  for (const m of p.bodyChart.segments ?? []) {
    if (!isChartSymptom(m.symptom)) continue;
    paint([m.segment], { symptom: m.symptom, strength: 'current' },
      `Marked here · ${m.symptom}${m.note ? ` · ${m.note}` : ''}`);
  }

  // 3. Past pain episodes fade with age (they are pain)
  for (const r of p.history.previousPainHistory ?? []) {
    const region = typeof r.region === 'string' ? r.region : '';
    if (!region || region === 'Other') continue;
    const side = typeof r.side === 'string' ? r.side : undefined;
    const date = typeof r.date === 'string' ? r.date : undefined;
    const age = monthsAgo(date, today);
    paint(chartKeysFor(region, side), { symptom: 'Pain', strength: age <= RECENT_PAIN_MONTHS ? 'recent' : 'older' },
      `Past pain episode${date ? ` · ${date.slice(0, 4)}` : ''}`);
  }

  // 4. Past surgery / injury: a pattern, surgery over injury, newest strength wins
  const event = (kind: 'surgery' | 'injury', rows: { region?: string; side?: string; date?: string; detail?: string; procedure?: string; nature?: string }[]) => {
    for (const r of rows) {
      if (!r.region || r.region === 'Other') continue;
      const strength = monthsAgo(r.date, today) <= RECENT_EVENT_MONTHS ? 'recent' : 'older';
      const what = (r.detail || r.procedure || r.nature || '').trim();
      for (const k of chartKeysFor(r.region, r.side)) {
        const l = at(k);
        const prev = l.history;
        const pattern = prev?.pattern === 'surgery' || kind === 'surgery' ? 'surgery' : 'injury';
        l.history = { pattern, strength: prev?.strength === 'recent' || strength === 'recent' ? 'recent' : 'older' };
        l.items.push({ layer: 'history', text: `${kind === 'surgery' ? 'Surgery' : 'Injury'}${what ? ` · ${what}` : ''}${r.date ? ` · ${r.date.slice(0, 4)}` : ''}` });
      }
    }
  };
  event('surgery', p.history.surgeries ?? []);
  event('injury', p.history.traumas ?? []);

  // 5. Key findings sit on the primary complaint's segments: the exam rows belong to that region.
  //    (When "+ Another region" exams exist, their findings will carry their own region.)
  const findings = collectKeyFindings(p).filter((f) => f.kind === 'rom' || f.kind === 'mmt' || f.kind === 'test');
  if (primaryKeys.length) {
    for (const k of primaryKeys) {
      const l = at(k);
      for (const f of findings) {
        l.findings.push(f.text);
        l.items.push({ layer: 'finding', text: f.text });
      }
    }
  }
  return out;
}
