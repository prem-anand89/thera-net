import { useState } from 'react';
import { Button } from '@/components/Button';
import { keyFindings } from '@/domain/assessment/keyFindings';
import { outcomeLine, type OutcomeLine } from '@/domain/assessment/outcomes';
import { pinnedMeasures } from '@/domain/assessment/pins';
import { redFlagStatus, safetyAlerts } from '@/domain/assessment/safetyAlerts';
import { dmy } from '@/domain/assessment/sentences/secondary';
import type {
  AssessmentPayloadV14,
  BodyChartMarkV14,
  RegionKey,
  Side,
} from '@/domain/assessment/payload';
import { SegmentedBodyChart } from './SegmentedBodyChart';
import type { AssessmentSectionKey } from './useAssessmentEditor';

const CARD =
  'block w-full rounded-lg border border-[var(--border)] bg-[var(--paper)] p-2.5 text-left transition-colors hover:border-[var(--teal)]';
const CARD_TITLE = 'text-hint font-bold uppercase tracking-wider text-[var(--muted)]';

/**
 * Visit Snapshot: a read-only digest of the note. It computes nothing itself — safety comes from `safetyAlerts` /
 * `redFlagStatus`, pins from `pinnedMeasures`, findings from `keyFindings` — so it matches the header and the print.
 */
