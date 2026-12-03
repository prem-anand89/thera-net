/**
 * Card 5 — Movement verification (Mo/Ve) rules (FM plan rev 3.1, §4.5). The rows follow Card 1: every painful movement
 * of a complaint is a Mo/Ve row, filed under the complaint's main segment (Pre defaults to the complaint's pain now);
 * the therapist can add a movement of their own. Only the numbers the therapist types (and their own rows) are stored in `moVe`. Pure.
 */
import { fmComplaintGroups } from './fmBridge';
import { FM_MOVE_PAIRS, readFm, type FmModuleV1, type FmMoVe, type FmMovePair, type FmRowSide, type FmSegment } from './fmPayload';
import type { AssessmentPayloadV14 } from '../assessment/payload';

export interface MoVeRow {
  key: string;
  segment: FmSegment;
  side?: FmRowSide;
  movement: string;
  pair?: FmMovePair;
  /** Pre-treatment 0–10 (the complaint's pain now until typed). */
  pre?: number;
  post?: number;
  /** True when the movement comes from Card 1 (it cannot be removed here). */
  fromCard1: boolean;
  preSuggested?: boolean;
}

export const moVeKey = (m: { segment: string; side?: string; movement: string }) => `${m.segment}|${m.side ?? ''}|${m.movement.trim().toLowerCase()}`;

const clamp = (n: number) => Math.max(0, Math.min(10, Math.round(n)));

export function moVeRows(p: Pick<AssessmentPayloadV14, 'chiefComplaint' | 'modules'>): MoVeRow[] {
  const stored = new Map((readFm(p)?.moVe ?? []).map((m) => [moVeKey(m), m]));
  const rows: MoVeRow[] = [];
  const seen = new Set<string>();
  for (const g of fmComplaintGroups(p)) {
    const r = { segment: g.main.segment, side: g.main.side, vrs: g.pain };
    for (const movement of g.painful) {
      const key = moVeKey({ segment: r.segment, side: r.side, movement });
      if (seen.has(key)) continue;
      seen.add(key);
      const s = stored.get(key);
      const pre = s?.pre ?? r.vrs;
      rows.push({ key, segment: r.segment, ...(r.side ? { side: r.side } : {}), movement, ...(s?.pair ? { pair: s.pair } : {}), ...(pre !== undefined ? { pre } : {}), ...(s?.post !== undefined ? { post: s.post } : {}), fromCard1: true, ...(s?.pre === undefined && r.vrs !== undefined ? { preSuggested: true } : {}) });
    }
  }
  for (const [key, s] of stored) {
    if (seen.has(key)) continue;
    rows.push({ key, segment: s.segment, ...(s.side ? { side: s.side } : {}), movement: s.movement, ...(s.pair ? { pair: s.pair } : {}), ...(s.pre !== undefined ? { pre: s.pre } : {}), ...(s.post !== undefined ? { post: s.post } : {}), fromCard1: false });
  }
  // Grouped by plane pair (chart order), movements without a pair last; otherwise the order stays as it was.
  const rank = (r: MoVeRow) => (r.pair ? FM_MOVE_PAIRS.indexOf(r.pair) : FM_MOVE_PAIRS.length);
  return rows.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i).map((x) => x.r);
}

/** Change after treatment: negative = better (pain went down). */
export const moVeChange = (r: Pick<MoVeRow, 'pre' | 'post'>): number | undefined => (r.pre !== undefined && r.post !== undefined ? r.post - r.pre : undefined);

function put(fm: FmModuleV1 | undefined, next: FmMoVe[]): FmModuleV1 {
  const { moVe: _old, ...rest } = fm ?? { version: '1.0' as const };
  void _old;
  return { ...rest, ...(next.length ? { moVe: next } : {}) };
}

/** Types Pre and / or Post (null clears). A Card 1 movement with nothing typed is not stored at all. */
export function setMoVe(fm: FmModuleV1 | undefined, row: Pick<MoVeRow, 'segment' | 'side' | 'movement' | 'fromCard1'>, patch: { pre?: number | null; post?: number | null; pair?: FmMovePair | null }): FmModuleV1 {
  const key = moVeKey(row);
  const cur = fm?.moVe ?? [];
  const old = cur.find((m) => moVeKey(m) === key);
  const next: FmMoVe = { ...(old ?? { segment: row.segment, ...(row.side ? { side: row.side } : {}), movement: row.movement.trim() }) };
  if ('pre' in patch) {
    if (patch.pre == null) delete next.pre;
    else next.pre = clamp(patch.pre);
  }
  if ('post' in patch) {
    if (patch.post == null) delete next.post;
    else next.post = clamp(patch.post);
  }
  if ('pair' in patch) {
    if (patch.pair == null) delete next.pair;
    else next.pair = patch.pair;
  }
  const keep = !row.fromCard1 || next.pre !== undefined || next.post !== undefined || next.pair !== undefined;
  return put(fm, [...cur.filter((m) => moVeKey(m) !== key), ...(keep ? [next] : [])]);
}

/** A movement of the therapist's own (not in Card 1). */
export function addMoVe(fm: FmModuleV1 | undefined, m: { segment: FmSegment; side?: FmRowSide; movement: string; pair?: FmMovePair }): FmModuleV1 {
  const movement = m.movement.trim();
  if (!movement) return fm ?? { version: '1.0' };
  const key = moVeKey({ ...m, movement });
  const cur = fm?.moVe ?? [];
  if (cur.some((x) => moVeKey(x) === key)) return fm ?? { version: '1.0' };
  return put(fm, [...cur, { segment: m.segment, ...(m.side ? { side: m.side } : {}), ...(m.pair ? { pair: m.pair } : {}), movement }]);
}

export const removeMoVe = (fm: FmModuleV1 | undefined, key: string): FmModuleV1 => put(fm, (fm?.moVe ?? []).filter((m) => moVeKey(m) !== key));
