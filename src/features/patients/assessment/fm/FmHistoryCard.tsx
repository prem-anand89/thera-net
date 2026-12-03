/**
 * FM Card 2 — History (FM plan rev 3.1, §4; release 1: read-only). These are the Core history rows, never copies:
 * still symptomatic rust, residual issues amber, an adherent scar marked, recovered / resolved quiet — the likely
 * culprits to palpate in Card 3. Editing stays in Core (FM edits them in place in release 2).
 */
import { COMPLAINT_AREAS } from '@/domain/assessment/complaintAreas';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { regionLabel } from '@/domain/assessment/regions';
import { fmHistoryRows, type FmHistoryRow } from '@/domain/fm/fmHistory';
import { sideLetter } from '@/domain/fm/fmPatterns';
import { FmCardHeader } from './FmCardHeader';

const TONE: Readonly<Record<FmHistoryRow['tone'], { stripe: string; pill: string }>> = {
  rust: { stripe: 'shadow-[inset_4px_0_0_var(--rust)]', pill: 'bg-[var(--rust-light)] text-[var(--rust)]' },
  amber: { stripe: 'shadow-[inset_4px_0_0_var(--amber)]', pill: 'bg-[var(--amber-light)] text-[var(--amber-strong)]' },
  quiet: { stripe: '', pill: 'bg-[var(--paper)] text-[var(--muted)]' },
};

const dmy = (d?: string) => (d ?? '').slice(0, 10) || '—';
const sideOf = (s?: string) => (s === 'Left' || s === 'Right' || s === 'Bilateral' ? sideLetter(s) : '');

export function FmHistoryCard({ payload, isPhone = false }: { payload: AssessmentPayloadV14; isPhone?: boolean }) {
  const rows = fmHistoryRows(payload.history);
  const where = (r: FmHistoryRow) => {
    const area = r.area ? COMPLAINT_AREAS[r.area].label : r.region && r.region !== 'Other' ? regionLabel(r.region) : r.region ?? '';
    return [area, sideOf(r.side)].filter(Boolean).join(' · ') || '—';
  };
  const segs = (r: FmHistoryRow) => r.segments.join(' / ');
  const status = (r: FmHistoryRow) => (
    <span className="flex flex-wrap items-center gap-1">
      {r.status && <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONE[r.tone].pill}`}>{r.status}</span>}
      {r.residual.map((t) => (
        <span key={t} className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[11.5px]">{t}</span>
      ))}
      {r.scar && <span className="rounded-full border border-[var(--rust)] px-2 py-0.5 text-[11.5px] text-[var(--rust)]">Adherent scar</span>}
    </span>
  );

  return (
    <section id="fm-card-history" data-testid="fm-card-history" className="scroll-mt-28 space-y-3">
      <FmCardHeader number={2} title="History" hint="The Core history rows — change them in History; old injuries and surgeries are the likely places to palpate" />
      {rows.length === 0 ? (
        <p data-testid="fm-history-empty" className="rounded-lg border border-dashed border-[var(--border)] px-3 py-3 text-xs text-[var(--muted)]">
          No surgeries, injuries or past pain recorded. Add them in the History section.
        </p>
      ) : isPhone ? (
        <div className="space-y-1.5">
          {rows.map((r, i) => (
            <div key={i} data-testid="fm-history-row" className={`space-y-1 rounded-lg border border-[var(--border)] p-2.5 text-[13px] ${TONE[r.tone].stripe}`}>
              <div className="flex flex-wrap items-baseline gap-x-2">
                <b>{r.kind}</b>
                <span className="text-[var(--muted)]">{where(r)}</span>
                <span className="font-num ml-auto text-xs text-[var(--muted)]">{dmy(r.date)}</span>
              </div>
              {r.detail && <div>{r.detail}</div>}
              {status(r)}
            </div>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
          <table className="w-full min-w-[640px] border-collapse text-[13px]">
            <thead>
              <tr className="bg-[var(--paper)] text-left text-[11px] uppercase tracking-wide text-[var(--muted)]">
                {['Type', 'Where', 'Segment', 'Date', 'Diagnosis', 'Status'].map((h) => (
                  <th key={h} className="whitespace-nowrap border-b border-[var(--border)] px-2.5 py-1.5 font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} data-testid="fm-history-row" className={`border-b border-[var(--border)]/60 align-top last:border-b-0 ${TONE[r.tone].stripe}`}>
                  <td className="whitespace-nowrap px-2.5 py-2">{r.kind}</td>
                  <td className="whitespace-nowrap px-2.5 py-2">{where(r)}</td>
                  <td className="font-num whitespace-nowrap px-2.5 py-2 font-semibold">{segs(r) || '—'}</td>
                  <td className="font-num whitespace-nowrap px-2.5 py-2 tabular-nums">{dmy(r.date)}</td>
                  <td className="px-2.5 py-2">{r.detail || '—'}</td>
                  <td className="px-2.5 py-2">{status(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
