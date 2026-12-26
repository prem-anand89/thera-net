/**
 * Core ↔ FM (FM plan rev 3.1, §3). Core is the one home for complaint and history facts; FM Card 1 only READS them
 * (rows are derived every time, never copied in) and writes changes back through the same rules as the area picker.
 * FM stores only what is FM-only: Int rows, the head refinement (CP1–3), notes. A complaint's pain and painful
 * movements are the complaint's own (owner, 2026-12-03): one value per complaint, shared with Core in both directions.
 */
import { fmLocation, tidySpots } from '../assessment/areaSpots';
import { AGGRAVATING_BY_REGION, aggravatingOptionsFor, bandFromExact } from '../assessment/catalogs';
import {
  canAddArea,
  canRemoveArea,
  cleanAreas,
  COMPLAINT_AREAS,
  type ComplaintAreaGroup,
  fmSegmentsForComplaint,
  type StecSegment,
} from '../assessment/complaintAreas';
import { secondaryFromArea, withPrimaryAreas } from '../assessment/complaintSiteEdit';
import { MIDLINE_SEGMENTS, REGION_TO_SEGMENTS, SEGMENT_TO_REGION } from '../assessment/bodyChartSegments';
import { splitRegionPrefix } from '../assessment/regionPrefix';
import { sinceExactText, sinceText } from '../assessment/sentences/secondary';
import type {
  AssessmentPayloadV14,
  ChiefComplaintV14,
  ComplaintAreaKey,
  RegionKey,
  SecondaryComplaintV14,
  SinceUnit,
} from '../assessment/payload';
import { readFm, withFm, type FmModuleV1, type FmRowSide, type FmSegment } from './fmPayload';

export type FmRole = 'SiPa' | 'PaConc' | 'Int';

export interface FmSegmentRow {
  /** Stable id: segment + side + role. */
  key: string;
  segment: FmSegment;
  side?: FmRowSide;
  role: FmRole;
  main?: boolean;
  radiates?: boolean;
  /** Where on the segment, in chart shorthand ("an me"), from the complaint's "Where exactly?". */
  location?: string;
  /** Read from the Chief complaint (false for an Int row, which is FM-only). */
  fromCore: boolean;
  /** The concurrent complaint a PaConc row belongs to (its secondary complaint id). */
  complaintId?: string;
  duration?: string;
  /** The stored legacy `since` band, for placeholder display when `durationExact` is absent. */
  sinceBand?: ChiefComplaintV14['since'];
  /** The exact duration the complaint holds (number + unit + optional upper bound), when there is one. */
  durationExact?: { n: number; unit: SinceUnit; to?: number };
  /** Optional first-episode duration. */
  firstEpisode?: { n: number; unit: SinceUnit; to?: number };
  /** Clinic date (YYYY-MM-DD) when `firstEpisode` was recorded. */
  firstEpisodeAsOf?: string;
  /** Primary complaint's episode pattern (controls First started visibility). */
  episodePattern?: ChiefComplaintV14['episodePattern'];
  /** True when the duration is worked out from the injury / surgery date (edit the date in Core, not here). */
  durationDerived?: boolean;
  /** The complaint's onset as Core stores it (Insidious = Gradual, Sudden, Post-Surgical, Flare-up). */
  onset?: string;
  /** Distinguishes Injury (default) vs Medical when `onset === 'Sudden'` (C3). */
  suddenCause?: 'Injury' | 'Medical';
  trauma?: 'Yes' | 'No';
  /** The chart's Rec / Con: Intermittent pain reads Rec, Constant reads Con. */
  recCon?: 'Rec' | 'Con';
  /** An Int row's own VRS (FM-only). Complaint rows share their complaint's pain: see `fmComplaintGroups`. */
  vrs?: number;
  /** An Int row's own painful movements (FM-only); empty on complaint rows. */
  painful: string[];
}

const stecToFm = (s: StecSegment): FmSegment => s;

/** 'Left' | 'Right' | 'Bilateral' or undefined (midline / not set). */
const rowSide = (s: string): FmRowSide | undefined =>
  s === 'Left' || s === 'Right' || s === 'Bilateral' ? s : undefined;

