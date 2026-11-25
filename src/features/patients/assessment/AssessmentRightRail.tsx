import { useState } from 'react';
import { Button } from '@/components/Button';
import { keyFindings } from '@/domain/assessment/keyFindings';
import type {
  AssessmentPayloadV14,
  BodyChartMarkV14,
  RegionKey,
  Side,
} from '@/domain/assessment/payload';
import { SegmentedBodyChart } from './SegmentedBodyChart';
import type { AssessmentSectionKey } from './useAssessmentEditor';

export function collectActivePrecautions(p: AssessmentPayloadV14): string[] {
  const items: string[] = [];
  if (p.impression?.precautions?.trim()) {
    items.push(p.impression.precautions.trim());
  }
  if (p.screening.bloodThinner?.yes) {
    const det = p.screening.bloodThinner.details?.trim();
    items.push(det ? `Blood thinner (${det})` : 'On a blood thinner');
  }
  if (p.screening.implants?.yes) {
    const det = p.screening.implants.details?.trim();
    items.push(det ? `Implant / pacemaker (${det})` : 'Has implant / pacemaker');
  }
  return items;
}

function VisitSnapshotPane({
  payload,
  onJump,
}: {
  payload: AssessmentPayloadV14;
  onJump: (key: AssessmentSectionKey) => void;
}) {
  const precautions = collectActivePrecautions(payload);
  const impression = payload.impression;
  const findings = keyFindings(payload).filter((f) => f.kind !== 'subj');
  const pins = payload.pinnedFindingIds ?? [];
  const firstGoal = payload.plan.goals?.[0];
  const nextReview = payload.plan.nextReview;

  const redYes = Object.values(payload.screening.redFlags ?? {}).filter((v) => v === 'Yes').length;
  const redAnswered = Object.keys(payload.screening.redFlags ?? {}).length;
  let safetyLine = '';
  if (redYes > 0) {
    const action = payload.screening.disposition?.action;
    safetyLine = `${redYes} red flag${redYes > 1 ? 's' : ''}${action ? ` — ${action}` : ''}`;
  } else if (payload.statements?.noRedFlagsReviewed || redAnswered > 0) {
    safetyLine = 'No red flags reported';
  }

  const hasAny = Boolean(
    precautions.length ||
      impression?.workingDiagnosis?.trim() ||
      impression?.irritability ||
      findings.length ||
      pins.length ||
      firstGoal?.description ||
      nextReview ||
      safetyLine,
  );

  if (!hasAny) {
    return (
      <p className="text-xs leading-relaxed text-[var(--muted)]">
        Visit Snapshot fills in automatically as you record precautions, impression, key findings,
        pinned measures, goals, or safety.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      {precautions.length > 0 && (
        <Button
          type="button"
          onClick={() => onJump('impression')}
          className="block w-full rounded-lg border border-[var(--amber)]/35 bg-[var(--amber-light)] p-2.5 text-left transition-colors hover:border-[var(--amber)]"
        >
          <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--amber-strong)]">
            Active precautions
          </div>
          <div className="mt-0.5 text-xs font-medium text-[var(--ink)]">{precautions.join(' · ')}</div>
        </Button>
      )}

      {(impression?.workingDiagnosis?.trim() || impression?.irritability) && (
        <Button
          type="button"
          onClick={() => onJump('impression')}
          className="block w-full rounded-lg border border-[var(--border)] bg-[var(--paper)] p-2.5 text-left transition-colors hover:border-[var(--teal)]"
        >
          <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
            Working impression
          </div>
          <div className="mt-0.5 text-xs text-[var(--ink)]">
            {[
              impression.workingDiagnosis?.trim(),
              impression.irritability ? `${impression.irritability} irritability` : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </div>
        </Button>
      )}

      {findings.length > 0 && (
        <Button
          type="button"
          onClick={() => onJump('objective')}
          className="block w-full rounded-lg border border-[var(--border)] bg-[var(--paper)] p-2.5 text-left transition-colors hover:border-[var(--teal)]"
        >
          <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
            Key findings
          </div>
          <ul className="mt-1 space-y-0.5 text-xs text-[var(--ink)]">
            {findings.slice(0, 6).map((f, i) => (
              <li key={`${f.kind}-${i}`} className="font-num tabular-nums">
                {f.text}
              </li>
            ))}
            {findings.length > 6 && (
              <li className="text-[var(--muted)]">+{findings.length - 6} more</li>
            )}
          </ul>
        </Button>
      )}

      {pins.length > 0 && (
        <Button
          type="button"
          onClick={() => onJump('objective')}
          className="block w-full rounded-lg border border-[var(--border)] bg-[var(--paper)] p-2.5 text-left transition-colors hover:border-[var(--teal)]"
        >
          <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
            Pinned measures
          </div>
          <div className="mt-0.5 text-xs text-[var(--ink)]">{pins.join(', ')}</div>
        </Button>
      )}

      {(firstGoal?.description || nextReview) && (
        <Button
          type="button"
          onClick={() => onJump('plan')}
          className="block w-full rounded-lg border border-[var(--border)] bg-[var(--paper)] p-2.5 text-left transition-colors hover:border-[var(--teal)]"
        >
          <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
            Goal &amp; review
          </div>
          <div className="mt-0.5 text-xs text-[var(--ink)]">
            {firstGoal?.description && <div>{firstGoal.description}</div>}
            {nextReview && (
              <div className="font-num mt-0.5 text-[var(--muted)] tabular-nums">
                Next review: {nextReview}
              </div>
            )}
          </div>
        </Button>
      )}

      {safetyLine && (
        <Button
          type="button"
          onClick={() => onJump('safety')}
          className="block w-full rounded-lg border border-[var(--border)] bg-[var(--paper)] p-2.5 text-left transition-colors hover:border-[var(--teal)]"
        >
          <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
            Safety
          </div>
          <div
            className={`mt-0.5 text-xs font-medium ${
              redYes > 0 ? 'text-[var(--rust)]' : 'text-[var(--moss-strong)]'
            }`}
          >
            {safetyLine}
          </div>
        </Button>
      )}
    </div>
  );
}

/**
 * Shared Body Chart + Visit Snapshot rail rendered inside:
 * - Sticky right rail on desktop & iPad landscape (`>= 1000px` / `desktop:`)
 * - Right slide-over drawer on tablet portrait (`744–999px`)
 * - Bottom sheet on phone (`< 744px`)
 */
export function AssessmentRightRail({
  open,
  onClose,
  payload,
  today,
  isPhone,
  onSelectRegion,
  onAddSecondary,
  onAddHistory,
  onSetMark,
  onRemoveMark,
  readOnly,
  onJump,
}: {
  open: boolean;
  onClose: () => void;
  payload: AssessmentPayloadV14;
  today?: string;
  isPhone?: boolean;
  onSelectRegion: (region: RegionKey, side?: Side) => void;
  onAddSecondary?: (region: RegionKey, side?: Side) => void;
  onAddHistory?: (kind: 'surgery' | 'injury', region: RegionKey, side?: Side) => void;
  onSetMark?: (mark: BodyChartMarkV14) => void;
  onRemoveMark?: (segment: string) => void;
  readOnly: boolean;
  onJump: (key: AssessmentSectionKey) => void;
}) {
  const [tab, setTab] = useState<'body' | 'snapshot'>('body');

  if (!open) return null;

  const content = (
    <div className="flex h-full min-h-0 flex-col bg-[var(--surface)]">
      <div className="flex shrink-0 items-center gap-1 border-b border-[var(--border)] bg-[var(--paper)] px-3 py-2">
        <Button
          type="button"
          onClick={() => setTab('body')}
          aria-pressed={tab === 'body'}
          className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
            tab === 'body'
              ? 'bg-[var(--surface)] text-[var(--teal-strong)] shadow-2xs ring-1 ring-[var(--border)]'
              : 'text-[var(--muted)] hover:text-[var(--ink)]'
          }`}
        >
          Body chart
        </Button>
        <Button
          type="button"
          onClick={() => setTab('snapshot')}
          aria-pressed={tab === 'snapshot'}
          className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
            tab === 'snapshot'
              ? 'bg-[var(--surface)] text-[var(--teal-strong)] shadow-2xs ring-1 ring-[var(--border)]'
              : 'text-[var(--muted)] hover:text-[var(--ink)]'
          }`}
        >
          Visit Snapshot
        </Button>
        <Button
          type="button"
          onClick={onClose}
          className="ml-auto rounded px-2 py-1 text-xs text-[var(--muted)] hover:text-[var(--ink)]"
        >
          Hide
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3.5">
        {tab === 'body' ? (
          <SegmentedBodyChart
            payload={payload}
            today={today}
            isPhone={isPhone}
            readOnly={readOnly}
            onSelectRegion={onSelectRegion}
            onAddSecondary={onAddSecondary}
            onAddHistory={onAddHistory}
            onSetMark={onSetMark}
            onRemoveMark={onRemoveMark}
          />
        ) : (
          <VisitSnapshotPane payload={payload} onJump={onJump} />
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop & iPad landscape sticky right rail (>= 1000px: 310px, >= 1130px: 330px, >= 1280px: 360px, >= 1440px: 440px) */}
      <aside
        aria-label="Body chart and visit snapshot"
        className="sticky top-[calc(var(--app-header-h,3.5rem)+6.25rem)] hidden h-[calc(100vh-var(--app-header-h,3.5rem)-7.5rem)] max-h-[820px] w-[310px] min-[1130px]:w-[330px] xl:w-[360px] min-[1440px]:w-[440px] shrink-0 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xs desktop:flex desktop:flex-col"
      >
        {content}
      </aside>

      {/* Tablet portrait drawer (744–999px) & Phone bottom sheet (< 744px) */}
      <div
        className="fixed inset-0 z-40 desktop:hidden"
        role="dialog"
        aria-label="Body chart and visit snapshot"
      >
        <div className="absolute inset-0 bg-black/30" onClick={onClose} />
        <div className="absolute inset-x-0 bottom-0 flex h-[85vh] flex-col overflow-hidden rounded-t-2xl border-t border-[var(--border)] bg-[var(--surface)] shadow-xl tab:inset-y-0 tab:left-auto tab:right-0 tab:h-auto tab:w-[380px] tab:rounded-none tab:border-l tab:border-t-0">
          {content}
        </div>
      </div>
    </>
  );
}
