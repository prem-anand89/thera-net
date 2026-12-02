/**
 * What the body chart shows on each segment — derived from the payload, never stored.
 *
 * Owner decisions (2026-11-24, plan "Build plan from 2026-11-24"):
 * - colour = symptom type; strength = how recent (today's primary strongest, then today's secondary and
 *   marked areas, then past pain episodes within a year, then older ones);
 * - past surgery / injury = a muted line pattern on the segment, lighter when older;
 * - key findings = one count pill per segment, anchored to each finding's own region and side.
 * The chart draws exactly what this returns; it never decides anything clinical itself.
 */
import { CHART_SYMPTOMS, type AssessmentPayloadV14, type ChartSymptom, type RegionKey, type Side } from './payload';
import { MIDLINE_SEGMENTS, REGION_TO_SEGMENTS, segmentKeysForRegion } from './bodyChartSegments';
import { collectKeyFindings } from './keyFindings';
import { cleanAreas, COMPLAINT_AREAS, radiationPath, type StecSegment } from './complaintAreas';
import type { ComplaintAreaKey, ComplaintSiteV14 } from './payload';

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
  /** Radiating pain: where it goes (`destination`, dashed outline) or the segments it passes through (`path`,
   *  shaded lightly). Only for complaints that record areas. */
  radiation?: 'destination' | 'path';
  /** Which figure(s) the fill draws on, for the trunk segments that have a front and a back shape (TH, LU):
   *  a chest-wall or abdominal complaint is drawn on the front, everything else on the back. */
  fillViews?: ChartView[];
  /** Key-finding texts placed on this segment (one dot each). */
  findings: string[];
  /** Everything recorded here, for the detail card, in a stable order. */
  items: { layer: 'complaint' | 'history' | 'finding'; text: string }[];
}

export type ChartView = 'front' | 'back';
/** Trunk segments whose front shape is the chest / abdomen: drawn on the back unless the complaint is in front. */
export const TRUNK_SEGMENT_KEYS: ReadonlySet<string> = new Set(['TH|N/A', 'LU|N/A']);
const FRONT_AREAS: ReadonlySet<ComplaintAreaKey> = new Set(['chest', 'abdomen']);

/** Whether a segment's complaint fill draws on this figure (shared by the chart and the print map). */
export function fillDrawsOn(segKey: string, view: ChartView, layer?: Pick<SegmentLayer, 'fillViews'>): boolean {
  if (!TRUNK_SEGMENT_KEYS.has(segKey)) return true;
  return (layer?.fillViews ?? ['back']).includes(view);
}

/** A past pain episode counts as "recent" within this many months. */
export const RECENT_PAIN_MONTHS = 12;
/** A past surgery or injury draws at full strength within this many months. */
export const RECENT_EVENT_MONTHS = 36;

const isChartSymptom = (s: string): s is ChartSymptom => (CHART_SYMPTOMS as readonly string[]).includes(s);
/** Radiating pain colours as pain. */
const firstChartSymptom = (list: readonly string[] | undefined): ChartSymptom | undefined =>
  (list ?? []).map((s) => (s === 'Radiating pain' ? 'Pain' : s)).find(isChartSymptom);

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

/** `CODE|Side` keys for segments: a midline one once, a limb one on the given side (both sides when the side is
 *  bilateral, central or not set). */
function segmentKeys(segs: readonly StecSegment[], side?: string): string[] {
  const out: string[] = [];
  for (const seg of segs) {
    if (MIDLINE_SEGMENTS.has(seg)) out.push(`${seg}|N/A`);
    else if (side === 'Left' || side === 'Right') out.push(`${seg}|${side}`);
    else out.push(`${seg}|Right`, `${seg}|Left`);
  }
  return [...new Set(out)];
}