const durationOf = (c: {
  since?: string;
  sinceExact?: { n: number; unit: string; to?: number; approx?: true };
}): string | undefined => {
  const text = c.sinceExact
    ? sinceExactText(c.sinceExact.n, c.sinceExact.unit, c.sinceExact.to, c.sinceExact.approx)
    : sinceText(c.since);
  return text || undefined;
};
const traumaOf = (
  onset: string | undefined,
  suddenCause?: 'Injury' | 'Medical'
): 'Yes' | 'No' | undefined =>
  !onset
    ? undefined
    : onset === 'Post-Surgical' || (onset === 'Sudden' && suddenCause !== 'Medical')
      ? 'Yes'
      : 'No';

/** Card 1's rows: the complaint's segments (Primary then Concurrent), then the FM-only Int rows. */
export function fmSegmentRows(
  p: Pick<AssessmentPayloadV14, 'chiefComplaint' | 'modules'>
): FmSegmentRow[] {
  const cc = p.chiefComplaint;
  const fm = readFm(p);
  const extras = fm?.segments ?? [];
  const seeds = fmSegmentsForComplaint(cc, cc.secondaryComplaints ?? []);
  const rows: FmSegmentRow[] = [];

  for (const seed of seeds) {
    // A head segment the therapist has refined (CP → CP1 / CP2 / CP3) is stored as an extra on CP1 / CP2 / CP3.
    const refined =
      seed.segment === 'CP'
        ? extras.find((e) => e.segment === 'CP1' || e.segment === 'CP2' || e.segment === 'CP3')
        : undefined;
    const segment: FmSegment = refined ? refined.segment : stecToFm(seed.segment);
    const side = rowSide(seed.side);
    const secondary =
      seed.role === 'PaConc'
        ? seed.complaintId
          ? (cc.secondaryComplaints ?? []).find((s) => s.id === seed.complaintId)
          : (cc.secondaryComplaints ?? []).find((s) =>
              cleanAreas(s.complaintAreas).some((a) => COMPLAINT_AREAS[a].segment === seed.segment)
            )
        : undefined;
    const source = secondary ?? cc;
    const pattern = secondary ? secondary.pattern : cc.painProfile?.pattern;
    rows.push({
      key: `${segment}|${side ?? ''}|${seed.role}${secondary ? `|${secondary.id}` : ''}`,
      segment,
      ...(side ? { side } : {}),
      role: seed.role,
      ...(seed.main ? { main: true } : {}),
      ...(seed.radiates ? { radiates: true } : {}),
      ...(!seed.radiates && fmLocation(source, seed.segment) ? { location: fmLocation(source, seed.segment) } : {}),
      fromCore: true,
      ...(secondary ? { complaintId: secondary.id } : {}),
      duration: durationOf(source),
      ...(source.since ? { sinceBand: source.since } : {}),
      ...(source.sinceExact ? { durationExact: source.sinceExact } : {}),
      ...(source.firstEpisode ? { firstEpisode: source.firstEpisode } : {}),
      ...(source.firstEpisodeAsOf ? { firstEpisodeAsOf: source.firstEpisodeAsOf } : {}),
      ...(!secondary && cc.episodePattern ? { episodePattern: cc.episodePattern } : {}),
      ...(!secondary && cc.sinceDerivedFrom ? { durationDerived: true } : {}),
      ...(source.onset ? { onset: source.onset } : {}),
      ...(source.suddenCause ? { suddenCause: source.suddenCause } : {}),
      trauma: traumaOf(source.onset, source.suddenCause),
      ...(pattern ? { recCon: pattern === 'Constant' ? ('Con' as const) : ('Rec' as const) } : {}),
      painful: [],
    });
  }
  for (const e of extras.filter((x) => x.role === 'Int')) {
    rows.push({
      key: `${e.segment}|${e.side ?? ''}|Int`,
      segment: e.segment,
      ...(e.side ? { side: e.side } : {}),
      role: 'Int',
      fromCore: false,
      vrs: e.vrs,
      painful: e.painful ?? [],
    });
  }
  return rows;
}

export type FmSeverity = NonNullable<SecondaryComplaintV14['severity']>;

/**
 * One complaint in Card 1 (owner, 2026-12-03): its segments on one line and its facts once — side, duration, onset,
 * Rec/Con, pain and painful movements. Primary = the Chief complaint (pain = NRS now, movements = aggravating);
 * Concurrent = one secondary complaint (pain = its severity, movements = its aggravating); Int = one FM-only row.
 */
