/**
 * The FM tab's content (FM plan rev 3.1, §4). Release 1 builds it card by card; the jump bar lists the cards built.
 */
import type { CSSProperties } from 'react';
import type { AssessmentPayloadV14 } from '@/domain/assessment/payload';
import type { EarlierVisit } from '@/domain/fm/fmGrid';
import { FmHistoryCard } from './FmHistoryCard';
import { FmLastTreatment } from './FmLastTreatment';
import { FmMoVeCard, type FmSessionRecheck } from './FmMoVeCard';
import { FmMoVeListCard } from './FmMoVeListCard';
import { FmPvGrid, type PvDensity } from './FmPvGrid';
import { FmSegmentsCard } from './FmSegmentsCard';
import { FmSequenceCard } from './FmSequenceCard';

const CARDS: readonly { id: string; label: string }[] = [
  { id: 'fm-card-segments', label: '1 Segments' },
  { id: 'fm-card-history', label: '2 History' },
  { id: 'fm-card-movelist', label: '3 MoVe' },
  { id: 'fm-card-grid', label: '4 Grid' },
  { id: 'fm-card-sequence', label: '5 Sequence' },
  { id: 'fm-card-move', label: '6 Re-check' },
];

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
}) {
  const inPopup = visitKind === 'session';
  const anchorMt = inPopup
    ? '3.5rem'
    : 'calc(var(--app-header-h, 3.5rem) + var(--assess-bar-h, 5rem) + 3.25rem)';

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
      <nav
        aria-label="Jump to FM card"
        className={`sticky z-10 flex flex-nowrap gap-1.5 overflow-x-auto border-b border-[var(--border)]/80 bg-[var(--surface)]/95 py-2 backdrop-blur-sm ${
          inPopup
            ? '-mx-3.5 -mt-3.5 rounded-t-xl px-3.5 top-0 tab:-mx-4 tab:-mt-4 tab:px-4'
            : 'top-[calc(var(--app-header-h,3.5rem)+var(--assess-bar-h,5rem))] desktop:-mx-4 desktop:-mt-4 desktop:px-4'
        }`}
      >
        {CARDS.map((c) => (
          <a
            key={c.id}
            href={`#${c.id}`}
            className="shrink-0 whitespace-nowrap rounded-full bg-[var(--paper)] px-2.5 py-0.5 text-xs font-semibold text-[var(--muted)] hover:text-[var(--teal)]"
          >
            {c.label}
          </a>
        ))}
      </nav>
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
        earlier={visitKind === 'session' ? earlier : []}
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