function VisitSnapshotPane({
  payload,
  today,
  onJump,
}: {
  payload: AssessmentPayloadV14;
  today?: string;
  onJump: (key: AssessmentSectionKey) => void;
}) {
  const alerts = safetyAlerts(payload, { onDate: today }).filter((a) => a.label !== 'Red flag');
  const red = redFlagStatus(payload);
  const impression = payload.impression;
  const findings = keyFindings(payload).filter((f) => f.kind !== 'subj');
  const outcomes = (payload.outcomes ?? [])
    .map(outcomeLine)
    .filter((l): l is OutcomeLine => l !== null);
  const pins = pinnedMeasures(payload);
  const goals = (payload.plan.goals ?? []).filter((g) => g.description.trim());
  const nextReview = payload.plan.nextReview?.trim();
  const impressionLine = [
    impression?.workingDiagnosis?.trim(),
    impression?.irritability ? `${impression.irritability} irritability` : '',
    impression?.prognosis
      ? `${impression.prognosis === 'Favorable' ? 'Favourable' : impression.prognosis} prognosis`
      : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const hasAny = Boolean(
    alerts.length ||
    red.text ||
    impressionLine ||
    findings.length ||
    outcomes.length ||
    pins.length ||
    goals.length ||
    nextReview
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
      {red.state === 'positive' && (
        <Button
          type="button"
          data-testid="snapshot-red-flag"
          onClick={() => onJump('safety')}
          className="block w-full rounded-lg border border-[var(--rust)]/45 bg-[var(--rust-light)] p-2.5 text-left transition-colors hover:border-[var(--rust)]"
        >
          <div className="text-hint font-bold uppercase tracking-wider text-[var(--rust-text)]">
            Red flag{red.positives.length > 1 ? 's' : ''}
          </div>
          <div className="mt-0.5 text-xs font-semibold text-[var(--rust-text)]">{red.text}</div>
        </Button>
      )}

      {alerts.length > 0 && (
        <Button
          type="button"
          onClick={() => onJump('impression')}
          className="block w-full rounded-lg border border-[var(--amber)]/35 bg-[var(--amber-light)] p-2.5 text-left transition-colors hover:border-[var(--amber)]"
        >
          <div className="text-hint font-bold uppercase tracking-wider text-[var(--amber-strong)]">
            Active precautions
          </div>
          <ul className="mt-0.5 space-y-0.5 text-xs font-medium text-[var(--ink)]">
            {alerts.map((a, i) => (
              <li key={`${a.label}-${i}`}>
                <span className="text-[var(--amber-strong)]">{a.label}:</span> {a.text}
              </li>
            ))}
          </ul>
        </Button>
      )}

      {impressionLine && (
        <Button type="button" onClick={() => onJump('impression')} className={CARD}>
          <div className={CARD_TITLE}>Working impression</div>
          <div className="mt-0.5 text-xs text-[var(--ink)]">{impressionLine}</div>
        </Button>
      )}

      {findings.length > 0 && (
        <Button type="button" onClick={() => onJump('objective')} className={CARD}>
          <div className={CARD_TITLE}>Key findings</div>
          <ul className="mt-1 space-y-0.5 text-xs text-[var(--ink)]">
            {findings.slice(0, 6).map((f, i) => (
              <li
                key={`${f.kind}-${i}`}
                data-tone={f.kind === 'test' ? 'concern' : undefined}
                className={`font-num tabular-nums ${f.kind === 'test' ? 'font-semibold text-[var(--rust)]' : ''}`}
              >
                {f.text}
              </li>
            ))}
            {findings.length > 6 && (
              <li className="text-[var(--muted)]">+{findings.length - 6} more</li>
            )}
          </ul>
        </Button>
      )}

      {outcomes.length > 0 && (
        <Button
          type="button"
          data-testid="snapshot-outcomes"
          onClick={() => {
            onJump('chiefComplaint');
            setTimeout(() => {
              const el = document.getElementById('cc-block-outcomes');
              if (typeof el?.scrollIntoView === 'function') {
                el.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }
            }, 0);
          }}
          className={CARD}
        >
          <div className={CARD_TITLE}>Outcome measures</div>
          <ul className="mt-1 space-y-0.5 text-xs text-[var(--ink)]">
            {outcomes.map((o) => (
              <li key={o.short} data-testid={`snapshot-outcome-${o.short.toLowerCase()}`}>
                <span className="font-num font-medium tabular-nums">{o.head}</span>
                {o.tail && (
                  <span
                    data-tone={o.tone}
                    className={
                      o.tone === 'clear'
                        ? ' font-medium text-[var(--moss-strong)]'
                        : o.tone === 'concern'
                          ? ' font-medium text-[var(--rust)]'
                          : ' text-[var(--muted)]'
                    }
                  >
                    {' · '}
                    {o.tail}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Button>
      )}

      {pins.length > 0 && (
        <Button type="button" onClick={() => onJump('objective')} className={CARD}>
          <div className={CARD_TITLE}>Pinned measures</div>
          <ul className="mt-1 space-y-0.5 text-xs text-[var(--ink)]">
            {pins.map((pin) => (
              <li key={pin.id} data-testid="snapshot-pin">
                <span className="font-medium">{pin.name}</span>
                {' — '}
                {pin.value ? (
                  <span className="font-num tabular-nums">{pin.value}</span>
                ) : (
                  <span className="text-[var(--muted)]">not measured yet</span>
                )}
              </li>
            ))}
          </ul>
        </Button>
      )}

      {(goals.length > 0 || nextReview) && (
        <Button type="button" onClick={() => onJump('plan')} className={CARD}>
          <div className={CARD_TITLE}>Goal &amp; review</div>
          <div className="mt-0.5 text-xs text-[var(--ink)]">
            {goals[0] && <div>{goals[0].description.trim()}</div>}
            {goals.length > 1 && (
              <div className="text-[var(--muted)]">
                +{goals.length - 1} more goal{goals.length > 2 ? 's' : ''}
              </div>
            )}
            {nextReview && (
              <div className="font-num mt-0.5 text-[var(--muted)] tabular-nums">
                Next review: {dmy(nextReview)}
              </div>
            )}
          </div>
        </Button>
      )}

      {red.state !== 'positive' && red.text && (
        <Button
          type="button"
          data-testid="snapshot-red-flag-status"
          onClick={() => onJump('safety')}
          className={CARD}
        >
          <div className={CARD_TITLE}>Safety</div>
          <div
            className={`mt-0.5 text-xs font-medium ${
              red.state === 'clear'
                ? 'text-[var(--moss-strong)]'
                : red.state === 'incomplete'
                  ? 'text-[var(--amber-strong)]'
                  : 'text-[var(--muted)]'
            }`}
          >
            {red.text}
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
          <VisitSnapshotPane payload={payload} today={today} onJump={onJump} />
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop & iPad landscape sticky right rail (>= 1000px: 310px, >= 1130px: 330px, >= 1280px: 360px, >= 1440px: 440px) */}
      <aside
        aria-label="Body chart and visit snapshot"
        className="sticky top-[calc(var(--app-header-h,3.5rem)+var(--assess-bar-h,5.25rem)+0.75rem)] hidden h-[calc(100vh-var(--app-header-h,3.5rem)-var(--assess-bar-h,5.25rem)-1.25rem)] max-h-[820px] w-[310px] min-[1130px]:w-[330px] xl:w-[360px] min-[1440px]:w-[440px] shrink-0 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xs desktop:flex desktop:flex-col"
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