export interface FmComplaintGroup {
  key: string;
  role: FmRole;
  complaintId?: string;
  rows: FmSegmentRow[];
  /** The row the complaint's facts are read from and written through (the main, non-radiating row). */
  main: FmSegmentRow;
  /** The row whose side stands for the complaint's side (none when every segment is midline). */
  sideRow?: FmSegmentRow;
  pain?: number;
  painMax?: number;
  severity?: FmSeverity;
  painful: string[];
}

const secondaryOf = (cc: ChiefComplaintV14, id: string | undefined) =>
  id ? (cc.secondaryComplaints ?? []).find((s) => s.id === id) : undefined;

export function fmComplaintGroups(
  p: Pick<AssessmentPayloadV14, 'chiefComplaint' | 'modules'>
): FmComplaintGroup[] {
  const cc = p.chiefComplaint;
  const rows = fmSegmentRows(p);
  const groups: FmComplaintGroup[] = [];
  const make = (key: string, role: FmRole, rs: FmSegmentRow[], extra: Partial<FmComplaintGroup>): FmComplaintGroup => {
    const main = rs.find((r) => r.main) ?? rs.find((r) => !r.radiates) ?? rs[0];
    const sideRow = rs.find((r) => !r.radiates && !isMidlineSegment(r.segment));
    return { key, role, rows: rs, main, ...(sideRow ? { sideRow } : {}), painful: [], ...extra };
  };
  const primary = rows.filter((r) => r.role === 'SiPa');
  if (primary.length) {
    const nrs = cc.painProfile?.nrs.current;
    const worst = cc.painProfile?.nrs.worst;
    groups.push(
      make('SiPa', 'SiPa', primary, {
        ...(nrs !== undefined ? { pain: nrs } : {}),
        ...(worst !== undefined ? { painMax: worst } : {}),
        painful: [...(cc.painProfile?.aggravating ?? [])],
      })
    );
  }
  const byComplaint = new Map<string, FmSegmentRow[]>();
  for (const r of rows.filter((x) => x.role === 'PaConc')) {
    const id = r.complaintId ?? r.key;
    byComplaint.set(id, [...(byComplaint.get(id) ?? []), r]);
  }
  for (const [id, rs] of byComplaint) {
    const sec = secondaryOf(cc, rs[0].complaintId);
    groups.push(
      make(`PaConc|${id}`, 'PaConc', rs, {
        ...(sec ? { complaintId: sec.id } : {}),
        ...(sec?.nrs?.current !== undefined ? { pain: sec.nrs.current } : {}),
        ...(sec?.nrs?.worst !== undefined ? { painMax: sec.nrs.worst } : {}),
        ...(sec?.severity ? { severity: sec.severity } : {}),
        painful: [...(sec?.aggravating ?? [])],
      })
    );
  }
  for (const r of rows.filter((x) => x.role === 'Int')) {
    groups.push(make(`Int|${r.key}`, 'Int', [r], { ...(r.vrs !== undefined ? { pain: r.vrs } : {}), painful: r.painful }));
  }
  return groups;
}

const emptyPain = (): NonNullable<ChiefComplaintV14['painProfile']> => ({ nrs: {}, aggravating: [], easing: [] });

function patchSecondary(
  p: AssessmentPayloadV14,
  id: string | undefined,
  fn: (s: SecondaryComplaintV14) => SecondaryComplaintV14
): AssessmentPayloadV14 {
  if (!id) return p;
  const list = (p.chiefComplaint.secondaryComplaints ?? []).map((s) => (s.id === id ? fn(s) : s));
  return { ...p, chiefComplaint: { ...p.chiefComplaint, secondaryComplaints: list } };
}

/** The complaint's pain now (0–10; `null` clears): Primary NRS, Concurrent NRS (C11), or an Int row's own VRS. */
export function setGroupPain(p: AssessmentPayloadV14, g: FmComplaintGroup, v: number | null): AssessmentPayloadV14 {
  const n = v === null ? undefined : Math.max(0, Math.min(10, Math.round(v)));
  if (g.role === 'Int') return withFm(p, patchSegmentExtra(readFm(p), g.main, { vrs: n ?? null }));
  if (g.role === 'PaConc') {
    return patchSecondary(p, g.complaintId, (s) => {
      const { current: _c, ...restNrs } = s.nrs ?? {};
      void _c;
      const nextNrs = n === undefined ? restNrs : { ...restNrs, current: n };
      const { nrs: _old, ...rest } = s;
      void _old;
      return Object.keys(nextNrs).length ? { ...rest, nrs: nextNrs } : rest;
    });
  }
  if (g.role !== 'SiPa') return p;
  const pp = p.chiefComplaint.painProfile ?? emptyPain();
  const { current: _c, ...nrs } = pp.nrs;
  void _c;
  return { ...p, chiefComplaint: { ...p.chiefComplaint, painProfile: { ...pp, nrs: n === undefined ? nrs : { ...nrs, current: n } } } };
}

