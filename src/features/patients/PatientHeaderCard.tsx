import { useEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useClinic } from '@/app/clinicContext';
import type { PatientProfileBackTarget } from '@/app/router';
import { Button } from '@/components/Button';
import { Pill, btnPrimary, btnSecondary } from '@/components/ui';
import { IconPhone, IconMessage } from '@/components/StatIcons';
import { openPatientWhatsAppChat } from '@/lib/pdfShare';
import { clinicCountryCode } from '@/domain/clinicRegion';
import { splitPhone } from '@/domain/countryCodes';
import type { HeaderNoteAction } from '@/domain/noteEntry';
import type { Patient } from '@/domain/types';
import { PatientAddressLine } from './PatientAddressLine';
import { patientAge } from '@/domain/athleteProfile';

const iconBtnCls =
  'inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--paper)] hover:border-[var(--teal)]/40 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--teal)]';

const tintBtnCls =
  'inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--teal-mist)] px-3.5 py-2 text-sm font-semibold text-[var(--teal-strong)] hover:bg-[var(--teal-light)] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--teal)]';

function IconPencil({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
    </svg>
  );
}

/**
 * The patient profile's identity + actions header card: name with status pills (admitted, pain reported),
 * identity line (age · sex · phone · ID + walk-in), care line (condition · referral), optional home-care address,
 * and role-ordered action groups:
 * - Clinical (desktop): Row 1 note button + New visit (solid); Row 2 Book (tint) + + Advance (tint) + icons (+ optional Admit ⋯)
 * - Front desk (desktop): Row 1 New visit (outlined) + Book appointment (solid); Row 2 + Advance (tint) + icons (+ optional Admit ⋯)
 */
function formatSex(sex: Patient['sex']): string | null {
  if (!sex) return null;
  if (sex === 'M') return 'Male';
  if (sex === 'F') return 'Female';
  return sex;
}

function formatReferralText(
  referralSource?: string | null,
  referralDetail?: string | null,
  legacyReferral?: string | null
): string | null {
  const src = referralSource?.trim() || null;
  const det = referralDetail?.trim() || null;
  if (det && src) return `Referred by ${det} (${src})`;
  if (src) return `Referred by ${src}`;
  if (det) return `Referred by ${det}`;
  if (legacyReferral?.trim()) return `Referred by ${legacyReferral.trim()}`;
  return null;
}

