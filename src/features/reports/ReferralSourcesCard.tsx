import { Link } from '@tanstack/react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useRef, useState } from 'react';
import { dashboardService } from '@/services';
import { ShowMoreFooter, useShowMore } from '@/components/ShowMore';
import { InfoTip, SectionCard, linkChip, pillSmAccent, segOption, segTrack, td, tdNum, th, thNum } from '@/components/ui';
import type { Department } from '@/domain/departments';
import type { DateRange } from '@/domain/enquiryStats';
import { shortDay } from '@/domain/enquiry';
import { formatAmount } from '@/domain/money';
import { NOT_RECORDED, type ReferralPatient } from '@/domain/referralStats';
import type { UUID } from '@/domain/types';
import { Change } from './Change';

/** Tighter cells than the shared table style, so four columns fit a phone without scrolling sideways. */
const compactCells =
  '[&_td]:!px-1.5 [&_td]:!py-2 [&_th]:!px-1.5 sm:[&_td]:!px-3 sm:[&_th]:!px-3 [&_td:first-child]:!pl-0 [&_th:first-child]:!pl-0 [&_td:last-child]:!pr-0 [&_th:last-child]:!pr-0';

/** Checked together for colour-blind readers; a sixth source and beyond share the last, quiet one. */
const SOURCE_COLORS = [1, 2, 3, 4, 5].map((n) => `var(--source-${n})`);
const OTHER_COLOR = 'var(--source-other)';
const NOT_RECORDED_COLOR = 'var(--source-none)';

export interface TrendMonth extends DateRange {
  label: string;
  inProgress: boolean;
}