/** The complaint's pain max (0–10; `null` clears): Primary or Concurrent NRS worst (C11). */
export function setGroupPainMax(p: AssessmentPayloadV14, g: FmComplaintGroup, v: number | null): AssessmentPayloadV14 {
  const n = v === null ? undefined : Math.max(0, Math.min(10, Math.round(v)));
  if (g.role === 'PaConc') {
    return patchSecondary(p, g.complaintId, (s) => {
      const { worst: _w, ...restNrs } = s.nrs ?? {};
      void _w;
      const nextNrs = n === undefined ? restNrs : { ...restNrs, worst: n };
      const { nrs: _old, ...rest } = s;
      void _old;
      return Object.keys(nextNrs).length ? { ...rest, nrs: nextNrs } : rest;
    });
  }
  if (g.role !== 'SiPa') return p;
  const pp = p.chiefComplaint.painProfile ?? emptyPain();
  const { worst: _w, ...nrs } = pp.nrs;
  void _w;
  return { ...p, chiefComplaint: { ...p.chiefComplaint, painProfile: { ...pp, nrs: n === undefined ? nrs : { ...nrs, worst: n } } } };
}

/** The complaint's Rec / Con (Intermittent / Constant; `null` clears). */
export function setGroupRecCon(p: AssessmentPayloadV14, g: FmComplaintGroup, v: 'Rec' | 'Con' | null): AssessmentPayloadV14 {
  const pattern = v === 'Con' ? ('Constant' as const) : v === 'Rec' ? ('Intermittent' as const) : undefined;
  if (g.role === 'SiPa') {
    const pp = p.chiefComplaint.painProfile ?? emptyPain();
    const { pattern: _p, ...rest } = pp;
    void _p;
    return { ...p, chiefComplaint: { ...p.chiefComplaint, painProfile: pattern ? { ...rest, pattern } : rest } };
  }
  if (g.role === 'PaConc') {
    return patchSecondary(p, g.complaintId, (s) => {
      const { pattern: _p, ...rest } = s;
      void _p;
      return pattern ? { ...rest, pattern } : rest;
    });
  }
  return p;
}

/** A concurrent complaint's severity (`null` clears) — the secondary complaint's own field. */
export function setGroupSeverity(p: AssessmentPayloadV14, g: FmComplaintGroup, sev: FmSeverity | null): AssessmentPayloadV14 {
  if (g.role !== 'PaConc') return p;
  return patchSecondary(p, g.complaintId, (s) => {
    const { severity: _s, ...rest } = s;
    void _s;
    return sev ? { ...rest, severity: sev } : rest;
  });
}

/** The complaint's painful movements: the Chief complaint's or the secondary complaint's aggravating list, or an Int row's own. */
export function setGroupPainful(p: AssessmentPayloadV14, g: FmComplaintGroup, list: string[]): AssessmentPayloadV14 {
  if (g.role === 'Int') return withFm(p, patchSegmentExtra(readFm(p), g.main, { painful: list }));
  if (g.role === 'SiPa') {
    const pp = p.chiefComplaint.painProfile ?? emptyPain();
    return { ...p, chiefComplaint: { ...p.chiefComplaint, painProfile: { ...pp, aggravating: list } } };
  }
  return patchSecondary(p, g.complaintId, (s) => {
    const { aggravating: _a, ...rest } = s;
    void _a;
    return list.length ? { ...rest, aggravating: list } : rest;
  });
}

export interface PainfulGroup {
  /** "Common for <region>" or "From the exam". */
  label: string;
  items: string[];
}

const stecOfSeg = (s: FmSegment): StecSegment => (s === 'CP1' || s === 'CP2' || s === 'CP3' ? 'CP' : (s as StecSegment));

