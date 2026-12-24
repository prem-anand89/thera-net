import { Link } from '@tanstack/react-router';
import { Button } from '@/components/Button';
import { SheetDialog, linkChip, pillSmAccent, pillSmNeutral, pillSmPrimary } from '@/components/ui';
import { formatDateDM } from '@/domain/fiscalYear';
import type { PendingNotes } from '@/domain/pendingNotes';

const heading = 'mb-1 text-xs font-medium text-[var(--muted)]';
const rowCls = 'flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-[var(--border)] py-2 last:border-b-0';

/**
 * Workspace → Needs you → "N notes pending". My open drafts (Continue), my recent visits without a note (a button
 * named by the editor it opens, `target`), a one-screen batch link when a patient has 2+ visits needing session notes,
 * and a footer to the Ledger's Needs a note view for anything older than the window.
 */
export function PendingNotesSheet({
  open,
  onClose,
  pending,
  patientNameOf,
  timeZone,
}: {
  open: boolean;
  onClose: () => void;
  pending: PendingNotes;
  patientNameOf: (patientId: string) => string;
  /** The clinic's zone, for the day a draft was saved. */
  timeZone: string;
}) {
  // Patients with 2+ visits that all want session notes: offered "Add the missing notes (N)", oldest first.
  const batches = new Map<string, string[]>();
  for (const v of [...pending.visits].reverse()) {
    if (v.target !== 'session') continue;
    batches.set(v.patientId, [...(batches.get(v.patientId) ?? []), v.visitId]);
  }
  const batchShown = new Set<string>();
  const savedOn = (iso: string) =>
    new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));

  return (
    <SheetDialog
      open={open}
      title="Notes pending"
      onClose={onClose}
      footer={
        <>
          {pending.olderCount > 0 && (
            <Link to="/ledger" search={{ tab: 'visits', filter: 'not_documented' }} className={`${linkChip} justify-center`}>
              +{pending.olderCount} older → Ledger (Needs a note)
            </Link>
          )}
          <Button type="button" className={pillSmNeutral} onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {pending.drafts.length > 0 && (
          <section aria-label="Drafts to finish">
            <h3 className={heading}>Drafts to finish</h3>
            <ul>
              {pending.drafts.map((d) => (
                <li key={d.noteId} className={rowCls}>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-[var(--ink)]">{patientNameOf(d.patientId)}</div>
                    <div className="text-xs text-[var(--muted)]">
                      {d.noteMode === 'session' ? 'Session note' : 'Assessment'} · saved {formatDateDM(savedOn(d.updatedAt))}
                    </div>
                  </div>
                  <Link
                    to="/patients/$patientId/notes/$noteId"
                    params={{ patientId: d.patientId, noteId: d.noteId }}
                    search={{ from: '/workspace' }}
                    className={pillSmPrimary}
                    title={`Continue ${patientNameOf(d.patientId)}'s draft`}
                  >
                    Continue
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {pending.visits.length > 0 && (
          <section aria-label="Visits needing a note">
            <h3 className={heading}>Visits needing a note</h3>
            <ul>
              {pending.visits.map((v) => {
                const name = patientNameOf(v.patientId);
                const batchIds = batches.get(v.patientId) ?? [];
                const showBatch = v.target === 'session' && batchIds.length >= 2 && !batchShown.has(v.patientId);
                if (showBatch) batchShown.add(v.patientId);
                return (
                  <li key={v.visitId} className={rowCls}>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-[var(--ink)]">{name}</div>
                      <div className="text-xs text-[var(--muted)]">Visit {formatDateDM(v.visitDate)}</div>
                      {showBatch && (
                        <Link
                          to="/patients/$patientId/notes/session-batch"
                          params={{ patientId: v.patientId }}
                          search={{ visitIds: batchIds, from: '/workspace' }}
                          className={`${linkChip} mt-1`}
                        >
                          Add the missing notes ({batchIds.length})
                        </Link>
                      )}
                    </div>
                    {v.target === 'assessment' ? (
                      <span className="ml-auto flex shrink-0 items-center gap-1.5">
                        <Link
                          to="/patients/$patientId/notes/new"
                          params={{ patientId: v.patientId }}
                          search={{ visitId: v.visitId, from: '/workspace' }}
                          className={pillSmAccent}
                          title={`Assessment for ${name}, visit ${formatDateDM(v.visitDate)}`}
                        >
                          + Assessment
                        </Link>
                        <Link
                          to="/patients/$patientId/notes/new-session"
                          params={{ patientId: v.patientId }}
                          search={{ visitId: v.visitId, from: '/workspace' }}
                          className={pillSmNeutral}
                          title="Short note for now; the assessment can be done later"
                        >
                          Quick note
                        </Link>
                      </span>
                    ) : (
                      <Link
                        to="/patients/$patientId/notes/new-session"
                        params={{ patientId: v.patientId }}
                        search={{ visitId: v.visitId, from: '/workspace' }}
                        className={pillSmAccent}
                        title={`Session note for ${name}, visit ${formatDateDM(v.visitDate)}`}
                      >
                        + Session note
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </SheetDialog>
  );
}
