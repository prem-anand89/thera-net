/**
 * Core ↔ FM (FM plan rev 3.1, §3). Core is the one home for complaint and history facts; FM Card 1 only READS them
 * (rows are derived every time, never copied in) and writes changes back through the same rules as the area picker.
 * FM stores only what is FM-only: VRS, painful movements, Int rows, notes.
 */
import { AGGRAVATING_BY_REGION, bandFromExact } from '../assessment/catalogs';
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
  /** Read from the Chief complaint (false for an Int row, which is FM-only). */
  fromCore: boolean;
  duration?: string;
  /** The exact duration the complaint holds (number + unit), when there is one. */
  durationExact?: { n: number; unit: SinceUnit };
  /** True when the duration is worked out from the injury / surgery date (edit the date in Core, not here). */
  durationDerived?: boolean;
  /** The complaint's onset as Core stores it (Insidious = Gradual, Sudden, Post-Surgical, Flare-up). */
  onset?: string;
  trauma?: 'Yes' | 'No';
  /** The chart's Rec / Con: Intermittent pain reads Rec, Constant reads Con (the Chief complaint's pain pattern; concurrent complaints have none). */
  recCon?: 'Rec' | 'Con';
  vrs?: number;
  /** True when the VRS is the suggested pain score (main SiPa row) and not typed in FM. */
  vrsSuggested?: boolean;
  painful: string[];
}

const stecToFm = (s: StecSegment): FmSegment => s;

/** 'Left' | 'Right' | 'Bilateral' or undefined (midline / not set). */
const rowSide = (s: string): FmRowSide | undefined =>
  s === 'Left' || s === 'Right' || s === 'Bilateral' ? s : undefined;

