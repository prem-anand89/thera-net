/**
 * FM Card 2 (release 1: read-only). The rows are the Core history rows, never copies; the tone says which old trauma
 * or surgery is the likely fascial culprit to palpate in Card 3: Still symptomatic rust, Residual issues amber,
 * adherent scar marked, Recovered / Resolved quiet.
 */
import { REGION_TO_SEGMENTS } from '../assessment/bodyChartSegments';
import { cleanAreas, COMPLAINT_AREAS } from '../assessment/complaintAreas';
import type { ComplaintAreaKey, HistoryV14, RegionKey } from '../assessment/payload';
import type { FmSegment } from './fmPayload';

export type HistoryListKey = 'surgeries' | 'traumas' | 'previousPainHistory';

export interface FmHistoryRow {
  /** Which Core list the row lives in, and where, so an edit goes back to the same row. */
  ref: { list: HistoryListKey; index: number };
  /** The stored recovery value ('Full' | 'Partial' | 'Ongoing' | 'Unknown'), for the status pills. */
  recovery?: string;
  kind: 'Surgery' | 'Injury' | 'Past pain';
  date?: string;
  region?: string;
  /** The area picked (an older row has only a region). */
  area?: ComplaintAreaKey;
  side?: string;
  detail?: string;
  /** "Recovered", "Residual issues", "Still symptomatic", or the past-pain status. */
  status?: string;
  tone: 'rust' | 'amber' | 'quiet';
  scar: boolean;
  residual: string[];
  /** The FM segments this row's region covers; more than one means the therapist chooses (Shoulder, Hip, Ankle / Foot, Wrist / Hand). */
  segments: FmSegment[];
}

const RECOVERY_LABEL: Readonly<Record<string, string>> = {
  Full: 'Recovered',
  Partial: 'Residual issues',
  Ongoing: 'Still symptomatic',
  Unknown: 'Unknown',
};

/** An area names one segment; an older row with only a region falls back to that region's segments. */
function segmentsFor(region: string | undefined, area?: unknown): FmSegment[] {
  const a = cleanAreas([area])[0];
  if (a) return [COMPLAINT_AREAS[a].segment];
  const codes = REGION_TO_SEGMENTS[region as RegionKey];
  return (codes ?? []).map((c) => (c === 'CP' ? 'CP' : (c as FmSegment)));
}

/** Newest first; undated rows last (the same order as the Core timeline). */
export function fmHistoryRows(h: HistoryV14): FmHistoryRow[] {
  const rows: FmHistoryRow[] = [];
  const recTone = (rec: string | undefined, scar: boolean): FmHistoryRow['tone'] =>
    rec === 'Ongoing' ? 'rust' : rec === 'Partial' || scar ? 'amber' : 'quiet';

  (h.surgeries ?? []).forEach((s, index) => {
    rows.push({
      ref: { list: 'surgeries', index }, recovery: s.recovery,
      kind: 'Surgery', date: s.date, region: s.region, area: cleanAreas([s.area])[0], side: s.side, detail: s.detail,
      status: s.recovery ? RECOVERY_LABEL[s.recovery] : undefined,
      tone: recTone(s.recovery, Boolean(s.adherentScar)),
      scar: Boolean(s.adherentScar), residual: s.residual ?? [], segments: segmentsFor(s.region, s.area),
    });
  });
  (h.traumas ?? []).forEach((t, index) => {
    rows.push({
      ref: { list: 'traumas', index }, recovery: t.recovery,
      kind: 'Injury', date: t.date, region: t.region, area: cleanAreas([t.area])[0], side: t.side, detail: t.detail,
      status: t.recovery ? RECOVERY_LABEL[t.recovery] : undefined,
      tone: recTone(t.recovery, Boolean(t.adherentScar)),
      scar: Boolean(t.adherentScar), residual: t.residual ?? [], segments: segmentsFor(t.region, t.area),
    });
  });
  (h.previousPainHistory ?? []).forEach((r, index) => {
    const status = typeof r.status === 'string' ? r.status : undefined;
    rows.push({
      ref: { list: 'previousPainHistory', index },
      kind: 'Past pain',
      date: typeof r.date === 'string' ? r.date : undefined,
      region: typeof r.region === 'string' ? r.region : undefined,
      area: cleanAreas([r.area])[0],
      side: typeof r.side === 'string' ? r.side : undefined,
      detail: typeof r.detail === 'string' ? r.detail : undefined,
      status,
      tone: status?.startsWith('Ongoing') ? 'rust' : 'quiet',
      scar: false, residual: [],
      segments: segmentsFor(typeof r.region === 'string' ? r.region : undefined, r.area),
    });
  });
  const key = (d?: string) => {
    const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec((d ?? '').trim());
    return m ? Number(m[1]) * 10000 + Number(m[2] ?? 0) * 100 + Number(m[3] ?? 0) : 0;
  };
  return rows.map((r, i) => ({ r, i })).sort((a, b) => key(b.r.date) - key(a.r.date) || a.i - b.i).map((x) => x.r);
}
