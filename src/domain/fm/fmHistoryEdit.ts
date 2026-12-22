/**
 * Editing the Core history rows from FM Card 2 (FM plan rev 3.1, §3 / §4): the rows stay in Core's own lists; these
 * only change them in place, with the same rules as the History section. Pure.
 */
import { historyAreaFields } from '../assessment/complaintAreas';
import type { ComplaintAreaKey, HistoryV14 } from '../assessment/payload';
import type { HistoryListKey } from './fmHistory';

export interface HistoryRef {
  list: HistoryListKey;
  index: number;
}

type Row = Record<string, unknown>;

function mapList(h: HistoryV14, list: HistoryListKey, fn: (rows: Row[]) => Row[]): HistoryV14 {
  const next = fn([...((h[list] as Row[] | undefined) ?? [])]);
  const { [list]: _old, ...rest } = h;
  void _old;
  return { ...rest, ...(next.length ? { [list]: next } : {}) } as HistoryV14;
}

export const patchHistoryRow = (h: HistoryV14, ref: HistoryRef, patch: Row): HistoryV14 =>
  mapList(h, ref.list, (rows) => rows.map((r, i) => (i === ref.index ? { ...r, ...patch } : r)));

export const removeHistoryRow = (h: HistoryV14, ref: HistoryRef): HistoryV14 => mapList(h, ref.list, (rows) => rows.filter((_, i) => i !== ref.index));

/** Recovery pills as in History: Residual issues / Still symptomatic keep the residual tags, Recovered clears them. */
export function recoveryPatch(recovery: 'Full' | 'Partial' | 'Ongoing' | undefined, cur: string | undefined): Row {
  const next = cur === recovery ? undefined : recovery;
  return { recovery: next, ...(next === 'Partial' || next === 'Ongoing' ? {} : { residual: undefined }) };
}

/** Picking an area stores it and the exam region derived from it. */
export const areaPatch = (area: ComplaintAreaKey): Row => ({ ...historyAreaFields(area) });

export interface NewHistoryEvent {
  kind: 'Surgery' | 'Injury' | 'Past pain';
  area?: ComplaintAreaKey;
  side?: 'Left' | 'Right' | 'Bilateral';
  /** Partial ISO date: a year, or year-month. */
  date?: string;
  detail?: string;
}

/** A new Core history row from FM Card 2 (may start empty and be filled in the Edit view). */
export function addHistoryEvent(h: HistoryV14, e: NewHistoryEvent): HistoryV14 {
  const list: HistoryListKey = e.kind === 'Surgery' ? 'surgeries' : e.kind === 'Injury' ? 'traumas' : 'previousPainHistory';
  const row: Row = {
    ...(e.area ? historyAreaFields(e.area) : {}),
    ...(e.side ? { side: e.side } : {}),
    ...(e.date?.trim() ? { date: e.date.trim() } : {}),
    ...(e.detail?.trim() ? { detail: e.detail.trim() } : {}),
  };
  return mapList(h, list, (rows) => [...rows, row]);
}
