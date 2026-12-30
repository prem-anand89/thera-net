import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import type { PatientProfileBackTarget } from '@/app/router';
import { useClinic } from '@/app/clinicContext';
import { Button } from '@/components/Button';
import { PlanLock } from '@/components/PlanLock';
import { PLAN_TIER_LABELS, minimumTierFor } from '@/domain/plans';
import { dateInZone } from '@/domain/assessment/clinicalPicture';
import { safetyAlerts } from '@/domain/assessment/safetyAlerts';
import { clinicTimezone } from '@/domain/clinicRegion';
import { formatDateDM } from '@/domain/fiscalYear';
import { SessionNoteEditorView } from './SessionNoteEditorBody';
import { useSessionNoteEditor } from './useSessionNoteEditor';

/**
 * Redesigned Session Note editor (/patients/$patientId/notes/new-session and
 * mode-dispatched /notes/$noteId). Mirrors AssessmentEditorPage's 1-row sticky
 * header, `html[data-editor-focus]` mobile nav hiding, silent draft flush on ←,
 * Context drawer/card toggle, and ⋯ overflow actions.
 */
export function SessionNoteEditorPage({ onNoteIdTaken }: { onNoteIdTaken?: (noteId: string) => void } = {}) {
  // "Open the newer copy" starts the editor over from the stored note.
  const [copy, setCopy] = useState(0);
  return <SessionNoteEditorInner key={copy} onNoteIdTaken={onNoteIdTaken} onOpenNewerCopy={() => setCopy((c) => c + 1)} />;
}

