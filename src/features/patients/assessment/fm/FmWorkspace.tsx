/**
 * The FM tab's content (FM plan rev 3.1, §4). Release 1 builds it card by card; the jump bar lists the cards built.
 */
import type { CSSProperties } from 'react';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import { FM_CARDS } from '@/domain/fm/fmCards';
import type { EarlierVisit } from '@/domain/fm/fmGrid';
import { FmHistoryCard } from './FmHistoryCard';
import { FmLastTreatment } from './FmLastTreatment';
import { FmMoVeCard, type FmSessionRecheck } from './FmMoVeCard';
import { FmMoVeListCard } from './FmMoVeListCard';
import { FmPvGrid, type PvDensity } from './FmPvGrid';
import { FmSegmentsCard } from './FmSegmentsCard';
import { FmSequenceCard } from './FmSequenceCard';

export function FmWorkspace({
  payload,
  onChange,
  readOnly,
  earlier = [],
  density = 'desktop',
  coreReadOnly = false,
  visitDate,
  visitKind,
  sessionRecheck,
  objectiveDate,
}: {
  payload: AssessmentPayloadV14;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
  /** Earlier visits of the episode, read from earlier notes (never copied). */
  earlier?: readonly EarlierVisit[];
  /** Desktop shows segment names; tablet both sides with codes; phone one side. */
  density?: PvDensity;
  /** Cards 1 and 2 are the Chief complaint and History: on a session note they are read-only (edited in an assessment). */
  coreReadOnly?: boolean;
  /** This note's clinical date and kind, for the grid's "Today · 3 Dec · assessment" heading. */
  visitDate?: string;
  visitKind?: 'assessment' | 'session';
  /** A session note's own response and pain reference for Re-check (never the assessment's). */
  sessionRecheck?: FmSessionRecheck;
  /** Session note: the date of the assessment whose Objective findings are suggested. */
  objectiveDate?: string;
}) {
  const inPopup = visitKind === 'session';
  const anchorMt = inPopup
    ? '3.5rem'
    : 'calc(var(--app-header-h, 3.5rem) + var(--assess-bar-h, 5rem) + 0.5rem)';

  return (
    <div
      data-testid="fm-workspace"
      style={{ '--fm-anchor-mt': anchorMt } as CSSProperties}
      className={
        inPopup
          ? 'space-y-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5 tab:p-4'
          : 'space-y-6 desktop:rounded-xl desktop:border desktop:border-[var(--border)] desktop:bg-[var(--surface)] desktop:p-4'
      }
    >
      {inPopup && (
        <nav
          aria-label="Jump to FM card"
          className="sticky top-0 z-10 -mx-3.5 -mt-3.5 flex flex-nowrap gap-1.5 overflow-x-auto rounded-t-xl border-b border-[var(--border)]/80 bg-[var(--surface)]/95 px-3.5 py-2 backdrop-blur-sm tab:-mx-4 tab:-mt-4 tab:px-4"
        >
          {FM_CARDS.map((c) => (
            <a
              key={c.id}
              href={`#${c.id}`}
              className="shrink-0 whitespace-nowrap rounded-full bg-[var(--paper)] px-2.5 py-0.5 text-xs font-semibold text-[var(--muted)] hover:text-[var(--teal)]"
            >
              {c.label}
            </a>
          ))}
        </nav>
      )}
      <FmLastTreatment
        payload={payload}
        onChange={onChange}
        readOnly={readOnly}
        earlier={earlier}
        visitKind={visitKind}
        session={
          sessionRecheck?.onSinceLast
            ? { value: sessionRecheck.sinceLast, onChange: sessionRecheck.onSinceLast }
            : undefined
        }
      />
      <FmSegmentsCard
        payload={payload}
        onChange={onChange}
        readOnly={readOnly || coreReadOnly}
        isPhone={density === 'phone'}
      />
      <FmHistoryCard
        payload={payload}
        onChange={onChange}
        readOnly={readOnly || coreReadOnly}
        isPhone={density === 'phone'}
      />
      <FmMoVeListCard
        payload={payload}
        onChange={onChange}
        readOnly={readOnly}
        earlier={earlier}
        objectiveDate={objectiveDate}
        isPhone={density === 'phone'}
      />
      <FmPvGrid
        payload={payload}
        onChange={onChange}
        readOnly={readOnly}
        earlier={earlier}
        density={density}
        visitDate={visitDate}
        visitKind={visitKind}
      />
      <FmSequenceCard payload={payload} onChange={onChange} readOnly={readOnly} earlier={earlier} />
      <FmMoVeCard
        payload={payload}
        onChange={onChange}
        readOnly={readOnly}
        session={sessionRecheck}
        isPhone={density === 'phone'}
      />
    </div>
  );
}
