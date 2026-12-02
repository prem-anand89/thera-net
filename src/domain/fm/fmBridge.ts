/**
 * Core ↔ FM (FM plan rev 3.1, §3). Core is the one home for complaint and history facts; FM Card 1 only READS them
 * (rows are derived every time, never copied in) and writes changes back through the same rules as the area picker.
 * FM stores only what is FM-only: VRS, painful movements, Int rows, notes.
 */
import { AGGRAVATING_BY_REGION } from '../assessment/catalogs';
import {
  canAddArea,
  cleanAreas,
  COMPLAINT_AREAS,
  fmSegmentsForComplaint,
  type StecSegment,
} from '../assessment/complaintAreas';
import { secondaryFromArea, withPrimaryAreas } from '../assessment/complaintSiteEdit';
import { REGION_TO_SEGMENTS } from '../assessment/bodyChartSegments';
import { splitRegionPrefix } from '../assessment/regionPrefix';
import { sinceExactText, sinceText } from '../assessment/sentences/secondary';
import type {
  AssessmentPayloadV14,
  ChiefComplaintV14,
  ComplaintAreaKey,
  RegionKey,
  SecondaryComplaintV14,
} from '../assessment/payload';
import { readFm, type FmRowSide, type FmSegment } from './fmPayload';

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
  trauma?: 'Yes' | 'No';
  vrs?: number;
  /** True when the VRS is the suggested pain score (main SiPa row) and not typed in FM. */
  vrsSuggested?: boolean;
  painful: string[];
}

const stecToFm = (s: StecSegment): FmSegment => s;

/** 'Left' | 'Right' | 'Bilateral' or undefined (midline / not set). */
const rowSide = (s: string): FmRowSide | undefined => (s === 'Left' || s === 'Right' || s === 'Bilateral' ? s : undefined);

const durationOf = (c: { since?: string; sinceExact?: { n: number; unit: string } }): string | undefined => {
  const text = c.sinceExact ? sinceExactText(c.sinceExact.n, c.sinceExact.unit) : sinceText(c.since);
  return text || undefined;
};
const traumaOf = (onset: string | undefined): 'Yes' | 'No' | undefined =>
  !onset ? undefined : onset === 'Sudden' || onset === 'Post-Surgical' ? 'Yes' : 'No';

/** Card 1's rows: the complaint's segments (Primary then Concurrent), then the FM-only Int rows. */
export function fmSegmentRows(p: Pick<AssessmentPayloadV14, 'chiefComplaint' | 'modules'>): FmSegmentRow[] {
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
    const extra = extras.find((e) => e.segment === segment && (e.side ?? undefined) === side && e.role !== 'Int');
    const secondary =
      seed.role === 'PaConc'
        ? (cc.secondaryComplaints ?? []).find((s) => cleanAreas(s.complaintAreas).some((a) => COMPLAINT_AREAS[a].segment === seed.segment))
        : undefined;
    const source = secondary ?? cc;
    const vrsSuggested = extra?.vrs === undefined && seed.main && cc.painProfile?.nrs.current !== undefined;
    rows.push({
      key: `${segment}|${side ?? ''}|${seed.role}`,
      segment,
      ...(side ? { side } : {}),
      role: seed.role,
      ...(seed.main ? { main: true } : {}),
      ...(seed.radiates ? { radiates: true } : {}),
      fromCore: true,
      duration: durationOf(source),
      trauma: traumaOf(source.onset),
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

/** One-tap painful-movement chips: the complaint's aggravating movements plus Objective rows marked painful. */
export function painfulSuggestions(p: Pick<AssessmentPayloadV14, 'chiefComplaint' | 'objective'>, row: FmSegmentRow): string[] {
  const out: string[] = [];
  const add = (s: string | undefined) => {
    const t = (s ?? '').trim();
    if (t && !out.includes(t)) out.push(t);
  };
  const cc = p.chiefComplaint;
  if (row.role === 'SiPa' && row.main) (cc.painProfile?.aggravating ?? []).forEach(add);
  if (row.role === 'PaConc') {
    const sec = (cc.secondaryComplaints ?? []).find((s) => cleanAreas(s.complaintAreas).some((a) => COMPLAINT_AREAS[a].segment === row.segment));
    (sec?.aggravating ?? []).forEach(add);
  }
  const inSegment = (region: string | undefined) =>
    region !== undefined && (REGION_TO_SEGMENTS[region as RegionKey] ?? []).includes(row.segment === 'CP1' || row.segment === 'CP2' || row.segment === 'CP3' ? 'CP' : row.segment);
  for (const r of p.objective.rom ?? []) if (r.painful && inSegment(r.region)) add(splitRegionPrefix(r.movement).display);
  for (const r of p.objective.strength ?? []) if (r.painful && inSegment(r.region)) add(splitRegionPrefix(r.muscle).display);
  return out.filter((m) => !row.painful.includes(m));
}

/** The movements a region offers, for typed suggestions (kept for the "+ other" input). */
export const aggravatingFor = (region: RegionKey): readonly string[] => AGGRAVATING_BY_REGION[region] ?? [];

/** The complaint areas that live on one FM segment: one → added directly, several → the therapist picks one. */
export function segmentAreaOptions(segment: FmSegment): ComplaintAreaKey[] {
  const stec: StecSegment = segment === 'CP1' || segment === 'CP2' || segment === 'CP3' ? 'CP' : (segment as StecSegment);
  return (Object.keys(COMPLAINT_AREAS) as ComplaintAreaKey[]).filter((a) => COMPLAINT_AREAS[a].segment === stec);
}

export type FmAddResult =
  | { ok: true; chiefComplaint: ChiefComplaintV14 }
  | { ok: false; why: 'cap' | 'chain'; area: ComplaintAreaKey };

/** Adding a segment under "Primary": the same connected-run / 3-segment rule as the area picker. */
export function addPrimaryArea(cc: ChiefComplaintV14, area: ComplaintAreaKey): FmAddResult {
  const areas = cleanAreas(cc.complaintAreas);
  const dests = (cc.primaryComplaint ?? []).includes('Radiating pain') ? cleanAreas(cc.radiatesTo) : [];
  const check = canAddArea(areas, dests, area);
  if (!check.ok) return { ok: false, why: check.why, area };
  return { ok: true, chiefComplaint: withPrimaryAreas(cc, [...areas, area]) };
}

/** Adding a segment under "Concurrent": a new secondary complaint on that area. */
export function addConcurrentArea(cc: ChiefComplaintV14, area: ComplaintAreaKey, id: string): ChiefComplaintV14 {
  const sec: SecondaryComplaintV14 = secondaryFromArea(id, area);
  return { ...cc, secondaryComplaints: [...(cc.secondaryComplaints ?? []), sec] };
}

/** A carried complaint marked "Still the same" becomes "From the last assessment" once FM changes it. */
export function unconfirmCarried<T extends Pick<AssessmentPayloadV14, 'chiefComplaintCarried'>>(p: T): T {
  const c = p.chiefComplaintCarried;
  return c?.confirmed ? { ...p, chiefComplaintCarried: { ...c, confirmed: false } } : p;
}