/**
 * Painful-movement suggestions for a complaint: the movements Core offers for its region (the same chips as the Chief
 * complaint's Aggravating movements), then Objective rows marked painful in any of its segments. Chosen ones are left out.
 */
export function painfulSuggestionGroups(
  p: Pick<AssessmentPayloadV14, 'chiefComplaint' | 'objective'>,
  g: Pick<FmComplaintGroup, 'role' | 'rows' | 'main' | 'painful' | 'complaintId'>
): PainfulGroup[] {
  const seen = new Set<string>(g.painful);
  const group = (label: string): { g: PainfulGroup; add: (s: string | undefined) => void } => {
    const out: PainfulGroup = { label, items: [] };
    return {
      g: out,
      add: (s) => {
        const t = (s ?? '').trim();
        if (t && !seen.has(t)) {
          seen.add(t);
          out.items.push(t);
        }
      },
    };
  };
  const cc = p.chiefComplaint;
  const sec = g.role === 'PaConc' ? secondaryOf(cc, g.complaintId) : undefined;
  const region: RegionKey | undefined =
    g.role === 'SiPa' && cc.anatomicalRegion
      ? cc.anatomicalRegion
      : sec?.region && sec.region in AGGRAVATING_BY_REGION
        ? (sec.region as RegionKey)
        : SEGMENT_TO_REGION[stecOfSeg(g.main.segment)];
  const fromRegion = group(region ? `Common for ${region.toLowerCase()}` : 'Common movements');
  if (region) {
    aggravatingOptionsFor(region, g.role === 'SiPa' ? cc.headFaceProblems : undefined).forEach(
      fromRegion.add
    );
  }
  const segs = new Set(g.rows.map((r) => stecOfSeg(r.segment)));
  const inGroup = (r: string | undefined) =>
    r !== undefined && (REGION_TO_SEGMENTS[r as RegionKey] ?? []).some((s) => segs.has(s as StecSegment));
  const fromExam = group('From the exam');
  for (const r of p.objective.rom ?? []) if (r.painful && inGroup(r.region)) fromExam.add(splitRegionPrefix(r.movement).display);
  for (const r of p.objective.strength ?? []) if (r.painful && inGroup(r.region)) fromExam.add(splitRegionPrefix(r.muscle).display);
  return [fromRegion.g, fromExam.g].filter((x) => x.items.length > 0);
}

/** The movements a region offers, for typed suggestions (kept for the "+ other" input). */
export const aggravatingFor = (region: RegionKey): readonly string[] =>
  AGGRAVATING_BY_REGION[region] ?? [];

/** The complaint areas that live on one FM segment: one → added directly, several → the therapist picks one. */
export function segmentAreaOptions(segment: FmSegment): ComplaintAreaKey[] {
  const stec: StecSegment =
    segment === 'CP1' || segment === 'CP2' || segment === 'CP3' ? 'CP' : (segment as StecSegment);
  return (Object.keys(COMPLAINT_AREAS) as ComplaintAreaKey[]).filter(
    (a) => COMPLAINT_AREAS[a].segment === stec
  );
}

export type FmAddResult =
  | { ok: true; chiefComplaint: ChiefComplaintV14 }
  | { ok: false; why: 'cap' | 'chain'; area: ComplaintAreaKey };

/** Adding a segment under "Primary": the same connected-run / 3-segment rule as the area picker. */
export function addPrimaryArea(cc: ChiefComplaintV14, area: ComplaintAreaKey): FmAddResult {
  const areas = cleanAreas(cc.complaintAreas);
  const dests = (cc.primaryComplaint ?? []).includes('Radiating pain')
    ? cleanAreas(cc.radiatesTo)
    : [];
  const check = canAddArea(areas, dests, area);
  if (!check.ok) return { ok: false, why: check.why, area };
  return { ok: true, chiefComplaint: withPrimaryAreas(cc, [...areas, area]) };
}

/** Adding a segment under "Concurrent": a new secondary complaint on that area. */
export function addConcurrentArea(
  cc: ChiefComplaintV14,
  area: ComplaintAreaKey,
  id: string
): ChiefComplaintV14 {
  const sec: SecondaryComplaintV14 = secondaryFromArea(id, area);
  return { ...cc, secondaryComplaints: [...(cc.secondaryComplaints ?? []), sec] };
}