const durationOf = (c: {
  since?: string;
  sinceExact?: { n: number; unit: string };
}): string | undefined => {
  const text = c.sinceExact
    ? sinceExactText(c.sinceExact.n, c.sinceExact.unit)
    : sinceText(c.since);
  return text || undefined;
};
const traumaOf = (onset: string | undefined): 'Yes' | 'No' | undefined =>
  !onset ? undefined : onset === 'Sudden' || onset === 'Post-Surgical' ? 'Yes' : 'No';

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
    const extra = extras.find(
      (e) => e.segment === segment && (e.side ?? undefined) === side && e.role !== 'Int'
    );
    const secondary =
      seed.role === 'PaConc'
        ? (cc.secondaryComplaints ?? []).find((s) =>
            cleanAreas(s.complaintAreas).some((a) => COMPLAINT_AREAS[a].segment === seed.segment)
          )
        : undefined;
    const source = secondary ?? cc;
    const vrsSuggested =
      extra?.vrs === undefined && seed.main && cc.painProfile?.nrs.current !== undefined;
    rows.push({
      key: `${segment}|${side ?? ''}|${seed.role}`,
      segment,
      ...(side ? { side } : {}),
      role: seed.role,
      ...(seed.main ? { main: true } : {}),
      ...(seed.radiates ? { radiates: true } : {}),
      fromCore: true,
      duration: durationOf(source),
      ...(source.sinceExact ? { durationExact: source.sinceExact } : {}),
      ...(!secondary && cc.sinceDerivedFrom ? { durationDerived: true } : {}),
      ...(source.onset ? { onset: source.onset } : {}),
      trauma: traumaOf(source.onset),
      ...(!secondary && cc.painProfile?.pattern ? { recCon: cc.painProfile.pattern === 'Constant' ? ('Con' as const) : ('Rec' as const) } : {}),
      vrs: extra?.vrs ?? (vrsSuggested ? cc.painProfile?.nrs.current : undefined),
      ...(vrsSuggested ? { vrsSuggested: true } : {}),
      painful: extra?.painful ?? [],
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

export interface PainfulGroup {
  /** "From the complaint", "From the exam" or "Common for the region". */
  label: string;
  items: string[];
}

/**
 * Painful-movement suggestions for a row, in three groups: the complaint's own aggravating movements, Objective rows
 * marked painful in the segment's region, and — only when the complaint records nothing for the segment (added from FM
 * directly, or no aggravating movements noted) — the region's common movements. Movements already on the row are left out.
 */
export function painfulSuggestionGroups(
  p: Pick<AssessmentPayloadV14, 'chiefComplaint' | 'objective'>,
  row: FmSegmentRow
): PainfulGroup[] {
  const seen = new Set<string>(row.painful);
  const group = (label: string): { g: PainfulGroup; add: (s: string | undefined) => void } => {
    const g: PainfulGroup = { label, items: [] };
    return {
      g,
      add: (s) => {
        const t = (s ?? '').trim();
        if (t && !seen.has(t)) {
          seen.add(t);
          g.items.push(t);
        }
      },
    };
  };
  const cc = p.chiefComplaint;
  const fromComplaint = group('From the complaint');
  let recorded = 0;
  if (row.role === 'SiPa' && row.main) {
    recorded += cc.painProfile?.aggravating?.length ?? 0;
    (cc.painProfile?.aggravating ?? []).forEach(fromComplaint.add);
  }
  if (row.role === 'PaConc') {
    const sec = (cc.secondaryComplaints ?? []).find((s) =>
      cleanAreas(s.complaintAreas).some((a) => COMPLAINT_AREAS[a].segment === row.segment)
    );
    recorded += sec?.aggravating?.length ?? 0;
    (sec?.aggravating ?? []).forEach(fromComplaint.add);
  }
  const stecSegment = row.segment === 'CP1' || row.segment === 'CP2' || row.segment === 'CP3' ? 'CP' : row.segment;
  const inSegment = (region: string | undefined) =>
    region !== undefined && (REGION_TO_SEGMENTS[region as RegionKey] ?? []).includes(stecSegment);
  const fromExam = group('From the exam');
  for (const r of p.objective.rom ?? [])
    if (r.painful && inSegment(r.region)) fromExam.add(splitRegionPrefix(r.movement).display);
  for (const r of p.objective.strength ?? [])
    if (r.painful && inSegment(r.region)) fromExam.add(splitRegionPrefix(r.muscle).display);
  const regionKey = SEGMENT_TO_REGION[stecSegment];
  const fromRegion = group(regionKey ? `Common for ${regionKey.toLowerCase()}` : 'Common movements');
  if (recorded === 0 && regionKey) (AGGRAVATING_BY_REGION[regionKey] ?? []).forEach(fromRegion.add);
  return [fromComplaint.g, fromExam.g, fromRegion.g].filter((g) => g.items.length > 0);
}

/** The same suggestions as one list (complaint first, then the exam, then the region). */
export const painfulSuggestions = (
  p: Pick<AssessmentPayloadV14, 'chiefComplaint' | 'objective'>,
  row: FmSegmentRow
): string[] => painfulSuggestionGroups(p, row).flatMap((g) => g.items);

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
    else if (rest.length) secondaries.push({ ...sec, complaintAreas: rest });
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

/** The complaint a Core row belongs to: the Chief complaint, or the concurrent complaint that holds the row's segment. */
function patchRowComplaint(
  p: AssessmentPayloadV14,
  row: FmSegmentRow,
  fn: <T extends { since?: ChiefComplaintV14['since']; sinceExact?: { n: number; unit: SinceUnit } }>(c: T) => T
): AssessmentPayloadV14 {
  if (row.role === 'SiPa') return { ...p, chiefComplaint: fn(p.chiefComplaint) };
  if (row.role !== 'PaConc') return p;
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
  onset: NonNullable<ChiefComplaintV14['onset']>
): AssessmentPayloadV14 {
  if (row.onset === onset) return p;
  const next = patchRowComplaint(p, row, (c) => ({ ...c, onset }));
  const cc = next.chiefComplaint;
  if (row.role === 'SiPa' && cc.sinceDerivedFrom) {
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
  d: { n: number; unit: SinceUnit } | null
): AssessmentPayloadV14 {
  if (row.durationDerived) return p;
  const next = patchRowComplaint(p, row, (c) => {
    const { sinceExact: _e, ...rest } = c;
    void _e;
    return d && d.n > 0 ? ({ ...rest, since: bandFromExact(d.n, d.unit), sinceExact: d } as typeof c) : (rest as typeof c);
  });
  if (row.role === 'SiPa') {
    const { sinceDerivedFrom: _d, ...cc } = next.chiefComplaint;
    void _d;
    return { ...next, chiefComplaint: cc };
  }
  return next;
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
      cleanAreas(s.complaintAreas).some((a) => COMPLAINT_AREAS[a].segment === row.segment) &&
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