function SessionNoteEditorInner({
  onNoteIdTaken,
  onOpenNewerCopy,
}: {
  onNoteIdTaken?: (noteId: string) => void;
  onOpenNewerCopy: () => void;
}) {
  const navigate = useNavigate();
  const { patientId, noteId } = useParams({ strict: false }) as {
    patientId: string;
    noteId?: string;
  };
  const {
    visitId: promptedVisitId,
    appointmentId: promptedAppointmentId,
    from: backTo,
  } = useSearch({ strict: false }) as {
    visitId?: string;
    appointmentId?: string;
    from?: PatientProfileBackTarget;
  };

  const clinic = useClinic();
  // The Clinical context is a side column on desktop (open) but a block above the form on phone / tablet: closed there until asked for.
  const [contextOpen, setContextOpen] = useState(
    () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(min-width: 62.5rem)').matches)
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const [exitToast, setExitToast] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.documentElement.dataset.editorFocus = '1';
    return () => {
      delete document.documentElement.dataset.editorFocus;
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const editor = useSessionNoteEditor({
    patientId,
    visitId: promptedVisitId ?? null,
    appointmentId: promptedAppointmentId ?? null,
    noteId,
    onNoteIdResolved: (resolvedId) => {
      onNoteIdTaken?.(resolvedId);
      void navigate({
        ignoreBlocker: true, // the same editor stays open
        to: '/patients/$patientId/notes/$noteId',
        params: { patientId, noteId: resolvedId },
        replace: true,
        search: {
          ...(promptedVisitId ? { visitId: promptedVisitId } : {}),
          ...(promptedAppointmentId ? { appointmentId: promptedAppointmentId } : {}),
          ...(backTo ? { from: backTo } : {}),
        },
      });
    },
    onSaved: (nextStatus) => {
      if (nextStatus === 'draft') {
        void navigate({
          to: '/patients/$patientId',
          params: { patientId },
          search: backTo ? { from: backTo } : undefined,
        });
      }
      // On 'completed', stay on the note to show SessionCompletedBanner!
    },
  });

  if (editor.patient === undefined) return null;

  // No header for a note that isn't this patient's: only the "not found" line, with the way back.
  if (editor.notFound) return <SessionNoteEditorView patientId={patientId} editor={editor} backTo={backTo} />;

  const alerts = editor.safetyAssessment ? safetyAlerts(editor.safetyAssessment) : [];
  const hasRedAlert = alerts.some((a) => a.label === 'Red flag');
  const dateLabel = formatDateDM(
    (editor.visitDate ?? dateInZone(new Date(), clinicTimezone(clinic))).slice(0, 10)
  );
  const isProgress = editor.payload.noteDepth === 'progress';

  async function handleExit() {
    const ok = await editor.flushDraft();
    if (!ok) return;
    setExitToast(true);
    void navigate({
      to: '/patients/$patientId',
      params: { patientId },
      search: backTo ? { from: backTo } : undefined,
    });
  }

  return (
    <div className="min-h-screen bg-[var(--paper)]">
      <header className="sticky top-[var(--app-header-h,3.5rem)] z-20 -mx-4 border-b border-[var(--border)] bg-[var(--surface)] px-7 py-2 tab:px-9 max-sm:-mt-[max(0.75rem,env(safe-area-inset-top))] max-sm:pt-[max(0.5rem,env(safe-area-inset-top))]">
        <div className="mx-auto flex max-w-5xl flex-nowrap items-center gap-2">
          <Button
            type="button"
            disabled={editor.busy}
            aria-label={`Back to ${editor.patient.name}`}
            title={editor.reopened ? 'Back (saves changes)' : 'Back (saves draft)'}
            onClick={() => void handleExit()}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm font-medium text-[var(--ink)] hover:border-[var(--teal)]"
          >
            ←
          </Button>

          {/* Phone: the name has its own line, so the chips can never push it out. */}
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-0.5 tab:flex-nowrap">
            <h1 className="font-display min-w-0 truncate text-sm max-tab:w-full font-semibold text-[var(--ink)]">
              {editor.patient.name}
            </h1>
            <span className="font-num shrink-0 rounded-full bg-[var(--paper)] px-2 py-0.5 text-[11px] font-medium text-[var(--muted)]">
              Visit {editor.visitNumber} · {dateLabel}
            </span>
            {editor.status === 'completed' && (
              <span
                data-testid="session-status-chip"
                className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  editor.reopened
                    ? 'bg-[var(--amber-light)] text-[var(--amber-strong)]'
                    : 'bg-[var(--moss-light)] text-[var(--moss-strong)]'
                }`}
              >
                {editor.reopened ? 'Completed · editing' : 'Completed'}
              </span>
            )}
            {editor.careSetting === 'home' && (
              <span className="shrink-0 rounded-full bg-[var(--teal-mist)] px-2 py-0.5 text-[11px] font-semibold text-[var(--teal-strong)]">
                Home
              </span>
            )}
            {alerts.length > 0 && (
              <span
                title={alerts.map((a) => `${a.label}: ${a.text}`).join(' · ')}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                  hasRedAlert
                    ? 'border-[var(--rust)]/40 bg-[var(--rust-light)] text-[var(--rust-text)]'
                    : 'border-[var(--amber)]/35 bg-[var(--amber-light)] text-[var(--amber-strong)]'
                }`}
              >
                <span aria-hidden="true">⚠</span>
                <span className="hidden max-w-[160px] truncate tab:inline">
                  {alerts[0].label}: {alerts[0].text}
                </span>
              </span>
            )}
          </div>

          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            {exitToast && (
              <span className="text-[11px] font-medium text-[var(--moss-strong)]">
                {editor.reopened ? 'Changes saved' : 'Draft saved'}
              </span>
            )}
            {editor.canReopen && (
              <Button
                type="button"
                data-testid="session-header-reopen-btn"
                disabled={editor.busy}
                onClick={() => {
                  setMenuOpen(false);
                  void editor.reopen();
                }}
                className="inline-flex min-h-8 items-center rounded-lg border border-[var(--teal)] bg-[var(--surface)] px-2.5 text-xs font-semibold text-[var(--teal-strong)] hover:bg-[var(--teal-mist)] disabled:opacity-50"
              >
                Edit
              </Button>
            )}
            <Button
              type="button"
              aria-pressed={contextOpen}
              onClick={() => setContextOpen((v) => !v)}
              className={`inline-flex min-h-8 items-center rounded-lg border px-2.5 text-xs font-medium ${
                contextOpen
                  ? 'border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]'
              }`}
            >
              Context
            </Button>

            {editor.canPrintNotes && editor.enrollmentId && (
              <Link
                to="/patients/$patientId/session-log/$enrollmentId"
                params={{ patientId, enrollmentId: editor.enrollmentId }}
                search={backTo ? { from: backTo } : undefined}
                className="hidden min-h-8 items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--muted)] hover:border-[var(--teal)] tab:inline-flex"
              >
                Print
              </Link>
            )}
            {editor.readOnly && editor.status === 'completed' && editor.enrollmentId && (
              <PlanLock ask={{ feature: 'notePrinting' }}>Print · {PLAN_TIER_LABELS[minimumTierFor('notePrinting')]}</PlanLock>
            )}

            <div ref={menuRef} className="relative">
              <Button
                type="button"
                aria-label="More session actions"
                title="More actions"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((o) => !o)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm text-[var(--muted)] hover:border-[var(--teal)]"
              >
                ⋯
              </Button>
              {menuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-full z-30 mt-1.5 min-w-[220px] space-y-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2 shadow-lg"
                >
                  {editor.canChangeTherapist && (
                    <label className="block px-2 py-1 text-[11px] font-medium text-[var(--muted)]">
                      Attending therapist
                      <select
                        aria-label="Attending therapist"
                        value={editor.therapistId}
                        onChange={(e) => editor.setTherapistId(e.target.value)}
                        className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs text-[var(--ink)]"
                      >
                        {(editor.therapists ?? []).map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {editor.canReopen && (
                    <Button
                      type="button"
                      role="menuitem"
                      data-testid="session-menu-reopen-btn"
                      disabled={editor.busy}
                      className="flex min-h-9 w-full items-center rounded-lg px-2.5 text-left text-xs font-semibold text-[var(--teal-strong)] hover:bg-[var(--paper)] disabled:opacity-50"
                      onClick={() => {
                        setMenuOpen(false);
                        void editor.reopen();
                      }}
                    >
                      Edit
                    </Button>
                  )}
                  {!editor.readOnly && (
                    <Button
                      type="button"
                      role="menuitem"
                      className="flex min-h-9 w-full items-center rounded-lg px-2.5 text-left text-xs font-medium text-[var(--ink)] hover:bg-[var(--paper)]"
                      onClick={() => {
                        editor.update('noteDepth', isProgress ? 'visit' : 'progress');
                        setMenuOpen(false);
                      }}
                    >
                      {isProgress ? 'Remove progress review' : 'Add progress review'}
                    </Button>
                  )}
                  {!noteId && (
                    <Link
                      to="/patients/$patientId/notes/new"
                      params={{ patientId }}
                      search={{
                        ...(promptedVisitId ? { visitId: promptedVisitId } : {}),
                        ...(backTo ? { from: backTo } : {}),
                      }}
                      role="menuitem"
                      className="flex min-h-9 w-full items-center rounded-lg px-2.5 text-left text-xs font-medium text-[var(--teal-strong)] hover:bg-[var(--paper)]"
                    >
                      Switch to full assessment →
                    </Link>
                  )}
                  <Link
                    to="/patients/$patientId/notes/new"
                    params={{ patientId }}
                    search={backTo ? { from: backTo } : undefined}
                    role="menuitem"
                    className="flex min-h-9 w-full items-center rounded-lg px-2.5 text-left text-xs font-medium text-[var(--ink)] hover:bg-[var(--paper)]"
                  >
                    Start re-assessment
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <SessionNoteEditorView
        patientId={patientId}
        editor={editor}
        backTo={backTo}
        contextOpen={contextOpen}
        onOpenNewerCopy={onOpenNewerCopy}
      />
    </div>
  );
}
