import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import type { PatientProfileBackTarget } from '@/app/router';
import { Button } from '@/components/Button';
import { ErrorNote } from '@/components/ui';
import { hintLine, type SchoolKey } from '@/domain/assessment/hints';
import { chiefComplaintSentence } from '@/domain/assessment/sentences/chiefComplaint';
import { historySentence } from '@/domain/assessment/sentences/history';
import { impressionSentence } from '@/domain/assessment/sentences/impression';
import { interventionSentence } from '@/domain/assessment/sentences/intervention';
import { objectiveSentence } from '@/domain/assessment/sentences/objective';
import { planSentence } from '@/domain/assessment/sentences/plan';
import { safetySentence } from '@/domain/assessment/sentences/safety';
import { secondarySentence } from '@/domain/assessment/sentences/secondary';
import { formatDateDM } from '@/domain/fiscalYear';
import { PatientFollowUpLine } from '@/features/followUp/PatientFollowUpLine';
import { assessmentSelectCls, SectionShell } from './AssessmentControls';
import { AssessmentRightRail, collectActivePrecautions } from './AssessmentRightRail';
import { ChiefComplaintSection } from './ChiefComplaintSection';
import { HistorySection } from './HistorySection';
import { SafetySection } from './SafetySection';
import { useAssessmentEditor, type AssessmentSectionKey } from './useAssessmentEditor';

const RAIL_STORAGE_KEY = 'theranet.assessment.railOpen';

const SCHOOLS_OFF: Record<SchoolKey, boolean> = {
  fm: false,
  vm: false,
  cst: false,
  nkt: false,
  dns: false,
};

interface NavGroup {
  label: string;
  items: readonly { key: AssessmentSectionKey; label: string }[];
}

const SOAP_NAV: readonly NavGroup[] = [
  {
    label: 'Subjective',
    items: [
      { key: 'chiefComplaint', label: 'Chief complaint' },
      { key: 'history', label: 'History' },
      { key: 'safety', label: 'Safety' },
    ],
  },
  {
    label: 'Objective',
    items: [{ key: 'objective', label: 'Objective' }],
  },
  {
    label: 'Assessment',
    items: [{ key: 'impression', label: 'Impression' }],
  },
  {
    label: 'Treatment & plan',
    items: [
      { key: 'intervention', label: 'Intervention' },
      { key: 'plan', label: 'Plan & goals' },
    ],
  },
];

function readInitialRailOpen(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const saved = window.localStorage.getItem(RAIL_STORAGE_KEY);
    if (saved === '0') return false;
    if (saved === '1') return true;
  } catch {
    // ignore storage errors
  }
  return window.innerWidth >= 1280;
}

/**
 * Assessment editor (v1.4) — built side by side with legacy `NoteEditorPage.tsx`.
 * Gated to pilot clinics via `NoteEditorDispatch.tsx`.
 */