/** A carried complaint marked "Still the same" becomes "From the last assessment" once FM changes it. */
export function unconfirmCarried<T extends Pick<AssessmentPayloadV14, 'chiefComplaintCarried'>>(
  p: T
): T {
  const c = p.chiefComplaintCarried;
  return c?.confirmed ? { ...p, chiefComplaintCarried: { ...c, confirmed: false } } : p;
}

const stecOf = (segment: FmSegment): StecSegment =>
  segment === 'CP1' || segment === 'CP2' || segment === 'CP3' ? 'CP' : (segment as StecSegment);

export type FmRemoveResult =
  { ok: true; chiefComplaint: ChiefComplaintV14 } | { ok: false; bridge: ComplaintAreaKey };

/**
 * Removing a Core-derived row removes that segment's areas from the complaint, by the same rules as the area picker:
 * under Primary the area that joins the others cannot go; under Concurrent a secondary with no area left is removed.
 */
export function removeSegmentFromComplaint(
  cc: ChiefComplaintV14,
  segment: FmSegment,
  role: 'SiPa' | 'PaConc'
): FmRemoveResult {
  const stec = stecOf(segment);
  if (role === 'SiPa') {
    let areas = cleanAreas(cc.complaintAreas);
    for (const a of areas.filter((x) => COMPLAINT_AREAS[x].segment === stec)) {
      const check = canRemoveArea(areas, a);
      if (!check.ok) return { ok: false, bridge: check.bridge };
      areas = areas.filter((x) => x !== a);
    }
    return { ok: true, chiefComplaint: withPrimaryAreas(cc, areas) };
  }
  const secondaries: SecondaryComplaintV14[] = [];
  for (const sec of cc.secondaryComplaints ?? []) {
    const areas = cleanAreas(sec.complaintAreas);
    const rest = areas.filter((a) => COMPLAINT_AREAS[a].segment !== stec);
    if (rest.length === areas.length) secondaries.push(sec);
    else if (rest.length) secondaries.push(tidySpots({ ...sec, complaintAreas: rest }));
  }
  const { secondaryComplaints: _old, ...others } = cc;
  void _old;
  return {
    ok: true,
    chiefComplaint: {
      ...others,
      ...(secondaries.length ? { secondaryComplaints: secondaries } : {}),
    },
  };
}

/** Sets the head segment to CP / CP1 / CP2 / CP3 (stored as a segment extra; `CP` clears it). */
export function setHeadSegment(
  fm: FmModuleV1 | undefined,
  choice: 'CP' | 'CP1' | 'CP2' | 'CP3'
): FmModuleV1 {
  const base: FmModuleV1 = fm ?? { version: '1.0' };
  const rest = (base.segments ?? []).filter(
    (e) => !(e.segment === 'CP1' || e.segment === 'CP2' || e.segment === 'CP3')
  );
  const segments = choice === 'CP' ? rest : [...rest, { segment: choice }];
  const { segments: _old, ...others } = base;
  void _old;
  return { ...others, ...(segments.length ? { segments } : {}) };
}

/** Types a VRS or painful movements onto a segment row (FM-only data). Empty values remove the extra. */
export function patchSegmentExtra(
  fm: FmModuleV1 | undefined,
  row: { segment: FmSegment; side?: FmRowSide; role: FmRole },
  patch: { vrs?: number | null; painful?: string[] }
): FmModuleV1 {
  const base: FmModuleV1 = fm ?? { version: '1.0' };
  const same = (e: { segment: FmSegment; side?: FmRowSide; role?: string }) =>
    e.segment === row.segment &&
    (e.side ?? undefined) === (row.side ?? undefined) &&
    (e.role === 'Int') === (row.role === 'Int');
  const cur = (base.segments ?? []).find(same);
  const next = {
    ...(cur ?? {
      segment: row.segment,
      ...(row.side ? { side: row.side } : {}),
      ...(row.role === 'Int' ? { role: 'Int' as const } : {}),
    }),
  };
  if ('vrs' in patch) {
    if (patch.vrs === null || patch.vrs === undefined) delete next.vrs;
    else next.vrs = Math.max(0, Math.min(10, Math.round(patch.vrs)));
  }
  if (patch.painful) {
    if (patch.painful.length) next.painful = patch.painful;
    else delete next.painful;
  }
  const others = (base.segments ?? []).filter((e) => !same(e));
  // An Int row stays even when empty (it exists only here); a Core row's extra is dropped when nothing is left.
  const keep = row.role === 'Int' || next.vrs !== undefined || (next.painful?.length ?? 0) > 0;
  const segments = keep ? [...others, next] : others;
  const { segments: _old, ...rest } = base;
  void _old;
  return { ...rest, ...(segments.length ? { segments } : {}) };
}