/** Numbers › Trends → Referral sources: who sends new patients, whether they come back, and how that moves by month. */
export function ReferralSourcesCard({
  clinicId,
  today,
  department,
  range,
  previous,
  periodLabel,
  windowLabel,
  months,
  showBilled,
}: {
  clinicId: UUID;
  today: string;
  department?: Department;
  range: DateRange;
  previous: DateRange | null;
  periodLabel: string;
  windowLabel: string;
  /** Every month of the page's trend period. */
  months: TrendMonth[];
  showBilled: boolean;
}) {
  const [by, setBy] = useState<'source' | 'person'>('source');
  const [selected, setSelected] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // "Add sources" is about the list itself, so it brings the list into view; choosing a source leaves the page still.
  const [showList, setShowList] = useState(0);
  useEffect(() => {
    if (showList > 0) listRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, [showList]);
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const stats = useLiveQuery(
    () => dashboardService.referralStats(clinicId, { range, previous, months, today }, department),
    [clinicId, range.from, range.to, previous?.from, months[0]?.from, months[months.length - 1]?.to, today, department]
  );
  const people = useShowMore(stats?.people ?? [], periodLabel, 8);

  if (!stats) {
    return (
      <SectionCard title="Referral sources" subtitle={periodLabel}>
        <p className="text-sm text-[var(--muted)]">Loading…</p>
      </SectionCard>
    );
  }

  const named = stats.monthly.filter((m) => m.label !== NOT_RECORDED).map((m) => m.label);
  const colorOf = (label: string) =>
    label === NOT_RECORDED ? NOT_RECORDED_COLOR : (SOURCE_COLORS[named.indexOf(label)] ?? OTHER_COLOR);
  const toggle = (label: string) => setSelected((s) => (s === label ? null : label));
  const most = Math.max(1, ...stats.sources.map((s) => s.newPatients));
  const listed =
    selected === NOT_RECORDED ? stats.notRecorded : (stats.sources.find((s) => s.label === selected)?.patients ?? []);
  const missing = stats.notRecorded.length;
  // The months before the first new patient are left off the chart and table: a new clinic's year starts when it did.
  const from = Math.max(0, stats.monthlyTotals.findIndex((n) => n > 0));
  const shown = months.slice(from);
  const rows = stats.monthly.map((m) => ({ label: m.label, counts: m.counts.slice(from) }));
  const totals = stats.monthlyTotals.slice(from);

  return (
    <SectionCard
      title="Referral sources"
      subtitle={periodLabel}
      badge={
        <InfoTip
          align="left"
          text="New patients are counted from their first visit. Came back means a second visit or a package; people who first came under 14 days ago are not counted yet. Billed is everything billed to these patients so far."
        />
      }
      action={
        <div className={segTrack} role="group" aria-label="Show referrals">
          <button type="button" className={segOption(by === 'source')} aria-pressed={by === 'source'} onClick={() => setBy('source')}>
            By source
          </button>
          <button type="button" className={segOption(by === 'person')} aria-pressed={by === 'person'} onClick={() => setBy('person')}>
            By person
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <p className="text-lg font-semibold text-[var(--ink)]">
          {stats.total} new {stats.total === 1 ? 'patient' : 'patients'}
          <Change now={stats.total} before={stats.previousTotal} />
        </p>

        {by === 'source' ? (
          <>
            {/* The side room (-mx-3 px-3) keeps a chosen source's outline from being cut off at the table's edge. */}
            {stats.sources.length > 0 && (
              <div className="-mx-3 overflow-x-auto px-3">
                <table className={`w-full text-sm ${compactCells}`}>
                  <thead>
                    <tr>
                      <th className={th}>Source</th>
                      <th className={thNum}>New</th>
                      <th className={thNum}>Came back</th>
                      {showBilled && <th className={thNum}>Billed</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {stats.sources.map((s) => (
                      <tr key={s.label}>
                        <td className={td}>
                          <SourceButton label={s.label} color={colorOf(s.label)} selected={selected === s.label} onClick={() => toggle(s.label)} />
                        </td>
                        <td className={tdNum}>
                          <span className="inline-flex items-center justify-end">
                            <span className="font-semibold text-[var(--ink)]">{s.newPatients}</span>
                            <Change now={s.newPatients} before={s.before} />
                            <span aria-hidden="true" className="ml-3 hidden w-24 desktop:block">
                              <span className="block h-2 rounded" style={{ width: `${(s.newPatients / most) * 100}%`, background: colorOf(s.label) }} />
                            </span>
                          </span>
                        </td>
                        <td className={tdNum}>
                          {s.eligible === 0 ? (
                            '–'
                          ) : (
                            <>
                              <span className="whitespace-nowrap">
                                {s.cameBack} of {s.eligible}
                              </span>
                              {s.eligible >= 10 && (
                                <span className="block text-xs text-[var(--muted)] sm:ml-1 sm:inline">
                                  ({Math.round((s.cameBack / s.eligible) * 100)}%)
                                </span>
                              )}
                            </>
                          )}
                        </td>
                        {showBilled && <td className={tdNum}>{formatAmount(s.billedPaise)}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {missing > 0 && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-[var(--teal-mist)] px-3 py-2.5 text-sm">
                <span className="font-semibold">
                  {missing} new {missing === 1 ? 'patient has' : 'patients have'} no source.
                </span>
                <button type="button" className={pillSmAccent} aria-expanded={selected === NOT_RECORDED} onClick={() => {
                  if (selected !== NOT_RECORDED) setShowList((n) => n + 1);
                  toggle(NOT_RECORDED);
                }}>
                  {selected === NOT_RECORDED ? 'Hide patients' : 'Add sources'}
                </button>
              </div>
            )}
          </>
        ) : stats.people.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">No referring doctor or patient has been named yet.</p>
        ) : (
          <div>
            <div className="overflow-x-auto">
              <table className={`w-full text-sm ${compactCells}`}>
                <thead>
                  <tr>
                    <th className={th}>Referred by</th>
                    <th className={thNum}>New</th>
                    <th className={thNum}>Last referral</th>
                    {showBilled && <th className={thNum}>Billed</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {people.visible.map((p) => (
                    <tr key={p.key}>
                      <td className={td}>
                        <span className="block break-words font-semibold text-[var(--ink)]">{p.name}</span>
                        <span className="block text-xs text-[var(--muted)]">{p.kind}</span>
                      </td>
                      <td className={tdNum}>
                        <span className="font-semibold text-[var(--ink)]">{p.newPatients}</span>
                        <Change now={p.newPatients} before={p.before} />
                      </td>
                      <td className={tdNum}>
                        {p.quiet ? (
                          <span className="rounded-full bg-[var(--amber-light)] px-2 py-0.5 text-xs font-semibold text-[var(--amber-strong)]" title="No new patient from them for over 60 days">
                            {dayText(p.lastReferral, today)}
                          </span>
                        ) : (
                          dayText(p.lastReferral, today)
                        )}
                      </td>
                      {showBilled && <td className={tdNum}>{formatAmount(p.billedPaise)}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ShowMoreFooter list={people} noun="people" />
          </div>
        )}

        {stats.monthly.length > 0 && months.length > 1 && (
          <div className="border-t border-[var(--border)] pt-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[var(--ink)]">
                New patients each month{' '}
                <span className="font-normal text-[var(--muted)]">{from > 0 ? `since ${shown[0].label}` : windowLabel}</span>
              </h3>
              <div className={`${segTrack} desktop:hidden`} role="group" aria-label="Show new patients as">
                <button type="button" className={segOption(view === 'chart')} aria-pressed={view === 'chart'} onClick={() => setView('chart')}>
                  Chart
                </button>
                <button type="button" className={segOption(view === 'table')} aria-pressed={view === 'table'} onClick={() => setView('table')}>
                  Table
                </button>
              </div>
            </div>
            <div className="grid gap-8 desktop:grid-cols-2 desktop:items-end">
              <div className={view === 'chart' ? '' : 'hidden desktop:block'}>
                <div className="mb-3 flex flex-wrap gap-1.5">
                  <SourceButton pill label="All" selected={selected == null} onClick={() => setSelected(null)} />
                  {stats.monthly.map((m) => (
                    <SourceButton pill key={m.label} label={m.label} color={colorOf(m.label)} selected={selected === m.label} onClick={() => toggle(m.label)} />
                  ))}
                </div>
                <MonthBars
                  months={shown}
                  counts={rows.find((m) => m.label === selected)?.counts ?? totals}
                  color={selected && stats.monthly.some((m) => m.label === selected) ? colorOf(selected) : 'var(--teal)'}
                />
              </div>
              <div className={view === 'table' ? '' : 'hidden desktop:block'}>
                <MonthTable months={shown} rows={rows} totals={totals} selected={selected} />
              </div>
            </div>
          </div>
        )}

        {/* Last in the card, so choosing a source never moves the tables and chart above it. */}
        <div ref={listRef}>
          {selected && listed.length > 0 && <PatientList key={selected} label={selected} patients={listed} />}
        </div>
      </div>
    </SectionCard>
  );
}

function dayText(day: string, today: string): string {
  return day.slice(0, 4) === today.slice(0, 4) ? shortDay(day) : `${shortDay(day)} ${day.slice(0, 4)}`;
}

function SourceButton({ label, color, selected, onClick, pill = false }: { label: string; color?: string; selected: boolean; onClick: () => void; pill?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-2.5 py-1 text-left text-[13px] text-[var(--ink)] hover:bg-[var(--paper)] ${
        selected ? 'border-[var(--ink)] font-semibold' : pill ? 'border-[var(--border)]' : 'border-transparent font-semibold'
      } ${pill ? '' : 'sm:-ml-2.5 max-sm:-ml-1.5 max-sm:px-1.5'}`}
    >
      {color && <span aria-hidden="true" className="size-2.5 shrink-0 rounded-sm" style={{ background: color }} />}
      {label}
    </button>
  );
}

function PatientList({ label, patients }: { label: string; patients: ReferralPatient[] }) {
  const list = useShowMore(patients, label, 10);
  return (
    <div className="border-t border-[var(--border)] pt-4">
      <h3 className="mb-1.5 text-xs font-semibold text-[var(--muted)]">
        {label === NOT_RECORDED ? 'Open a patient to add where they came from' : `New patients from ${label}`}
      </h3>
      <div className="flex flex-wrap gap-1.5 pb-2">
        {list.visible.map((p) => (
          <Link key={p.id} to="/patients/$patientId" params={{ patientId: p.id }} className={linkChip}>
            {p.name}
          </Link>
        ))}
      </div>
      <ShowMoreFooter list={list} noun="patients" />
    </div>
  );
}

const columns = (n: number) => ({ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` });

function MonthBars({ months, counts, color }: { months: TrendMonth[]; counts: number[]; color: string }) {
  const max = Math.max(1, ...counts);
  return (
    <div className="grid items-end gap-1 sm:gap-2" style={columns(months.length)}>
      {months.map((m, i) => (
        <div key={m.from} className="text-center text-[11px]">
          <div className="font-num font-semibold text-[var(--ink)]">{counts[i]}</div>
          <div
            aria-hidden="true"
            className="rounded-t"
            style={{
              height: Math.max(2, (counts[i] / max) * 160),
              ...(m.inProgress
                ? { border: `1.5px dashed ${color}`, background: `color-mix(in srgb, ${color} 18%, transparent)` }
                : { background: color }),
            }}
          />
          <div className="mt-1 text-[var(--muted)]">{m.label}</div>
        </div>
      ))}
    </div>
  );
}

function MonthTable({ months, rows, totals, selected }: { months: TrendMonth[]; rows: { label: string; counts: number[] }[]; totals: number[]; selected: string | null }) {
  const max = Math.max(1, ...rows.flatMap((r) => r.counts));
  const rowCls = 'sm:grid sm:grid-cols-[7.5rem_minmax(0,1fr)] sm:items-center sm:gap-2';
  const cellsCls = 'grid gap-0.5';
  return (
    <div role="table" aria-label="New patients each month, by source" className="space-y-1 text-xs">
      <div role="row" className={rowCls}>
        <span role="columnheader" className="hidden sm:block">
          <span className="sr-only">Source</span>
        </span>
        <div role="presentation" className={cellsCls} style={columns(months.length)}>
          {months.map((m) => (
            <span role="columnheader" key={m.from} className="text-center text-[11px] text-[var(--muted)]">
              {m.label}
            </span>
          ))}
        </div>
      </div>
      {rows.map((r) => (
        <div role="row" key={r.label} className={`${rowCls} ${selected && selected !== r.label && rows.some((x) => x.label === selected) ? 'opacity-40' : ''}`}>
          <span role="rowheader" className="block truncate font-semibold text-[var(--ink)]" title={r.label}>
            {r.label}
          </span>
          <div role="presentation" className={cellsCls} style={columns(months.length)}>
            {r.counts.map((n, i) => (
              <span
                role="cell"
                key={months[i].from}
                className="font-num grid h-7 place-items-center rounded"
                style={{
                  background: n === 0 ? 'var(--paper)' : `color-mix(in srgb, var(--teal) ${Math.round(10 + (n / max) * 90)}%, var(--surface))`,
                  color: n === 0 ? 'var(--muted)' : n / max > 0.7 ? 'var(--surface)' : 'var(--ink)',
                }}
              >
                {n}
              </span>
            ))}
          </div>
        </div>
      ))}
      <div role="row" className={`${rowCls} font-semibold text-[var(--ink)]`}>
        <span role="rowheader">Total</span>
        <div role="presentation" className={cellsCls} style={columns(months.length)}>
          {totals.map((n, i) => (
            <span role="cell" key={months[i].from} className="font-num py-1 text-center">
              {n}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
