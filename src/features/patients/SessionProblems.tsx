/**
 * "What are you treating today?" at the top of a session note: one tap per problem, then its own pain score and change.
 * A new area just joins the list; nothing else closes. The list itself is worked out in `domain/problems.ts`.
 */
import { useState } from 'react';
import { Button } from '@/components/Button';
import { linkChip } from '@/components/ui';
import { COMPLAINT_AREA_GROUPS, COMPLAINT_AREAS, type ComplaintAreaGroup } from '@/domain/assessment/complaintAreas';
import { COMPLAINT_AREA_KEYS, type ComplaintAreaKey, type SinceBand } from '@/domain/assessment/payload';
import { formatDateDMOrYear } from '@/domain/fiscalYear';
import { needsSide, type RecordedArea } from '@/domain/recordedAreas';
import { areaHasSides, LONG_GAP_DAYS, problemFor, type Problem } from '@/domain/problems';
import { SESSION_SINCE_LAST_OPTIONS, type SessionProblem, type SessionProblemOnset } from '@/domain/sessionNote';

const ONSETS: readonly SessionProblemOnset[] = ['Gradual', 'Sudden', 'Injury', 'Surgery'];
const SINCE: readonly SinceBand[] = ['<1 week', '1-4 weeks', '1-3 months', '3-6 months', '6+ months'];
const SIDES = [
  ['Left', 'Left'],
  ['Right', 'Right'],
  ['Bilateral', 'Both'],
] as const;

export interface SinceLastNote {
  /** Date of the last completed note before this one; absent when there is none. */
  noteOn?: string;
  /** Last visit or note before this one, and how many days before. */
  seenOn: string;
  daysAgo: number;
  /** Visits after that note that have none of their own, and what was done on them. */
  visits: number;
  treatments: string[];
}

function Chip({
  on,
  warn,
  disabled,
  onClick,
  children,
}: {
  on: boolean;
  warn?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      type="button"
      disabled={disabled}
      aria-pressed={on}
      onClick={onClick}
      className={`min-h-9 rounded-full border px-3 text-xs font-medium pointer-coarse:min-h-10 ${
        on
          ? warn
            ? 'border-[var(--amber)] bg-[var(--amber)] font-semibold text-white'
            : 'border-[var(--teal)] bg-[var(--teal)] font-semibold text-white'
          : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]'
      }`}
    >
      {children}
    </Button>
  );
}

const rowLabel = 'mb-1.5 block text-xs font-semibold text-[var(--ink)]';