/** The segments a complaint with areas covers, plus (with Radiating pain) its destinations and the path between. */
export function complaintChartKeys(
  site: ComplaintSiteV14 & { side?: string },
  symptoms: readonly string[],
): { own: string[]; destinations: string[]; path: string[]; faces: ReadonlyMap<string, ChartView[]> } {
  const areas = cleanAreas(site.complaintAreas);
  const segsOf = (list: readonly ComplaintAreaKey[]) => [...new Set(list.map((a) => COMPLAINT_AREAS[a].segment))];
  const own = segmentKeys(segsOf(areas), site.side);
  const dests =
    areas.length && symptoms.includes('Radiating pain')
      ? cleanAreas(site.radiatesTo).filter((d) => !areas.includes(d))
      : [];
  // Chest wall / abdomen draw on the front figure; back areas on the back.
  const faces = new Map<string, ChartView[]>();
  for (const a of [...areas, ...dests]) {
    const k = `${COMPLAINT_AREAS[a].segment}|N/A`;
    if (!TRUNK_SEGMENT_KEYS.has(k)) continue;
    const f: ChartView = FRONT_AREAS.has(a) ? 'front' : 'back';
    const cur = faces.get(k) ?? [];
    if (!cur.includes(f)) faces.set(k, [...cur, f]);
  }
  if (!dests.length) return { own, destinations: [], path: [], faces };
  const radSide = site.radiationSide ?? site.side;
  const destinations = segmentKeys(segsOf(dests), radSide).filter((k) => !own.includes(k));
  const pathSegs = [...new Set(dests.flatMap((d) => radiationPath(areas, d)))];
  const path = segmentKeys(pathSegs, radSide).filter((k) => !own.includes(k) && !destinations.includes(k));
  return { own, destinations, path, faces };
}

/**
 * Picks the exact segment key(s) for a key finding so multi-segment regions (Shoulder, Ankle/Foot,
 * Wrist/Hand, Hip) do not duplicate the same finding badge on two segments, and findings stay anchored
 * to their own region and side regardless of changes to Chief Complaint.
 */