/** The FM segments of a complaint-picker group, head to foot (the head is offered as CP1 / CP2 / CP3 when `splitHead`). */
export function segmentsOfGroup(group: ComplaintAreaGroup, splitHead = false): FmSegment[] {
  const out: FmSegment[] = [];
  for (const a of Object.keys(COMPLAINT_AREAS) as ComplaintAreaKey[]) {
    const def = COMPLAINT_AREAS[a];
    if (def.group !== group) continue;
    const segs: FmSegment[] =
      def.segment === 'CP' && splitHead ? ['CP1', 'CP2', 'CP3'] : [def.segment];
    for (const s of segs) if (!out.includes(s)) out.push(s);
  }
  return out;
}

/** Midline segments (head, neck, thoracic, lumbar, pelvis) have no side. */
export const isMidlineSegment = (s: FmSegment): boolean =>
  MIDLINE_SEGMENTS.has(s === 'CP1' || s === 'CP2' || s === 'CP3' ? 'CP' : s);

/** The complaint a Core row belongs to: the Chief complaint, or the concurrent complaint targeted by id. */
function patchRowComplaint(
  p: AssessmentPayloadV14,
  row: FmSegmentRow,
  fn: <
    T extends {
      onset?: string;
      suddenCause?: 'Injury' | 'Medical';
      since?: ChiefComplaintV14['since'];
      sinceExact?: { n: number; unit: SinceUnit; to?: number };
      firstEpisode?: { n: number; unit: SinceUnit; to?: number };
      firstEpisodeAsOf?: string;
    },
  >(c: T) => T
): AssessmentPayloadV14 {
  if (row.role === 'SiPa') return { ...p, chiefComplaint: fn(p.chiefComplaint) };
  if (row.role !== 'PaConc') return p;
  if (row.complaintId) {
    const secondaries = (p.chiefComplaint.secondaryComplaints ?? []).map((s) =>
      s.id === row.complaintId ? fn(s) : s
    );
    return { ...p, chiefComplaint: { ...p.chiefComplaint, secondaryComplaints: secondaries } };
  }
  const stec = row.segment === 'CP1' || row.segment === 'CP2' || row.segment === 'CP3' ? 'CP' : row.segment;
  const secondaries = (p.chiefComplaint.secondaryComplaints ?? []).map((s) =>
    cleanAreas(s.complaintAreas).some((a) => COMPLAINT_AREAS[a].segment === stec) ? fn(s) : s
  );
  return { ...p, chiefComplaint: { ...p.chiefComplaint, secondaryComplaints: secondaries } };
}

/**
 * Sets the onset of the complaint a row comes from (Card 1's Trauma / onset dropdown). A duration that was worked
 * out from the injury or surgery date no longer fits a changed onset, so it is cleared, as in the Chief complaint.
 */
export function setRowOnset(
  p: AssessmentPayloadV14,
  row: FmSegmentRow,
  onset: NonNullable<ChiefComplaintV14['onset']>,
  suddenCause?: 'Injury' | 'Medical'
): AssessmentPayloadV14 {
  const nextCause = onset === 'Sudden' && suddenCause === 'Medical' ? 'Medical' : undefined;
  if (row.onset === onset && (row.suddenCause === 'Medical' ? 'Medical' : undefined) === nextCause) {
    return p;
  }
  const next = patchRowComplaint(p, row, (c) => {
    const { suddenCause: _sc, ...rest } = c;
    void _sc;
    return (nextCause ? { ...rest, onset, suddenCause: nextCause } : { ...rest, onset }) as typeof c;
  });
  const cc = next.chiefComplaint;
  if (row.role === 'SiPa' && cc.sinceDerivedFrom && onset !== row.onset) {
    const { since: _s, sinceExact: _e, sinceDerivedFrom: _d, ...rest } = cc;
    void _s; void _e; void _d;
    return { ...next, chiefComplaint: rest };
  }
  return next;
}