export function AssessmentEditorPage() {
  const navigate = useNavigate();
  const { patientId, noteId } = useParams({ strict: false }) as {
    patientId: string;
    noteId?: string;
  };
  const { visitId, appointmentId, from: backTo } = useSearch({ strict: false }) as {
    visitId?: string;
    appointmentId?: string;
    from?: PatientProfileBackTarget;
  };

  const handleNoteIdResolved = useCallback(
    (resolvedId: string) => {
      if (noteId === resolvedId) return;
      void navigate({
        to: '/patients/$patientId/notes/$noteId',
        params: { patientId, noteId: resolvedId },
        replace: true,
        search: {
          ...(visitId ? { visitId } : {}),
          ...(appointmentId ? { appointmentId } : {}),
          ...(backTo ? { from: backTo } : {}),
        },
      });
    },
    [navigate, patientId, noteId, visitId, appointmentId, backTo],
  );

  const handleSaved = useCallback(() => {
    void navigate({
      to: '/patients/$patientId',
      params: { patientId },
      search: backTo ? { from: backTo } : undefined,
    });
  }, [navigate, patientId, backTo]);

  const editor = useAssessmentEditor({
    patientId,
    noteId,
    visitId: visitId ?? null,
    appointmentId: appointmentId ?? null,
    onNoteIdResolved: handleNoteIdResolved,
    onSaved: handleSaved,
  });

  const [railOpen, setRailOpen] = useState<boolean>(readInitialRailOpen);
  const [activeSection, setActiveSection] = useState<AssessmentSectionKey>('chiefComplaint');
  const [folded, setFolded] = useState<Record<AssessmentSectionKey, boolean>>({
    chiefComplaint: false,
    history: true,
    safety: true,
    objective: true,
    impression: true,
    intervention: true,
    plan: true,
  });

  // The v1.4 editor's three zones need a wider page than the app's 1280 px. Only this page widens it
  // (Shell reads the flag), so the legacy editor, print pages and other clinics are unchanged.
  useEffect(() => {
    document.documentElement.dataset.wideMain = '1';
    return () => {
      delete document.documentElement.dataset.wideMain;
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(RAIL_STORAGE_KEY, railOpen ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [railOpen]);

  const summaries = useMemo(
    () => ({
      chiefComplaint: chiefComplaintSentence(editor.payload, 'fold'),
      secondary: secondarySentence(editor.payload, 'fold'),
      history: historySentence(editor.payload, 'fold'),
      safety: safetySentence(editor.payload, 'fold'),
      objective: objectiveSentence(editor.payload, 'fold'),
      impression: impressionSentence(editor.payload, 'fold'),
      intervention: interventionSentence(editor.payload, 'fold'),
      plan: planSentence(editor.payload, 'fold'),
    }),
    [editor.payload],
  );

  const precautions = useMemo(() => collectActivePrecautions(editor.payload), [editor.payload]);
  const objectiveHints = useMemo(() => hintLine(editor.payload, SCHOOLS_OFF), [editor.payload]);

  const touchedCount = useMemo(() => {
    const keys: AssessmentSectionKey[] = [
      'chiefComplaint',
      'history',
      'safety',
      'objective',
      'impression',
      'intervention',
      'plan',
    ];
    return keys.filter((k) => Boolean(summaries[k])).length;
  }, [summaries]);

  function toggleFold(key: AssessmentSectionKey) {
    setFolded((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function jumpTo(key: AssessmentSectionKey) {
    setActiveSection(key);
    setFolded((prev) => ({ ...prev, [key]: false }));
    requestAnimationFrame(() => {
      document.getElementById(`sec-${key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  if (!editor.canViewClinicalNotes) {
    return (
      <div className="mx-auto max-w-2xl p-6">
        <ErrorNote message="You do not have permission to view clinical assessments." />
      </div>
    );
  }

  if (!editor.ready || !editor.patient) {
    return (
      <div className="mx-auto max-w-5xl p-6 text-sm text-[var(--muted)]">
        Loading assessment…
      </div>
    );
  }

  const lenses = editor.payload.lenses ?? { msk: true, neuro: false, cardio: false, internal: false };

  return (
    <div className="pb-16">
      {/* Sticky assessment sub-bar — sits cleanly below Shell's sticky app header */}
      <header className="sticky top-[var(--app-header-h,3.5rem)] z-20 -mx-4 border-b border-[var(--border)] bg-[var(--surface)]/95 px-4 py-2 backdrop-blur-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            to="/patients/$patientId"
            params={{ patientId }}
            search={backTo ? { from: backTo } : undefined}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)]"
          >
            ← {editor.patient.name}
          </Link>

          <div className="flex min-w-0 items-center gap-2">
            <h1 className="font-display text-sm font-semibold text-[var(--ink)]">Assessment</h1>
            {editor.patient.mrno && (
              <span className="font-num rounded bg-[var(--paper)] px-1.5 py-0.5 text-xs text-[var(--muted)] tabular-nums">
                {editor.patient.mrno}
              </span>
            )}
            {editor.visitDate && (
              <span className="font-num hidden text-xs text-[var(--muted)] tabular-nums sm:inline">
                · {formatDateDM(editor.visitDate)}
              </span>
            )}
            {editor.status === 'completed' && (
              <span className="rounded-full bg-[var(--moss-light)] px-2 py-0.5 text-[11px] font-semibold text-[var(--moss-strong)]">
                Completed
              </span>
            )}
          </div>

          <div className="hidden text-xs desktop:block">
            <PatientFollowUpLine patient={editor.patient} />
          </div>

          {/* Quiet read-only Precautions pill */}
          {precautions.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--amber)]/35 bg-[var(--amber-light)] px-2.5 py-0.5 text-xs font-semibold text-[var(--amber-strong)]">
              Precaution: {precautions[0]}
              {precautions.length > 1 ? ` +${precautions.length - 1}` : ''}
            </span>
          )}

          <div className="ml-auto flex flex-wrap items-center gap-2">
            <select
              aria-label="Attending therapist"
              disabled={editor.readOnly}
              value={editor.therapistId}
              onChange={(e) => editor.setTherapistId(e.target.value)}
              className={`${assessmentSelectCls} max-w-[170px] text-xs`}
            >
              {(editor.therapists ?? []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>

            {!editor.readOnly && (
              <span className="text-xs text-[var(--muted)]" role="status">
                {editor.saveIndicator === 'saving'
                  ? 'Saving…'
                  : editor.saveIndicator === 'unsaved'
                    ? 'Unsaved'
                    : 'Saved'}
              </span>
            )}

            <Button
              type="button"
              onClick={() => setRailOpen((v) => !v)}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${railOpen
                  ? 'border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)]'
                }`}
            >
              Body chart
            </Button>

            {editor.persistedNoteId && editor.canPrintNotes && (
              <Link
                to="/patients/$patientId/notes/$noteId/print"
                params={{ patientId, noteId: editor.persistedNoteId }}
                search={backTo ? { from: backTo } : undefined}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)]"
              >
                Print
              </Link>
            )}

            {!editor.readOnly && (
              <>
                <Button
                  type="button"
                  disabled={editor.busy}
                  onClick={() => void editor.save('draft')}
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] hover:border-[var(--teal)] disabled:opacity-50"
                >
                  Save draft
                </Button>
                <Button
                  type="button"
                  disabled={editor.busy}
                  onClick={() => void editor.save('completed')}
                  className="rounded-lg bg-[var(--teal)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--teal-strong)] disabled:opacity-50"
                >
                  Complete
                </Button>
              </>
            )}
          </div>
        </div>
      </header>

      <div className="pt-2 desktop:hidden">
        <PatientFollowUpLine patient={editor.patient} />
      </div>
      {editor.error && (
        <div className="mt-3">
          <ErrorNote message={editor.error} />
        </div>
      )}

      {/* 3-zone shell: Left SOAP rail · Center continuous sheet · Right collapsible rail */}
      <div className="flex items-start gap-5 pt-4">
        {/* Left SOAP navigation rail (desktop) */}
        <nav
          aria-label="Assessment sections"
          className="sticky top-[calc(var(--app-header-h,3.5rem)+4.25rem)] hidden w-[180px] shrink-0 desktop:block"
        >
          {SOAP_NAV.map((group) => (
            <div key={group.label} className="mb-4">
              <div className="font-display px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
                {group.label}
              </div>
              {group.items.map((item) => {
                const isDone = Boolean(summaries[item.key]);
                const isActive = activeSection === item.key;
                return (
                  <Button
                    key={item.key}
                    type="button"
                    onClick={() => jumpTo(item.key)}
                    className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors ${isActive
                        ? 'bg-[var(--teal-light)] font-semibold text-[var(--teal-strong)]'
                        : 'text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]'
                      }`}
                  >
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${isDone ? 'bg-[var(--teal)]' : 'bg-[var(--border)]'
                        }`}
                    />
                    {item.label}
                  </Button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Center canvas */}
        <main className="min-w-0 flex-1">
          {/* Mobile/tablet horizontal section bar */}
          <div className="mb-3 flex gap-1.5 overflow-x-auto pb-1 desktop:hidden">
            {SOAP_NAV.flatMap((g) => g.items).map((item) => (
              <Button
                key={item.key}
                type="button"
                onClick={() => jumpTo(item.key)}
                className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-medium ${activeSection === item.key
                    ? 'border-[var(--teal)] bg-[var(--teal-light)] font-semibold text-[var(--teal-strong)]'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]'
                  }`}
              >
                {item.label}
              </Button>
            ))}
          </div>

          {/* Focus bar + Progress strip */}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
                Focus
              </span>
              {(
                [
                  ['msk', 'Musculoskeletal'],
                  ['neuro', 'Neuro'],
                  ['cardio', 'Cardio'],
                  ['internal', 'Internal'],
                ] as const
              ).map(([key, label]) => {
                const active = Boolean(lenses[key]);
                return (
                  <Button
                    key={key}
                    type="button"
                    disabled={editor.readOnly}
                    aria-pressed={active}
                    onClick={() =>
                      editor.updatePayload((prev) => ({
                        ...prev,
                        lenses: {
                          msk: prev.lenses?.msk ?? true,
                          neuro: prev.lenses?.neuro ?? false,
                          cardio: prev.lenses?.cardio ?? false,
                          internal: prev.lenses?.internal ?? false,
                          [key]: !active,
                        },
                      }))
                    }
                    className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${active
                        ? 'border-[var(--teal)] bg-[var(--teal-light)] font-semibold text-[var(--teal-strong)]'
                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--teal)]'
                      }`}
                  >
                    {label}
                  </Button>
                );
              })}
            </div>

            <div className="font-num text-xs text-[var(--muted)] tabular-nums">
              {touchedCount} of 7 sections recorded
            </div>
          </div>

          {/* Single continuous document sheet */}
          <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
            {/* 1. Chief complaint */}
            <SectionShell
              id="sec-chiefComplaint"
              number={1}
              title="Chief complaint"
              folded={folded.chiefComplaint}
              summary={summaries.chiefComplaint}
              secondarySummary={summaries.secondary}
              emptyText="Nothing recorded yet"
              onToggleFold={() => toggleFold('chiefComplaint')}
            >
              <ChiefComplaintSection
                payload={editor.payload}
                onChange={editor.updatePayload}
                readOnly={editor.readOnly}
              />
            </SectionShell>

            {/* 2. History */}
            <SectionShell
              id="sec-history"
              number={2}
              title="History"
              folded={folded.history}
              summary={summaries.history}
              emptyText="Nothing recorded yet"
              onToggleFold={() => toggleFold('history')}
            >
              <HistorySection
                payload={editor.payload}
                onChange={editor.updatePayload}
                readOnly={editor.readOnly}
              />
            </SectionShell>

            {/* 3. Safety */}
            <SectionShell
              id="sec-safety"
              number={3}
              title="Safety"
              folded={folded.safety}
              summary={summaries.safety}
              emptyText="Not screened"
              onToggleFold={() => toggleFold('safety')}
            >
              <SafetySection
                payload={editor.payload}
                onChange={editor.updatePayload}
                readOnly={editor.readOnly}
              />
            </SectionShell>

            {/* 4–7: Upcoming P3 slices (live sentence fold works immediately for any loaded v1.4 data) */}
            {(
              [
                ['objective', 4, 'Objective', 'Nothing recorded yet'],
                ['impression', 5, 'Clinical impression', 'Nothing recorded yet'],
                ['intervention', 6, 'Intervention', 'Nothing recorded yet'],
                ['plan', 7, 'Plan & goals', 'Nothing recorded yet'],
              ] as const
            ).map(([key, num, title, emptyText]) => (
              <SectionShell
                key={key}
                id={`sec-${key}`}
                number={num}
                title={title}
                folded={folded[key]}
                summary={summaries[key]}
                emptyText={emptyText}
                onToggleFold={() => toggleFold(key)}
              >
                <div className="space-y-2 text-sm text-[var(--muted)]">
                  {summaries[key] && <p className="text-[var(--ink)]">{summaries[key]}</p>}
                  <p className="text-xs">
                    {title} controls are being built in the next P3 slice.
                  </p>
                  {key === 'objective' && objectiveHints && (
                    <div className="mt-3 border-t border-[var(--border)] pt-2.5 text-xs text-[var(--muted)]">
                      {objectiveHints}
                    </div>
                  )}
                </div>
              </SectionShell>
            ))}
          </div>
        </main>

        {/* Right collapsible rail / drawer / sheet */}
        <AssessmentRightRail
          open={railOpen}
          onClose={() => setRailOpen(false)}
          payload={editor.payload}
          readOnly={editor.readOnly}
          onJump={jumpTo}
          onSelectRegion={(region, side) =>
            editor.updatePayload((prev) => ({
              ...prev,
              chiefComplaint: {
                ...prev.chiefComplaint,
                anatomicalRegion: region,
                ...(side ? { side } : {}),
              },
            }))
          }
        />
      </div>
    </div>
  );
}
