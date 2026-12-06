// The Visit Summary: one page for the patient after an assessment. Built from the saved assessment, with the therapist's
// own rewording kept apart from the clinical record (`consultation_notes.patient_summary`), so it stays editable after
// the note is completed and never touches what was signed. See `domain/assessment/patientSummary.ts`.
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearch } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import type { PatientProfileBackTarget } from '@/app/router';
import { repos } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { usePermissions } from '@/app/usePermissions';
import { LockedSectionNotice } from '@/features/settings/settingsShared';
import { formatDateDMY } from '@/domain/fiscalYear';
import { publicLogoUrl } from '@/lib/supabase';
import { printedRegistrationNo, printedSignature } from '@/domain/documentIdentity';
import { PrintLetterhead } from '@/features/invoices/printChrome';
import { PAYLOAD_VERSION_V14, type AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { upcastToV14 } from '@/domain/assessment/upcast';
import {
  buildPatientSummary,
  SUMMARY_FOOTER,
  type PatientSummary,
  type PatientSummaryEdits,
  type SummaryBlockKey,
} from '@/domain/assessment/patientSummary';
import { clinicToday } from '@/features/hep/useHepData';
import { hepService } from '@/services/hepService';
import { hepMediaService } from '@/services/hepMediaService';
import { btnPrimary, btnSecondary, inputCls } from '@/components/ui';
import { PRINT_BACK_TOUCH, PRINT_EARLY_RETURN_SAFE, PRINT_TOOLBAR_SAFE } from '@/lib/safeArea';
import type { Clinic, Patient, Therapist } from '@/domain/types';

const EDIT_LABELS: Record<SummaryBlockKey, string> = {
  findings: 'Findings',
  goals: 'Goals (one per line)',
  exercises: 'Exercises',
  dos: "Do's (one per line)",
  donts: "Don'ts (one per line)",
  plan: 'Treatment Plan (one per line)',
  contact: 'When to Contact the Clinic',
};

/** Keys of the pictures a summary shows, without repeats. */
export function summaryPictureKeys(summary: PatientSummary): string[] {
  const keys = summary.blocks.flatMap((b) => (b.exercises ?? []).map((e) => e.pictureKey ?? '')).filter(Boolean);
  return [...new Set(keys)];
}

/** The page itself. Pictures that did not load (`failed`) fall back to text, so a missing picture never blocks printing. */
export function SummaryDocument({
  summary,
  clinic,
  patient,
  therapist,
  dateLabel,
  logoUrl,
  partnerLogoUrl,
  pictureUrls,
  failed,
  onPictureError,
}: {
  summary: PatientSummary;
  clinic: Clinic;
  patient: Patient;
  therapist: Therapist | undefined;
  dateLabel: string;
  logoUrl: string | null;
  partnerLogoUrl: string | null;
  pictureUrls: Record<string, string>;
  failed: ReadonlySet<string>;
  onPictureError: (key: string) => void;
}) {
  const signer = printedSignature(clinic, therapist, 'clinical');
  const signatureUrl = publicLogoUrl(signer.imagePath);
  const dosAndDonts = summary.blocks.filter((b) => b.key === 'dos' || b.key === 'donts');
  const rest = summary.blocks.filter((b) => b.key !== 'dos' && b.key !== 'donts');
  const beforeDos = rest.filter((b) => ['findings', 'goals', 'exercises'].includes(b.key));
  const afterDos = rest.filter((b) => ['plan', 'contact'].includes(b.key));

  const renderBlock = (b: PatientSummary['blocks'][number]) => (
    <section key={b.key} className="mt-5 break-inside-avoid">
      <h2 className="border-b border-[var(--doc-rule)] pb-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">{b.heading}</h2>
      {b.exercises && b.exercises.length > 0 ? (
        <ul className="mt-2 grid grid-cols-2 gap-x-6 gap-y-3 print:gap-y-2">
          {b.exercises.map((ex) => {
            const url = ex.pictureKey && !failed.has(ex.pictureKey) ? pictureUrls[ex.pictureKey] : undefined;
            return (
              <li key={ex.name} className="flex gap-3 break-inside-avoid text-sm">
                {url ? (
                  <img
                    src={url}
                    alt={ex.name}
                    className="h-20 w-20 flex-none rounded border border-[var(--border)] object-cover"
                    onError={() => ex.pictureKey && onPictureError(ex.pictureKey)}
                  />
                ) : null}
                <div className="min-w-0">
                  <p className="font-semibold text-[var(--ink)]">{ex.name}</p>
                  {ex.detail ? <p className="text-[var(--ink)]">{ex.detail}</p> : null}
                  {ex.note ? <p className="text-[var(--muted)]">{ex.note}</p> : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : b.lines.length === 1 && (b.key === 'findings' || b.key === 'contact') ? (
        <p className="mt-2 whitespace-pre-wrap text-sm text-[var(--ink)]">{b.lines[0]}</p>
      ) : (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[var(--ink)]">
          {b.lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      )}
    </section>
  );

  return (
    <div className="doc-paper mx-auto max-w-[210mm] bg-[var(--surface)] p-8 print:max-w-none print:p-0" data-testid="patient-summary-page">
      <PrintLetterhead
        clinic={clinic}
        logoUrl={logoUrl}
        partnerLogoUrl={partnerLogoUrl}
        registrationNo={printedRegistrationNo(clinic, null).letterhead}
        hideGst
      />
      <section className="mt-4 flex justify-between text-sm">
        <div>
          <p className="font-display font-semibold text-[var(--ink)]">{patient.name}</p>
          <p className="text-[var(--muted)]">Patient ID: {patient.mrno}</p>
        </div>
        <div className="text-right">
          <p className="text-lg font-bold text-[var(--ink)]">{summary.title}</p>
          <p className="text-[var(--muted)]">{dateLabel}</p>
        </div>
      </section>

      {beforeDos.map(renderBlock)}

      {dosAndDonts.length > 0 && (
        <section className="mt-5 break-inside-avoid" data-testid="summary-dos-donts">
          <h2 className="border-b border-[var(--doc-rule)] pb-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
            {"Do's and Don'ts"}
          </h2>
          <div className="mt-2 grid grid-cols-2 gap-6 text-sm">
            {dosAndDonts.map((b) => (
              <div key={b.key}>
                <p className="font-semibold text-[var(--ink)]">{b.key === 'dos' ? "Do's" : "Don'ts"}</p>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-[var(--ink)]">
                  {b.lines.map((l, i) => (
                    <li key={i}>{l}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}

      {afterDos.map(renderBlock)}

      <footer className="mt-10 flex items-end justify-between gap-6 border-t border-[var(--border)] pt-4 text-xs text-[var(--muted)]">
        <p className="max-w-[60%]">{summary.footer || SUMMARY_FOOTER}</p>
        <div className="text-center">
          {signatureUrl ? (
            <img src={signatureUrl} alt="" className="mb-1 h-10 w-40 object-contain object-bottom" />
          ) : (
            <div className="mb-1 h-10 w-40 border-b border-[var(--border)]" />
          )}
          <p>Signature</p>
          {signer.name && <p className="font-semibold text-[var(--ink)]">{signer.name}</p>}
          {signer.detail && <p>{signer.detail}</p>}
        </div>
      </footer>
    </div>
  );
}

const sameEdits = (a: PatientSummaryEdits, b: PatientSummaryEdits) => JSON.stringify(a) === JSON.stringify(b);

export function PatientSummaryPrintPage() {
  const clinic = useClinic();
  const { canPrintNotes, entitlementsLoading } = usePermissions();
  const { noteId } = useParams({ strict: false }) as { noteId: string };
  const { from: backTo } = useSearch({ strict: false }) as { from?: PatientProfileBackTarget };
  const note = useLiveQuery(() => repos.consultationNotes.get(noteId), [noteId]);
  const patient = useLiveQuery(() => (note ? repos.patients.get(note.patientId) : undefined), [note?.patientId]);
  const therapists = useLiveQuery(() => repos.therapists.list(clinic.id, true), [clinic.id]);
  const library = useLiveQuery(() => hepService.listCachedExercises(clinic.id), [clinic.id]);

  const saved = useMemo<PatientSummaryEdits>(() => (note?.patientSummary ?? {}) as PatientSummaryEdits, [note?.patientSummary]);
  const [edits, setEdits] = useState<PatientSummaryEdits | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const current = edits ?? saved;
  const dirty = edits !== null && !sameEdits(edits, saved);

  const logoUrl = useMemo(() => publicLogoUrl(clinic.logoPath), [clinic.logoPath]);
  const partnerLogoUrl = useMemo(() => publicLogoUrl(clinic.partnerHospitalLogoPath), [clinic.partnerHospitalLogoPath]);

  const payload: AssessmentPayloadV14 | null = useMemo(
    () => (note?.assessmentPayload?.version === PAYLOAD_VERSION_V14 ? upcastToV14(note.assessmentPayload) : null),
    [note?.assessmentPayload],
  );

  const summary = useMemo(
    () => (payload ? buildPatientSummary(payload, { phone: clinic.phone }, library ?? [], current) : null),
    [payload, clinic.phone, library, current],
  );
  // Every exercise, even ones the therapist removed, so the edit panel can bring them back.
  const allExerciseNames = useMemo(
    () =>
      payload
        ? (buildPatientSummary(payload, {}, [], { ...current, excludeExercises: [] })
            .blocks.find((b) => b.key === 'exercises')
            ?.exercises?.map((e) => e.name) ?? [])
        : [],
    [payload, current],
  );

  // Pictures: signed links need a connection. Offline, or on any error, the exercises simply print as text.
  const [pictureUrls, setPictureUrls] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const [picturesLoading, setPicturesLoading] = useState(false);
  const keysSig = summary ? summaryPictureKeys(summary).join('|') : '';
  useEffect(() => {
    const keys = keysSig ? keysSig.split('|') : [];
    if (keys.length === 0 || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      setPicturesLoading(false);
      return;
    }
    let live = true;
    setPicturesLoading(true);
    hepMediaService
      .mintViewUrls(clinic.id, keys)
      .then(async (urls) => {
        if (!live) return;
        setPictureUrls(urls);
        // Wait for the pictures so Print never starts on empty boxes; a slow or broken one is dropped after 5 s.
        await Promise.all(
          Object.entries(urls).map(
            ([key, url]) =>
              new Promise<void>((resolve) => {
                const img = new Image();
                const timer = setTimeout(() => {
                  if (live) setFailed((f) => new Set(f).add(key));
                  resolve();
                }, 5000);
                img.onload = () => {
                  clearTimeout(timer);
                  resolve();
                };
                img.onerror = () => {
                  clearTimeout(timer);
                  if (live) setFailed((f) => new Set(f).add(key));
                  resolve();
                };
                img.src = url;
              }),
          ),
        );
      })
      .catch(() => {
        if (live) setPictureUrls({});
      })
      .finally(() => {
        if (live) setPicturesLoading(false);
      });
    return () => {
      live = false;
    };
  }, [keysSig, clinic.id]);

  useEffect(() => {
    if (!note || !patient) return;
    const previousTitle = document.title;
    document.title = `Visit Summary ${patient.name} ${clinicToday(clinic, new Date(note.updatedAt))}`;
    return () => {
      document.title = previousTitle;
    };
  }, [note, patient, clinic]);

  if (!canPrintNotes) {
    return entitlementsLoading ? null : (
      <div className={`mx-auto max-w-xl ${PRINT_EARLY_RETURN_SAFE}`}>
        <LockedSectionNotice feature="notePrinting" sectionLabel="Printing and PDF export of notes" />
      </div>
    );
  }
  if (!note || patient === undefined) {
    return <div className={`${PRINT_EARLY_RETURN_SAFE} text-sm text-[var(--muted)]`}>Note not found (or not yet synced).</div>;
  }
  if (!payload || !summary) {
    return (
      <div className={`${PRINT_EARLY_RETURN_SAFE} text-sm text-[var(--muted)]`}>
        The Visit Summary is available for assessments in the current format only.{' '}
        <Link to="/patients/$patientId" params={{ patientId: patient.id }} search={backTo ? { from: backTo } : undefined} className="underline">
          ← Back
        </Link>
      </div>
    );
  }

  const therapist = therapists?.find((t) => t.id === note.therapistId);
  const dateLabel = formatDateDMY(clinicToday(clinic, new Date(note.updatedAt)));

  const setBlock = (key: SummaryBlockKey, patch: { text?: string | null; hidden?: boolean }) =>
    setEdits((prev) => {
      const base = prev ?? saved;
      const blocks = { ...(base.blocks ?? {}) };
      const cur = { ...(blocks[key] ?? {}) };
      if (patch.text === null) delete cur.text;
      else if (patch.text !== undefined) cur.text = patch.text;
      if (patch.hidden !== undefined) {
        if (patch.hidden) cur.hidden = true;
        else delete cur.hidden;
      }
      if (Object.keys(cur).length === 0) delete blocks[key];
      else blocks[key] = cur;
      return { ...base, blocks };
    });

  const toggleExercise = (name: string, include: boolean) =>
    setEdits((prev) => {
      const base = prev ?? saved;
      const ex = new Set(base.excludeExercises ?? []);
      if (include) ex.delete(name);
      else ex.add(name);
      return { ...base, excludeExercises: [...ex] };
    });

  const save = async () => {
    if (!edits) return;
    setSaving(true);
    setSaveError(null);
    try {
      const empty = !edits.blocks || Object.keys(edits.blocks).length === 0;
      const nothing = empty && !(edits.excludeExercises?.length) && !edits.showMemo;
      const next = { ...note, updatedAt: new Date().toISOString() };
      // `null` clears a saved value on the server; the key stays out of the row when there never was one (an older
      // server column list would reject an unknown key, and sync sends every key it is given).
      if (nothing) {
        if (note.patientSummary != null) next.patientSummary = null;
        else delete next.patientSummary;
      } else next.patientSummary = edits as Record<string, unknown>;
      await repos.consultationNotes.put(next);
      setEdits(null);
    } catch {
      setSaveError('Could not save. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const hasMemo = Boolean(payload.plan?.nextVisitMemo?.trim());

  return (
    <div className="min-h-screen bg-[var(--paper)] print:bg-[var(--surface)]">
      <style>{'@page { size: A4; margin: 14mm; }'}</style>

      <div className={`no-print mx-auto flex max-w-[210mm] flex-wrap items-center gap-2 ${PRINT_TOOLBAR_SAFE}`}>
        <Link
          to="/patients/$patientId/notes/$noteId"
          params={{ patientId: patient.id, noteId: note.id }}
          search={backTo ? { from: backTo } : undefined}
          className={`${btnSecondary} ${PRINT_BACK_TOUCH}`}
        >
          ← Back to assessment
        </Link>
        <div className="ml-auto flex items-center gap-2">
          <button type="button" className={btnSecondary} onClick={() => setPanelOpen((v) => !v)} aria-expanded={panelOpen}>
            {panelOpen ? 'Hide edit' : 'Edit text'}
          </button>
          <button type="button" className={btnPrimary} disabled={picturesLoading} onClick={() => window.print()}>
            {picturesLoading ? 'Preparing pictures…' : 'Print / Save PDF'}
          </button>
        </div>
      </div>

      {panelOpen && (
        <div className="no-print mx-auto mb-4 max-w-[210mm] space-y-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm" data-testid="summary-edit-panel">
          <p className="text-xs text-[var(--muted)]">
            Changes here only affect this handout. The assessment itself is not changed.
          </p>
          {summary.all.map((b) => {
            const hidden = current.blocks?.[b.key]?.hidden === true;
            return (
              <div key={b.key} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor={`summary-${b.key}`} className="font-medium text-[var(--ink)]">
                    {EDIT_LABELS[b.key]}
                  </label>
                  <div className="flex items-center gap-3">
                    {b.edited && (
                      <button type="button" className="text-xs text-[var(--teal)] underline" onClick={() => setBlock(b.key, { text: null })}>
                        Reset to default
                      </button>
                    )}
                    <label className="inline-flex items-center gap-1.5 text-xs text-[var(--ink)]">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-[var(--teal)]"
                        checked={!hidden}
                        onChange={(e) => setBlock(b.key, { hidden: !e.target.checked })}
                        aria-label={`Show ${b.heading}${b.key === 'dos' ? " (Do's)" : b.key === 'donts' ? " (Don'ts)" : ''}`}
                      />
                      Show
                    </label>
                  </div>
                </div>
                {b.key === 'exercises' ? (
                  <ul className="space-y-1">
                    {allExerciseNames.length === 0 && <li className="text-xs text-[var(--muted)]">No home exercises in this assessment.</li>}
                    {allExerciseNames.map((name) => (
                      <li key={name}>
                        <label className="inline-flex items-center gap-2">
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-[var(--teal)]"
                            checked={!(current.excludeExercises ?? []).includes(name)}
                            onChange={(e) => toggleExercise(name, e.target.checked)}
                          />
                          {name}
                        </label>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <textarea
                    id={`summary-${b.key}`}
                    className={`${inputCls} min-h-[4.5rem]`}
                    value={b.lines.join('\n')}
                    onChange={(e) => setBlock(b.key, { text: e.target.value })}
                  />
                )}
                {b.key === 'plan' && hasMemo && (
                  <label className="inline-flex items-center gap-2 text-xs text-[var(--ink)]">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-[var(--teal)]"
                      checked={current.showMemo === true}
                      onChange={(e) => setEdits((prev) => ({ ...(prev ?? saved), showMemo: e.target.checked }))}
                    />
                    Show the next-visit memo to the patient
                  </label>
                )}
              </div>
            );
          })}
          <div className="flex items-center gap-3">
            <button type="button" className={btnPrimary} disabled={!dirty || saving} onClick={() => void save()}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
            {dirty && (
              <button type="button" className={btnSecondary} onClick={() => setEdits(null)}>
                Discard
              </button>
            )}
            {saveError && <span className="text-xs text-[var(--rust)]">{saveError}</span>}
          </div>
        </div>
      )}

      <SummaryDocument
        summary={summary}
        clinic={clinic}
        patient={patient}
        therapist={therapist}
        dateLabel={dateLabel}
        logoUrl={logoUrl}
        partnerLogoUrl={partnerLogoUrl}
        pictureUrls={pictureUrls}
        failed={failed}
        onPictureError={(key) => setFailed((f) => new Set(f).add(key))}
      />
    </div>
  );
}