function findingKeysFor(region: RegionKey, side: Side | undefined, text: string): string[] {
  const keys = chartKeysFor(region, side);
  if (keys.length <= 1) return keys;
  const sideFilter = (code: string) => keys.filter((k) => k.startsWith(`${code}|`));
  if (region === 'Shoulder') {
    const isScapular = /\b(scap\w*|trap\w*|serratus|rhomboid|sat|srt)\b/i.test(text);
    const picked = sideFilter(isScapular ? 'SC' : 'HU');
    if (picked.length) return picked;
  } else if (region === 'Ankle / Foot') {
    const isFoot = /\b(foot|feet|toe|plantar fascia|windlass|hallux)\b/i.test(text);
    const picked = sideFilter(isFoot ? 'PE' : 'TA');
    if (picked.length) return picked;
  } else if (region === 'Wrist / Hand') {
    const isHand = /\b(hand|finger|thumb|grip)\b/i.test(text);
    const picked = sideFilter(isHand ? 'DI' : 'CA');
    if (picked.length) return picked;
  } else if (region === 'Hip') {
    const isPelvis = /\b(sij|sacroiliac|pelvi\w*|sacr\w*|thigh thrust|gaenslen\w*)\b/i.test(text);
    const picked = sideFilter(isPelvis ? 'PV' : 'CX');
    if (picked.length) return picked;
  }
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
  const paint = (keys: string[], fill: SegmentFill, text: string, faces?: ReadonlyMap<string, ChartView[]>) => {
    for (const k of keys) {
      const l = at(k);
      if (!l.fill || strengthRank(fill.strength) < strengthRank(l.fill.strength)) l.fill = fill;
      l.items.push({ layer: 'complaint', text });
      if (TRUNK_SEGMENT_KEYS.has(k)) {
        const add = faces?.get(k) ?? ['back'];
        l.fillViews = [...new Set([...(l.fillViews ?? []), ...add])];
      }
    }
  };
  const cc = p.chiefComplaint;
  /** Destinations take the complaint's strength (dashed); the path between is shaded at the faintest strength. */
  const radiate = (
    keys: { destinations: string[]; path: string[]; faces: ReadonlyMap<string, ChartView[]> },
    strength: FillStrength,
    who: string,
  ) => {
    for (const k of keys.destinations) {
      paint([k], { symptom: 'Pain', strength }, `${who} · radiating pain`, keys.faces);
      at(k).radiation = 'destination';
    }
    for (const k of keys.path) {
      paint([k], { symptom: 'Pain', strength: 'older' }, `${who} · radiating pain passes here`);
      if (!at(k).radiation) at(k).radiation = 'path';
    }
  };

  // 1. Primary complaint (its own areas' segments when it records areas; else the region's)
  const ccSite = cleanAreas(cc.complaintAreas).length ? complaintChartKeys(cc, cc.primaryComplaint ?? []) : null;
  const primaryKeys = ccSite ? ccSite.own : cc.anatomicalRegion ? chartKeysFor(cc.anatomicalRegion, cc.side) : [];
  // The outline shows as soon as a region is chosen, so "Set as primary" gives feedback before a symptom is picked;
  // the colour comes only with a chart symptom (no symptom = no colour).
  for (const k of primaryKeys) {
    const l = at(k);
    l.primary = true;
    if (ccSite && TRUNK_SEGMENT_KEYS.has(k)) l.fillViews = ccSite.faces.get(k) ?? ['back'];
  }
  const primarySymptom = firstChartSymptom(cc.primaryComplaint);
  if (primaryKeys.length && primarySymptom) {
    const nrs = cc.painProfile?.nrs.current;
    const syms = (cc.primaryComplaint ?? []).join(', ');
    paint(primaryKeys, { symptom: primarySymptom, strength: 'primary' },
      `Primary complaint · ${syms}${nrs !== undefined ? ` · NRS ${nrs}/10` : ''}`, ccSite?.faces);
  }
  if (ccSite) radiate(ccSite, 'primary', 'Primary complaint');

  // 2. Secondary complaints and "Mark symptom here" marks (today)
  for (const s of cc.secondaryComplaints ?? []) {
    const sym = firstChartSymptom(s.symptoms);
    if (!sym) continue;
    const site = cleanAreas(s.complaintAreas).length ? complaintChartKeys(s, s.symptoms ?? []) : null;
    const keys = site ? site.own : s.region ? chartKeysFor(s.region, s.side) : [];
    if (!keys.length) continue;
    paint(keys, { symptom: sym, strength: 'current' }, `Secondary complaint · ${(s.symptoms ?? []).join(', ')}`, site?.faces);
    if (site) radiate(site, 'current', 'Secondary complaint');
  }
  for (const m of p.bodyChart.segments ?? []) {
    if (!isChartSymptom(m.symptom)) continue;
    paint([m.segment], { symptom: m.symptom, strength: 'current' },
      `Marked here · ${m.symptom}${m.note ? ` · ${m.note}` : ''}`);
  }

  // 3. Past pain episodes fade with age (they are pain)
  for (const r of p.history.previousPainHistory ?? []) {
    const region = typeof r.region === 'string' ? r.region : '';
    const area = cleanAreas([r.area])[0];
    if (!area && (!region || region === 'Other')) continue;
    const side = typeof r.side === 'string' ? r.side : undefined;
    const date = typeof r.date === 'string' ? r.date : undefined;
    const age = monthsAgo(date, today);
    paint(area ? segmentKeys([COMPLAINT_AREAS[area].segment], side) : chartKeysFor(region, side), { symptom: 'Pain', strength: age <= RECENT_PAIN_MONTHS ? 'recent' : 'older' },
      `Past pain episode${date ? ` · ${date.slice(0, 4)}` : ''}`);
  }

  // 4. Past surgery / injury: a pattern, surgery over injury, newest strength wins
  const event = (kind: 'surgery' | 'injury', rows: { region?: string; area?: string; side?: string; date?: string; detail?: string; procedure?: string; nature?: string }[]) => {
    for (const r of rows) {
      const area = cleanAreas([r.area])[0];
      if (!area && (!r.region || r.region === 'Other')) continue;
      const strength = monthsAgo(r.date, today) <= RECENT_EVENT_MONTHS ? 'recent' : 'older';
      const what = (r.detail || r.procedure || r.nature || '').trim();
      const keys = area ? segmentKeys([COMPLAINT_AREAS[area].segment], r.side) : chartKeysFor(r.region ?? '', r.side);
      for (const k of keys) {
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

  // 5. Key findings
  const findings = collectKeyFindings(p).filter((f) => f.kind === 'rom' || f.kind === 'mmt' || f.kind === 'test');
  // Every finding stays anchored to its own region and side (explicit `row.region` or inferred from its name);
  // changing the primary complaint never moves findings that belong to another region.
  for (const f of findings) {
    let keys: string[];
    if (f.region) {
      const effectiveSide = f.side ?? (f.region === cc.anatomicalRegion ? cc.side : undefined);
      keys = findingKeysFor(f.region, effectiveSide, f.text);
    } else if (cc.anatomicalRegion) {
      const effectiveSide = f.side ?? cc.side;
      keys = findingKeysFor(cc.anatomicalRegion, effectiveSide, f.text);
    } else {
      keys = primaryKeys;
    }
    for (const k of keys) {
      const l = at(k);
      l.findings.push(f.text);
      l.items.push({ layer: 'finding', text: f.text });
    }
  }
  return out;
}