export function SessionProblems({
  list,
  value,
  recorded = [],
  conditionOnFile,
  sinceLastNote,
  readOnly,
  inRow,
  onChange,
}: {
  /** The patient's problems before this note. */
  list: readonly Problem[];
  /** The ones treated today. */
  value: readonly SessionProblem[];
  /** Areas known from unfinished notes and visit conditions: offered, never preselected. */
  recorded?: readonly RecordedArea[];
  /** The latest visit condition, shown while the patient has no problem list to read it from. */
  conditionOnFile?: string;
  sinceLastNote: SinceLastNote | null;
  readOnly: boolean;
  /** Something more to ask in one problem's row (the operated knee's morning after). */
  inRow?: (key: string) => React.ReactNode;
  onChange: (next: SessionProblem[]) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [group, setGroup] = useState<ComplaintAreaGroup>('trunk');
  const [sideFor, setSideFor] = useState<ComplaintAreaKey | null>(null);
  const [more, setMore] = useState<string | null>(null);

  if (readOnly && value.length === 0) return null;

  const picked = new Set(value.map((x) => x.key));
  const known = new Map(list.map((p) => [p.key, p]));
  const options: { key: string; label: string; settled: boolean }[] = [
    ...list.map((p) => ({ key: p.key, label: p.label, settled: p.status === 'settled' })),
    ...value.filter((x) => !known.has(x.key)).map((x) => ({ key: x.key, label: x.label, settled: false })),
  ];
  const sameArea = (r: RecordedArea, key: string) => r.key === key || (needsSide(r) && key.startsWith(`${r.area}:`));
  const offered = recorded.filter((r) => !options.some((o) => sameArea(r, o.key)));
  /** Treated on an earlier visit that has no note: not a new problem, so it is asked "since last session". */
  const ongoing = (key: string) => recorded.some((r) => r.earlier && sameArea(r, key));

  function pickRecorded(r: RecordedArea) {
    if (!needsSide(r)) return onChange([...value, { key: r.key, label: r.label }]);
    setGroup(COMPLAINT_AREAS[r.area].group);
    setSideFor(r.area);
    setAdding(true);
  }
  const patch = (key: string, change: Partial<SessionProblem>) =>
    onChange(value.map((x) => (x.key === key ? { ...x, ...change } : x)));
  const toggle = (p: { key: string; label: string }) =>
    onChange(picked.has(p.key) ? value.filter((x) => x.key !== p.key) : [...value, { key: p.key, label: p.label }]);

  function add(area: ComplaintAreaKey, side?: string) {
    const p = problemFor(area, side);
    if (!picked.has(p.key)) onChange([...value, p]);
    setAdding(false);
    setSideFor(null);
  }

  return (
    <div data-testid="session-problems" className="space-y-3">
      {!readOnly && sinceLastNote && (sinceLastNote.visits > 0 || sinceLastNote.daysAgo > LONG_GAP_DAYS) && (
        <p data-testid="since-last-note" className="rounded-lg bg-[var(--teal-mist)] px-3 py-2 text-xs text-[var(--ink)]">
          {sinceLastNote.daysAgo > LONG_GAP_DAYS && (
            <>
              <strong>
                Last seen {formatDateDMOrYear(sinceLastNote.seenOn)}, {sinceLastNote.daysAgo} days ago.
              </strong>{' '}
            </>
          )}
          {sinceLastNote.visits > 0 && (
            <>
              {sinceLastNote.noteOn ? `Last note ${formatDateDMOrYear(sinceLastNote.noteOn)}, ` : 'No completed notes yet, '}
              {sinceLastNote.visits} {sinceLastNote.visits === 1 ? 'visit' : 'visits'}{' '}
              {sinceLastNote.noteOn ? 'since' : 'logged'}
              {sinceLastNote.treatments.length > 0 ? `: ${sinceLastNote.treatments.join(', ')}` : ''}.
            </>
          )}
        </p>
      )}

      <div>
        <span className={rowLabel}>{readOnly ? 'Treated' : 'What are you treating today?'}</span>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Problems treated today">
          {(readOnly ? options.filter((o) => picked.has(o.key)) : options).map((o) => (
            <Chip key={o.key} on={picked.has(o.key)} disabled={readOnly} onClick={() => toggle(o)}>
              {o.label}
              {o.settled && !picked.has(o.key) ? ' (settled)' : ''}
            </Chip>
          ))}
          {!readOnly &&
            offered.map((r) => (
              <Chip key={`file-${r.key}`} on={false} onClick={() => pickRecorded(r)}>
                {r.label}
              </Chip>
            ))}
          {!readOnly && (
            <Button type="button" aria-expanded={adding} className={linkChip} onClick={() => setAdding((v) => !v)}>
              + New area
            </Button>
          )}
        </div>
        {!readOnly && list.length === 0 && conditionOnFile && (
          <p data-testid="condition-on-file" className="mt-1.5 text-xs text-[var(--muted)]">
            Condition on their visits: {conditionOnFile}
          </p>
        )}
      </div>

      {adding && !readOnly && (
        <div data-testid="new-area" className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--paper)]/60 p-3">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Body part">
            {COMPLAINT_AREA_GROUPS.map((g) => (
              <Button
                key={g.key}
                type="button"
                aria-pressed={group === g.key}
                onClick={() => {
                  setGroup(g.key);
                  setSideFor(null);
                }}
                className={`inline-flex min-h-9 items-center rounded-lg border px-3 text-xs font-semibold ${
                  group === g.key
                    ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--surface)]'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]'
                }`}
              >
                {g.label}
              </Button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Area">
            {COMPLAINT_AREA_KEYS.filter((k) => COMPLAINT_AREAS[k].group === group).map((k) => (
              <Chip key={k} on={sideFor === k} onClick={() => (areaHasSides(k) ? setSideFor(k) : add(k))}>
                {COMPLAINT_AREAS[k].label}
              </Chip>
            ))}
          </div>
          {sideFor && (
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Side">
              <span className="text-xs font-medium text-[var(--ink)]">{COMPLAINT_AREAS[sideFor].label}: which side?</span>
              {SIDES.map(([side, label]) => (
                <Chip key={side} on={false} onClick={() => add(sideFor, side)}>
                  {label}
                </Chip>
              ))}
            </div>
          )}
        </div>
      )}

      {value.map((x) => {
        const before = known.get(x.key);
        const last = before?.pain[before.pain.length - 1];
        const linked = x.linkedTo === undefined ? before?.linkedTo?.key : (x.linkedTo ?? undefined);
        const isMain = x.main || (Boolean(before?.main) && !value.some((v) => v.main));
        const others = options.filter((o) => o.key !== x.key);
        const actions = readOnly ? null : (
          <>
            <Chip on={Boolean(x.settled)} onClick={() => patch(x.key, { settled: x.settled ? undefined : true })}>
              Settled
            </Chip>
            {options.length > 1 && (
              <Button
                type="button"
                aria-expanded={more === x.key}
                className={linkChip}
                onClick={() => setMore((m) => (m === x.key ? null : x.key))}
              >
                More
              </Button>
            )}
          </>
        );
        return (
          <div
            key={x.key}
            role="group"
            aria-label={x.label}
            data-testid="session-problem"
            className="space-y-2.5 rounded-lg border border-[var(--border)] p-3"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="text-sm font-semibold text-[var(--ink)]">
                {x.label}
                {x.settled ? ' (settled)' : ''}
              </span>
              <span className="font-num text-xs text-[var(--muted)]">
                {last ? `Last pain ${last.value}/10, ${formatDateDMOrYear(last.date)}` : before || ongoing(x.key) ? '' : 'New'}
              </span>
            </div>

            <div>
              <span className="mb-1 block text-xs text-[var(--muted)]">Pain today (0–10)</span>
              <div className="grid grid-cols-11 gap-0.5" role="group" aria-label={`${x.label} pain today`}>
                {Array.from({ length: 11 }, (_, n) => (
                  <Button
                    key={n}
                    type="button"
                    disabled={readOnly}
                    aria-pressed={x.painNrs === n}
                    onClick={() => patch(x.key, { painNrs: x.painNrs === n ? undefined : n })}
                    className={`font-num min-h-9 rounded-md border text-xs font-medium pointer-coarse:min-h-11 ${
                      x.painNrs === n
                        ? 'border-[var(--teal)] bg-[var(--teal)] text-white'
                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]'
                    }`}
                  >
                    {n}
                  </Button>
                ))}
              </div>
            </div>

            {(before || ongoing(x.key)) && (
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={`${x.label} since last session`}>
                {SESSION_SINCE_LAST_OPTIONS.map((o) => (
                  <Chip
                    key={o.value}
                    on={x.change === o.value}
                    warn={o.value === 'worse' || o.value === 'flare'}
                    disabled={readOnly}
                    onClick={() => patch(x.key, { change: x.change === o.value ? undefined : o.value })}
                  >
                    {o.label}
                  </Chip>
                ))}
                {actions}
              </div>
            )}
            {!before && (!ongoing(x.key) || x.onset || x.since) && (
              <>
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`${x.label} how it began`}>
                  <span className="w-full text-xs text-[var(--muted)]">How it began (optional)</span>
                  {ONSETS.map((o) => (
                    <Chip
                      key={o}
                      on={x.onset === o}
                      disabled={readOnly}
                      onClick={() => patch(x.key, { onset: x.onset === o ? undefined : o })}
                    >
                      {o}
                    </Chip>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`${x.label} how long`}>
                  {SINCE.map((s) => (
                    <Chip
                      key={s}
                      on={x.since === s}
                      disabled={readOnly}
                      onClick={() => patch(x.key, { since: x.since === s ? undefined : s })}
                    >
                      {s}
                    </Chip>
                  ))}
                </div>
                {actions && !ongoing(x.key) && <div className="flex flex-wrap items-center gap-1.5">{actions}</div>}
                {(x.onset === 'Injury' || x.onset === 'Surgery') && !readOnly && (
                  <p className="text-xs text-[var(--amber-strong)]">A new injury or surgery usually needs its own assessment.</p>
                )}
              </>
            )}

            {inRow?.(x.key)}

            {more === x.key && !readOnly && others.length > 0 && (
              <div className="space-y-2 border-t border-[var(--border)] pt-2.5">
                <Chip
                  on={isMain}
                  onClick={() =>
                    onChange(
                      value.map((v) => ({ ...v, main: v.key === x.key && !x.main && !before?.main ? true : undefined }))
                    )
                  }
                >
                  Main problem
                </Chip>
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`${x.label} linked to`}>
                  <span className="text-xs text-[var(--muted)]">Linked to (optional)</span>
                  {others.map((o) => (
                    <Chip
                      key={o.key}
                      on={linked === o.key}
                      onClick={() => patch(x.key, { linkedTo: linked === o.key ? null : o.key })}
                    >
                      {o.label}
                    </Chip>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
