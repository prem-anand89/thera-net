import type { Payment, UUID } from './types';
import type { Paise } from './money';

/** One payment as staff took it: usually one row, several when it was spread over the visits of one bill. */
export interface PaymentLine {
  key: string;
  ids: UUID[];
  amountPaise: Paise;
  method: Payment['method'];
  receivedDate: string;
  notes: string | null;
  fromAdvance: boolean;
  visitIds: UUID[];
  /** What was given back from it, newest last. Amounts are positive here. */
  refunds: { ids: UUID[]; amountPaise: Paise; method: Payment['method']; receivedDate: string; notes: string | null }[];
  refundedPaise: Paise;
}

type Group = { ids: UUID[]; visitIds: UUID[]; rows: Payment[] };

/** Rows with the same details on different visits are one payment; two equal ones on the same visit stay two. */
function group(rows: readonly Payment[], extraKey: (p: Payment) => string): Map<string, Group> {
  const seen = new Map<string, number>();
  const out = new Map<string, Group>();
  for (const p of [...rows].sort((a, b) => a.receivedDate.localeCompare(b.receivedDate) || a.id.localeCompare(b.id))) {
    const base = [p.receivedDate, p.method, p.notes?.trim() ?? '', p.advanceId ?? '', extraKey(p)].join('\0');
    const onVisit = `${base}\0${p.visitId}`;
    const nth = seen.get(onVisit) ?? 0;
    seen.set(onVisit, nth + 1);
    const key = `${base}\0${nth}`;
    const g = out.get(key) ?? { ids: [], visitIds: [], rows: [] };
    g.ids.push(p.id);
    g.visitIds.push(p.visitId);
    g.rows.push(p);
    out.set(key, g);
  }
  return out;
}

const sum = (rows: readonly Payment[]) => rows.reduce((n, p) => n + p.amountPaise, 0);

export function paymentLines(payments: readonly Payment[]): PaymentLine[] {
  const lineOf = new Map<UUID, string>();
  const groups = group(payments.filter((p) => !p.refundOf), () => '');
  for (const [key, g] of groups) for (const id of g.ids) lineOf.set(id, key);
  const refunds = group(payments.filter((p) => p.refundOf), (p) => lineOf.get(p.refundOf!) ?? p.refundOf!);
  return [...groups].map(([key, g]) => {
    const own = [...refunds.values()].filter((r) => lineOf.get(r.rows[0]!.refundOf!) === key);
    const first = g.rows[0]!;
    return {
      key,
      ids: g.ids,
      amountPaise: sum(g.rows),
      method: first.method,
      receivedDate: first.receivedDate,
      notes: first.notes,
      fromAdvance: Boolean(first.advanceId),
      visitIds: g.visitIds,
      refunds: own.map((r) => ({
        ids: r.ids,
        amountPaise: -sum(r.rows),
        method: r.rows[0]!.method,
        receivedDate: r.rows[0]!.receivedDate,
        notes: r.rows[0]!.notes,
      })),
      refundedPaise: -own.reduce((n, r) => n + sum(r.rows), 0),
    };
  });
}
