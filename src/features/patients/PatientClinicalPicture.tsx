import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import type { PatientProfileBackTarget } from '@/app/router';
import { Pill, linkChip } from '@/components/ui';
import type { ClinicalPicture } from '@/domain/assessment/clinicalPicture';
import { formatDateDMOrYear, formatDateDMY } from '@/domain/fiscalYear';
import {
  ALL_SESSION_ASSESSMENT_OPTIONS,
  PROGRESS_PLAN_OPTIONS,
  SESSION_PLAN_OPTIONS,
} from '@/domain/sessionNote';

export interface HomeProgramSummary {
  habitPercent: number | null;
  exerciseCount: number;
}

const detailsStorageKey = (userId: string | null | undefined) =>
  `clinicalPicture:details:${userId ?? 'anon'}`;

function readDetailsOpen(userId: string | null | undefined): boolean {
  try {
    return localStorage.getItem(detailsStorageKey(userId)) === '1';
  } catch {
    return false;
  }
}

function writeDetailsOpen(userId: string | null | undefined, open: boolean): void {
  try {
    localStorage.setItem(detailsStorageKey(userId), open ? '1' : '0');
  } catch {
    /* ignore storage failures */
  }
}

const labelOf = <T extends string>(options: { value: T; label: string }[], v: T) =>
  options.find((o) => o.value === v)?.label ?? '';