/** Types an exact duration for a row's complaint (`null` clears it). Keeps the six-band `since` in step. */
export function setRowDuration(
  p: AssessmentPayloadV14,
  row: FmSegmentRow,
  d: { n: number; unit: SinceUnit; to?: number } | null
): AssessmentPayloadV14 {
  if (row.durationDerived) return p;
  const next = patchRowComplaint(p, row, (c) => {
    // Clearing drops the band too, or the cleared duration would still print from it.
    const { sinceExact: _e, since: _s, ...rest } = c;
    void _e;
    void _s;
    return d && d.n > 0 ? ({ ...rest, since: bandFromExact(d.n, d.unit), sinceExact: d } as typeof c) : (rest as typeof c);
  });
  if (row.role === 'SiPa') {
    const { sinceDerivedFrom: _d, ...cc } = next.chiefComplaint;
    void _d;
    return { ...next, chiefComplaint: cc };
  }
  return next;
}

/** Sets or clears the optional first-episode duration (and its recorded date) on a row's complaint. */
export function setRowFirstEpisode(
  p: AssessmentPayloadV14,
  row: FmSegmentRow,
  d: { n: number; unit: SinceUnit; to?: number } | null,
  asOf?: string
): AssessmentPayloadV14 {
  return patchRowComplaint(p, row, (c) => {
    const { firstEpisode: _f, firstEpisodeAsOf: _a, ...rest } = c;
    void _f;
    void _a;
    return d && d.n > 0
      ? ({ ...rest, firstEpisode: d, ...(asOf ? { firstEpisodeAsOf: asOf } : {}) } as typeof c)
      : (rest as typeof c);
  });
}

/**
 * Sets a segment row's side from FM (Left / Right / Bilateral), writing it where Core keeps it: the Chief complaint's
 * side (or its radiation side for a radiated-to row), a concurrent complaint's side, or an Int row's own side. The
 * row's VRS and painful movements follow it to the new side. Returns the payload unchanged when there is nothing to set.
 */
export function setRowSide(
  p: AssessmentPayloadV14,
  row: FmSegmentRow,
  side: FmRowSide
): AssessmentPayloadV14 {
  if (isMidlineSegment(row.segment) || row.side === side) return p;
  let next: AssessmentPayloadV14 = p;
  if (row.role === 'SiPa') {
    const cc = { ...p.chiefComplaint };
    if (row.radiates) cc.radiationSide = side;
    else cc.side = side;
    next = { ...p, chiefComplaint: cc };
  } else if (row.role === 'PaConc') {
    const secondaries = (p.chiefComplaint.secondaryComplaints ?? []).map((s) =>
      row.complaintId
        ? s.id === row.complaintId
          ? { ...s, side }
          : s
        : cleanAreas(s.complaintAreas).some((a) => COMPLAINT_AREAS[a].segment === row.segment) &&
            (s.side ?? '') === (row.side ?? '')
          ? { ...s, side }
          : s
    );
    next = { ...p, chiefComplaint: { ...p.chiefComplaint, secondaryComplaints: secondaries } };
  }
  // The FM-only extras (VRS, painful movements) belong to a row: every row whose side changed (a primary side covers
  // all its segments) takes its extras to the new side; an extra already there wins.
  const fm = readFm(p);
  if (fm?.segments?.length) {
    const before = fmSegmentRows(p);
    const after = fmSegmentRows(next);
    let segments = [...fm.segments];
    const same = (e: { segment: FmSegment; side?: FmRowSide; role?: string }, seg: FmSegment, at: FmRowSide | undefined, isInt: boolean) =>
      e.segment === seg && (e.side ?? undefined) === (at ?? undefined) && (e.role === 'Int') === isInt;
    if (row.role === 'Int') {
      const taken = segments.some((e) => same(e, row.segment, side, true));
      segments = segments.filter((e) => !(taken && same(e, row.segment, row.side, true))).map((e) => (same(e, row.segment, row.side, true) ? { ...e, side } : e));
    } else if (before.length === after.length) {
      before.forEach((b, i) => {
        const a = after[i];
        if (a.segment !== b.segment || a.side === b.side || b.role === 'Int') return;
        const taken = segments.some((e) => same(e, b.segment, a.side, false));
        segments = segments.filter((e) => !(taken && same(e, b.segment, b.side, false))).map((e) => (same(e, b.segment, b.side, false) ? { ...e, side: a.side } : e));
      });
    }
    next = withFm(next, { ...fm, segments });
  }
  return next;
}