export function PatientHeaderCard({
  patient,
  referral,
  referralSource,
  referralDetail,
  referrer,
  admittedLabel,
  painReported,
  canRecordAdvance,
  isFrontDesk = false,
  noteAction = null,
  backTo,
  onEdit,
  onBook,
  onRecordAdvance,
  onAdmit,
}: {
  patient: Patient;
  referral?: string | null;
  referralSource?: string | null;
  referralDetail?: string | null;
  /** The referring registered patient (R1): a link when they resolve, plain text when missing. Replaces the typed detail. */
  referrer?: { patientId?: string; text: string } | null;
  /** "Admitted · Ortho, bed 2 · day 8" while a stay is open, else null. */
  admittedLabel: string | null;
  painReported: boolean;
  canRecordAdvance: boolean;
  /** Front desk gets no note button and Book appointment as the solid primary CTA. */
  isFrontDesk?: boolean;
  /** Clinical roles only (null for front desk or when clinical notes are off). */
  noteAction?: HeaderNoteAction | null;
  backTo?: PatientProfileBackTarget;
  onEdit: () => void;
  onBook: () => void;
  onRecordAdvance: () => void;
  /** Present only when inpatient is on, patient is not currently admitted, and viewer may admit. */
  onAdmit?: () => void;
}) {
  const clinic = useClinic();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const initials = patient.name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');
  const sexLabel = formatSex(patient.sex);
  const formattedPhone = (() => {
    if (!patient.phone?.trim()) return null;
    const { code, national } = splitPhone(patient.phone, clinicCountryCode(clinic));
    if (!national) return null;
    return code ? `${code} ${national}` : national;
  })();
  const referralText = formatReferralText(referralSource, referralDetail, referral);
  const backSearch = backTo ? { from: backTo } : undefined;

  const iconButtons = (
    <>
      {patient.phone && (
        <>
          <a
            href={`tel:${patient.phone}`}
            className={iconBtnCls}
            aria-label={`Call ${patient.name}`}
            title="Call patient"
          >
            <IconPhone className="h-4 w-4 text-[var(--teal)]" />
          </a>
          <Button
            type="button"
            className={iconBtnCls}
            onClick={() => openPatientWhatsAppChat(`Hello ${patient.name}, this is ${clinic.name}.`, patient.phone)}
            aria-label={`WhatsApp ${patient.name}`}
            title="Chat on WhatsApp"
          >
            <IconMessage className="h-4 w-4 text-[var(--teal)]" />
          </Button>
        </>
      )}
      <Button
        type="button"
        className={iconBtnCls}
        onClick={onEdit}
        aria-label="Edit patient"
        title="Edit patient"
      >
        <IconPencil className="h-4 w-4 text-[var(--muted)]" />
      </Button>
    </>
  );

  const admitMenu = onAdmit ? (
    <div ref={menuRef} className="relative">
      <Button
        type="button"
        className={iconBtnCls}
        aria-label="More actions"
        title="More actions"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((o) => !o)}
      >
        <span aria-hidden="true" className="text-base leading-none text-[var(--muted)]">⋯</span>
      </Button>
      {menuOpen && (
        <div
          role="menu"
          aria-label="More patient actions"
          className="absolute right-0 top-full z-30 mt-1.5 min-w-[180px] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] py-1 shadow-lg"
        >
          <Button
            type="button"
            role="menuitem"
            className="flex min-h-11 w-full items-center px-3.5 text-left text-sm font-medium text-[var(--ink)] hover:bg-[var(--paper)]"
            onClick={() => {
              setMenuOpen(false);
              onAdmit();
            }}
          >
            Admit to ward
          </Button>
        </div>
      )}
    </div>
  ) : null;

  const noteButton = (() => {
    if (!noteAction || isFrontDesk) return null;
    if (noteAction.kind === 'continue') {
      return (
        <Link
          to="/patients/$patientId/notes/$noteId"
          params={{ patientId: patient.id, noteId: noteAction.noteId }}
          search={backSearch}
          className={`${btnSecondary} inline-flex items-center justify-center border-[var(--teal)] text-[var(--teal-strong)]`}
        >
          Continue draft
        </Link>
      );
    }
    if (noteAction.kind === 'reassess') {
      return (
        <Link
          to="/patients/$patientId/notes/new"
          params={{ patientId: patient.id }}
          search={backSearch}
          className={
            noteAction.due
              ? 'inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--amber)] bg-[var(--amber-light)] px-4 py-2 text-sm font-medium text-[var(--amber-strong)] hover:bg-[var(--amber-light)]/80 transition-colors'
              : `${btnSecondary} inline-flex items-center justify-center border-[var(--teal)] text-[var(--teal-strong)]`
          }
        >
          {noteAction.due ? 'Start re-assessment' : 'Re-assessment'}
        </Link>
      );
    }
    return (
      <Link
        to="/patients/$patientId/notes/new"
        params={{ patientId: patient.id }}
        search={backSearch}
        className={`${btnSecondary} inline-flex items-center justify-center border-[var(--teal)] text-[var(--teal-strong)]`}
      >
        New assessment
      </Link>
    );
  })();

  const newVisitPrimary = (
    <Link
      to="/visits/new"
      search={{ patientId: patient.id }}
      className={`${btnPrimary} inline-flex items-center justify-center`}
    >
      New visit
    </Link>
  );

  const newVisitSecondary = (
    <Link
      to="/visits/new"
      search={{ patientId: patient.id }}
      className={`${btnSecondary} inline-flex items-center justify-center`}
    >
      New visit
    </Link>
  );

  const bookPrimary = (
    <Button type="button" className={btnPrimary} onClick={onBook}>
      Book appointment
    </Button>
  );

  const bookTint = (
    <Button type="button" className={tintBtnCls} onClick={onBook}>
      Book
    </Button>
  );

  const advanceTint = canRecordAdvance ? (
    <Button type="button" className={tintBtnCls} onClick={onRecordAdvance}>
      + Advance
    </Button>
  ) : null;

  const mainActionsRow = isFrontDesk ? (
    <div className="grid grid-cols-2 gap-2 tab:flex tab:items-center">
      {newVisitSecondary}
      {bookPrimary}
    </div>
  ) : (
    <div
      className={`grid gap-2 tab:flex tab:items-center ${
        noteButton ? 'grid-cols-2' : 'grid-cols-1'
      }`}
    >
      {noteButton}
      {newVisitPrimary}
    </div>
  );

  const secondaryActionsRow = (
    <div className="flex flex-wrap items-center gap-2 tab:ml-auto desktop:ml-0">
      {!isFrontDesk && bookTint}
      {advanceTint}
      {iconButtons}
      {admitMenu}
    </div>
  );

  return (
    <section aria-label="Patient" className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] p-5">
      <div className="flex flex-col gap-4 desktop:flex-row desktop:items-start desktop:justify-between">
        <div className="flex items-start gap-4 min-w-0 flex-1">
          <div className="flex h-13 w-13 shrink-0 items-center justify-center rounded-xl bg-[var(--teal-light)] font-display text-lg font-semibold text-[var(--teal)]">
            {initials || '?'}
          </div>
          <div className="min-w-0 flex-1">
            {/* Line 1: name + status pills */}
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-xl font-semibold text-[var(--ink)]">{patient.name}</h1>
              {admittedLabel && <Pill tone="teal">{admittedLabel}</Pill>}
              {painReported && <Pill tone="rust">Pain reported</Pill>}
            </div>

            {/* Line 2 (who): age · sex · phone · ID + walk-in */}
            <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-[var(--muted)]" data-testid="patient-header-who">
              {patientAge(patient) != null && (
                <>
                  <span className="font-num">{patientAge(patient)} yrs</span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              {sexLabel && (
                <>
                  <span>{sexLabel}</span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              {formattedPhone && patient.phone && (
                <>
                  <a href={`tel:${patient.phone}`} className="font-num text-[var(--ink)] hover:underline">
                    {formattedPhone}
                  </a>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <span aria-label={`Patient ID ${patient.mrno}`} title={`Patient ID ${patient.mrno}`}>
                <span className="text-[var(--muted)]/70">ID</span> <span className="font-num">{patient.mrno}</span>
              </span>
              {patient.mrnoSource === 'auto' && <Pill tone="slate">walk-in</Pill>}
            </div>

            {/* Line 3 (care): current condition · referral */}
            {(patient.primaryCondition || referralText || referrer) && (
              <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-[var(--muted)]" data-testid="patient-header-care">
                {patient.primaryCondition && (
                  <span className="font-medium text-[var(--teal)]">{patient.primaryCondition}</span>
                )}
                {patient.primaryCondition && (referralText || referrer) && <span aria-hidden="true">·</span>}
                {referrer ? (
                  <span data-testid="patient-header-referrer">
                    {referrer.patientId ? (
                      <>
                        Referred by{' '}
                        <Link
                          to="/patients/$patientId"
                          params={{ patientId: referrer.patientId }}
                          className="text-[var(--teal-strong)] hover:underline"
                        >
                          {referrer.text}
                        </Link>
                      </>
                    ) : (
                      referrer.text
                    )}
                  </span>
                ) : (
                  referralText && <span>{referralText}</span>
                )}
              </div>
            )}

            <PatientAddressLine clinic={clinic} address={patient.address} />
          </div>
        </div>

        <div
          className="flex flex-col gap-2 tab:flex-row tab:flex-wrap tab:items-center desktop:shrink-0 desktop:flex-col desktop:items-end"
          data-testid="patient-header-actions"
        >
          {mainActionsRow}
          {secondaryActionsRow}
        </div>
      </div>
    </section>
  );
}