/** Tiny neutral sparkline for the pain trend (oldest → newest). Never coloured good/bad. */
function PainSparkline({ points }: { points: readonly number[] }) {
  if (points.length < 2) return null;
  const width = 44;
  const height = 14;
  const pad = 2;
  const step = (width - pad * 2) / (points.length - 1);
  const coords = points.map((v, i) => {
    const clamped = Math.max(0, Math.min(10, v));
    const x = pad + i * step;
    const y = pad + ((10 - clamped) / 10) * (height - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
      className="inline-block shrink-0 align-middle"
    >
      <polyline
        fill="none"
        stroke="var(--muted)"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={coords.join(' ')}
      />
    </svg>
  );
}

/**
 * Compact "Clinical picture" card shown at the top of Patient Profile's main column (clinical roles only).
 * Reads `ClinicalPicture` directly from `src/domain/assessment/clinicalPicture.ts` — never recomputes rules.
 */
export function PatientClinicalPicture({
  patientId,
  picture,
  therapistName,
  today,
  userId,
  homeProgram = null,
  backTo,
  onOpenHomeProgram,
}: {
  patientId: string;
  picture: ClinicalPicture | null;
  /** Display name of `picture.therapistId` (from the clinic's therapist list). */
  therapistName?: string;
  /** Clinic-zone today (YYYY-MM-DD), used to highlight a passed Next review date. */
  today: string;
  /** Signed-in user id so Details open/closed is remembered per user. */
  userId?: string | null;
  /** Active digital home program summary, or null when none. */
  homeProgram?: HomeProgramSummary | null;
  backTo?: PatientProfileBackTarget;
  onOpenHomeProgram?: () => void;
}) {
  const [detailsOpen, setDetailsOpen] = useState(() => readDetailsOpen(userId));

  useEffect(() => {
    setDetailsOpen(readDetailsOpen(userId));
  }, [userId]);

  if (!picture) return null;

  const toggleDetails = () => {
    setDetailsOpen((prev) => {
      const next = !prev;
      writeDetailsOpen(userId, next);
      return next;
    });
  };

  const titleParts = [picture.impression, picture.region].filter(Boolean);
  const titleText = titleParts.length > 0 ? titleParts.join(' · ') : 'Clinical picture';

  const reassessTitle =
    picture.reassessDue === 'review-date-passed'
      ? `Review date (${picture.nextReview ? formatDateDMY(picture.nextReview) : ''}) has passed`
      : picture.reassessDue === 'over-6-weeks'
        ? 'Last assessment was over 6 weeks ago'
        : undefined;

  const lastSessionParts: string[] = [];
  if (picture.lastSession) {
    lastSessionParts.push(`Last ${formatDateDMOrYear(picture.lastSession.date)}`);
    const resp = labelOf(ALL_SESSION_ASSESSMENT_OPTIONS, picture.lastSession.response);
    if (resp) lastSessionParts.push(resp);
    const plan = labelOf([...SESSION_PLAN_OPTIONS, ...PROGRESS_PLAN_OPTIONS], picture.lastSession.plan);
    if (plan) lastSessionParts.push(`Plan: ${plan}`);
  }

  const homeProgramLabel = homeProgram
    ? homeProgram.habitPercent != null
      ? `Home program · ${homeProgram.habitPercent}% done · ${homeProgram.exerciseCount} ${homeProgram.exerciseCount === 1 ? 'exercise' : 'exercises'}`
      : `Home program · ${homeProgram.exerciseCount} ${homeProgram.exerciseCount === 1 ? 'exercise' : 'exercises'}`
    : null;

  const hasChips = Boolean(
    picture.reassessDue ||
      picture.progressReviewDue?.due ||
      picture.precautions ||
      picture.painTrend.length >= 2 ||
      lastSessionParts.length > 0 ||
      homeProgramLabel
  );

  const hasDetailsContent = Boolean(
    picture.lastSession?.oneLiner ||
      picture.irritability ||
      picture.prognosis ||
      picture.pins.length > 0 ||
      picture.goals.length > 0 ||
      picture.nextReview
  );

  const reviewPassed = Boolean(picture.nextReview && picture.nextReview < today);

  return (
    <section
      aria-label="Clinical picture"
      className="rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5"
    >
      {/* Line 1: impression · region, phase pill, assessed <asOf> · <therapist>; right: Details toggle + Open → */}
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2
              className="line-clamp-2 font-display text-sm font-semibold text-[var(--ink)] sm:text-base"
              title={titleText}
            >
              {titleText}
            </h2>
            {picture.phase && <Pill tone="slate">{picture.phase}</Pill>}
          </div>
          <p className="text-xs text-[var(--muted)]">
            assessed <span className="font-num">{formatDateDMY(picture.asOf)}</span>
            {therapistName ? ` · ${therapistName}` : ''}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {hasDetailsContent && (
            <button
              type="button"
              aria-expanded={detailsOpen}
              onClick={toggleDetails}
              className={linkChip}
            >
              <span>Details</span>
              <span aria-hidden="true" className="text-[10px] text-[var(--muted)]">
                {detailsOpen ? '▴' : '▾'}
              </span>
            </button>
          )}
          <Link
            to="/patients/$patientId/notes/$noteId"
            params={{ patientId, noteId: picture.noteId }}
            search={backTo ? { from: backTo } : undefined}
            className={linkChip}
          >
            Open →
          </Link>
        </div>
      </div>

      {/* Line 2: compact chips in fixed order, each rendered only when it has a value */}
      {hasChips && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5" data-testid="clinical-picture-chips">
          {picture.reassessDue && (
            <span
              title={reassessTitle}
              className="inline-flex items-center rounded-full border border-[var(--amber)]/50 bg-[var(--amber-light)] px-2.5 py-0.5 text-xs font-medium text-[var(--amber-strong)]"
            >
              Re-assessment due
            </span>
          )}

          {picture.progressReviewDue?.due && (
            <span
              title={`${picture.progressReviewDue.visitsSince} visits · ${picture.progressReviewDue.daysSince} days since last review`}
              className="inline-flex items-center rounded-full border border-[var(--amber)]/50 bg-[var(--amber-light)] px-2.5 py-0.5 text-xs font-medium text-[var(--amber-strong)]"
            >
              Progress review due
            </span>
          )}

          {picture.precautions && (
            <span
              title={picture.precautions}
              className="inline-flex max-w-full sm:max-w-[24rem] items-center rounded-full border border-[var(--rust)]/40 bg-[var(--rust-light)] px-2.5 py-0.5 text-xs font-medium text-[var(--rust-text)]"
            >
              <span className="truncate">Precautions: {picture.precautions}</span>
            </span>
          )}

          {picture.painTrend.length >= 2 && (
            <span
              data-testid="clinical-picture-pain"
              title={`Pain trend: ${picture.painTrend.join(' → ')}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--paper)] px-2.5 py-0.5 text-xs text-[var(--ink)]"
            >
              <span className="font-num">
                Pain {picture.painTrend[0]} → {picture.painTrend[picture.painTrend.length - 1]}
              </span>
              <PainSparkline points={picture.painTrend} />
            </span>
          )}

          {lastSessionParts.length > 0 && (
            <span className="inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--paper)] px-2.5 py-0.5 text-xs text-[var(--ink)]">
              {lastSessionParts.join(' · ')}
            </span>
          )}

          {homeProgramLabel && (
            onOpenHomeProgram ? (
              <button
                type="button"
                onClick={onOpenHomeProgram}
                className="inline-flex items-center rounded-full border border-[var(--teal)]/40 bg-[var(--teal-light)]/50 px-2.5 py-0.5 text-xs font-medium text-[var(--teal-strong)] hover:bg-[var(--teal-light)] transition-colors"
              >
                {homeProgramLabel}
              </button>
            ) : (
              <span className="inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--paper)] px-2.5 py-0.5 text-xs text-[var(--ink)]">
                {homeProgramLabel}
              </span>
            )
          )}
        </div>
      )}

      {picture.lastSession?.nextVisitMemo && (
        <p
          data-testid="clinical-picture-memo"
          className="mt-2 rounded-lg bg-[var(--teal-mist)] px-3 py-1.5 text-xs text-[var(--ink)]"
        >
          <span className="font-semibold text-[var(--teal-strong)]">Memo for today: </span>
          “{picture.lastSession.nextVisitMemo}”
        </p>
      )}

      {/* Collapsible Details (closed by default, persisted in localStorage per user) */}
      {detailsOpen && hasDetailsContent && (
        <div
          data-testid="clinical-picture-details"
          className="mt-3 space-y-3 border-t border-[var(--border)] pt-3 text-xs"
        >
          {picture.lastSession?.oneLiner && (
            <p className="text-[var(--ink)]">
              <span className="font-medium text-[var(--muted)]">Last session: </span>
              {picture.lastSession.oneLiner}
            </p>
          )}

          {(picture.irritability || picture.prognosis) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {picture.irritability && <Pill tone="slate">Irritability: {picture.irritability}</Pill>}
              {picture.prognosis && <Pill tone="slate">Prognosis: {picture.prognosis}</Pill>}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {picture.pins.length > 0 && (
              <div>
                <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                  Pinned measures
                </h3>
                <ul className="space-y-1 text-[var(--ink)]">
                  {picture.pins.map((pin) => (
                    <li key={pin.id} className="flex flex-wrap items-baseline gap-x-1.5">
                      <span>{pin.name}</span>
                      <span aria-hidden="true" className="text-[var(--muted)]">·</span>
                      <span className="font-num font-semibold">{pin.value}</span>
                      {pin.changed && pin.previousValue && (
                        <span className="font-num text-[var(--muted)]">was {pin.previousValue}</span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {(picture.goals.length > 0 || picture.nextReview) && (
              <div className="space-y-2.5">
                {picture.goals.length > 0 && (
                  <div>
                    <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                      Goals
                    </h3>
                    <ul className="space-y-1 text-[var(--ink)]">
                      {picture.goals.map((g, idx) => (
                        <li key={idx}>
                          <span>{g.description}</span>
                          {(g.target || g.targetDate) && (
                            <span className="text-[var(--muted)]">
                              {' · '}
                              {[g.target, g.targetDate ? `by ${formatDateDMOrYear(g.targetDate)}` : null]
                                .filter(Boolean)
                                .join(' ')}
                            </span>
                          )}
                        </li>
                      ))}
                      {picture.moreGoals > 0 && (
                        <li className="text-[var(--muted)]">+{picture.moreGoals} more</li>
                      )}
                    </ul>
                  </div>
                )}

                {picture.nextReview && (
                  <div>
                    <h3 className="mb-0.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                      Next review
                    </h3>
                    <p
                      className={`font-num ${reviewPassed ? 'font-medium text-[var(--amber-strong)]' : 'text-[var(--ink)]'}`}
                    >
                      {formatDateDMY(picture.nextReview)}
                      {reviewPassed ? ' (passed)' : ''}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
