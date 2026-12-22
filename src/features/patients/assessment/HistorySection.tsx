import { useContext, useMemo, useState } from 'react';
import { ClinicContext } from '@/app/clinicContext';
import { Button } from '@/components/Button';
import { secondaryFromPainRow } from '@/domain/assessment/complaintSiteEdit';
import {
  type ComplaintAreaKey,
  type AssessmentPayloadV14,
  type HistoryV14,
  type ResidualTag,
} from '@/domain/assessment/payload';
import { dmy } from '@/domain/assessment/sentences/secondary';
import { clinicToday } from '@/domain/clinicRegion';
import {
  assessmentInputCls,
  assessmentSelectCls,
  ChipButton,
  FieldLabel,
  InlinePlusToggle,
  REVEAL_HIGHLIGHT_CLS,
  REVEAL_SCROLL_MT,
  SegmentedChoice,
  revealChipCls,
  useRevealFocus,
} from './AssessmentControls';
import { toneClasses } from './assessmentColours';
import { handleNumberEnterNav, useUndoRemove } from './AssessmentRefinements';
import {
  HistoryRowToggle,
  HistorySummaryLine,
  HistoryWhere,
  historyRowHasContent,
} from './historyRowControls';
import { HistoryEditRow } from './HistoryEditRow';

type TimelineKind = 'surgery' | 'trauma' | 'pain';

const CONDITION_GROUPS: readonly { label: string; items: readonly string[] }[] = [
  { label: 'Cardiopulmonary', items: ['Cardiac', 'Hypertension', 'Respiratory'] },
  {
    label: 'Bone & Joint',
    items: ['Osteoporosis', 'Arthritis', 'Hypermobility syndrome (EDS/JHS)'],
  },
  {
    label: 'Metabolic / Immune',
    items: [
      'Diabetes',
      'Thyroid disorder',
      'Autoimmune',
      'Blood disorder',
      'Cancer (Active/History)',
    ],
  },
  {
    label: 'Neurological / Complex',
    items: ['Neurological', 'Seizure/epilepsy disorder', 'Mental health'],
  },
];

const CAUTION_CONDITIONS: ReadonlySet<string> = new Set([
  'Osteoporosis',
  'Blood disorder',
  'Cancer (Active/History)',
]);

const CONDITION_WARNINGS: Readonly<Record<string, string>> = {
  Osteoporosis:
    'HVLA / high-velocity manipulation may be contraindicated — screen fracture risk before manual therapy.',
  'Blood disorder':
    'Increased bruising/bleeding risk — use caution with deep tissue work or dry needling.',
  'Cancer (Active/History)':
    'Screen for red flags; confirm the manual therapy plan is cleared if cancer is active.',
};

const MED_CHIPS = [
  { key: 'NSAIDs', label: 'NSAIDs' },
  { key: 'Steroids', label: 'Steroids' },
  { key: 'None', label: 'None' },
] as const;

const ALLERGY_CHIPS = [
  { key: 'Adhesive / Tape', label: 'Adhesive' },
  { key: 'Latex', label: 'Latex' },
  { key: 'NKDA', label: 'NKDA' },
] as const;

const FAMILY_RELATIONS = ['Parent', 'Sibling', 'Grandparent', 'Other'] as const;

const SMOKING_OPTIONS = [
  { key: 'Never', label: 'Never' },
  { key: 'Former', label: 'Former' },
  { key: 'Current', label: 'Current' },
] as const;

const ALCOHOL_OPTIONS = [
  { key: 'None', label: 'None' },
  { key: 'Occasional', label: 'Occasional' },
  { key: 'Regular', label: 'Regular' },
] as const;

const ACTIVITY_LEVEL_OPTIONS = [
  { key: 'Sedentary', label: 'Sedentary' },
  { key: 'Light', label: 'Light' },
  { key: 'Moderate', label: 'Moderate' },
  { key: 'Active', label: 'Active' },
] as const;

function histSortKey(date?: string): number {
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec((date ?? '').trim());
  if (!m) return 0;
  return Number(m[1]) * 10000 + (m[2] ? Number(m[2]) : 0) * 100 + (m[3] ? Number(m[3]) : 0);
}

function hasAnyHistoryData(h: HistoryV14): boolean {
  return Boolean(
    h.surgeries?.length ||
    h.traumas?.length ||
    h.previousPainHistory?.length ||
    h.medicalConditions?.length ||
    h.medicalConditionsUnremarkable ||
    h.medications?.trim() ||
    h.allergies?.trim() ||
    h.family?.length ||
    h.smoking ||
    h.alcohol ||
    (typeof h.activityLevel === 'string' && h.activityLevel)
  );
}

/** Splits a comma-joined string into known quick-chips + remaining free text. */
function splitChipString(
  raw: string | undefined,
  chipKeys: readonly string[]
): { chips: string[]; freeText: string } {
  if (!raw?.trim()) return { chips: [], freeText: '' };
  const parts = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const chips: string[] = [];
  const rest: string[] = [];
  for (const part of parts) {
    const match = chipKeys.find((k) => k.toLowerCase() === part.toLowerCase());
    if (match && !chips.includes(match)) chips.push(match);
    else rest.push(part);
  }
  return { chips, freeText: rest.join(', ') };
}

function joinChipString(chips: readonly string[], freeText: string): string | undefined {
  const items = [...chips, freeText.trim()].filter(Boolean);
  return items.length ? items.join(', ') : undefined;
}

interface UnifiedRow {
  kind: TimelineKind;
  index: number;
  date?: string;
  region?: string;
  area?: ComplaintAreaKey;
  side?: string;
  detail?: string;
  recovery?: string;
  status?: string;
  residual?: ResidualTag[];
  adherentScar?: boolean;
}

const KIND_META: Readonly<
  Record<TimelineKind, { label: string; badgeCls: string; detailPlaceholder: string }>
> = {
  surgery: {
    label: 'Surgery',
    badgeCls: 'bg-[var(--teal-light)] text-[var(--teal-strong)]',
    detailPlaceholder: 'e.g. Appendectomy',
  },
  trauma: {
    label: 'Injury',
    badgeCls: 'bg-[var(--amber-light)] text-[var(--amber-strong)]',
    detailPlaceholder: 'e.g. ACL tear',
  },
  pain: {
    label: 'Pain',
    badgeCls: 'bg-[var(--slate-light)] text-[var(--slate)]',
    detailPlaceholder: 'e.g. Low back flare-up (optional)',
  },
};

export function HistorySection({
  payload,
  onChange,
  readOnly,
  today,
}: {
  payload: AssessmentPayloadV14;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
  /** Optional YYYY-MM-DD override (defaults to clinicToday(clinic)). */
  today?: string;
}) {
  const clinic = useContext(ClinicContext);
  const todayIso = today ?? clinicToday(clinic ?? {});
  const notifyRemove = useUndoRemove();
  const { reveal, isHighlighted } = useRevealFocus();
  const h = payload.history;

  // Re-sort trigger: incremented only when a date picker closes so rows never jump while picking a date.
  const [sortTick, setSortTick] = useState(0);
  const [openDateKey, setOpenDateKey] = useState<string | null>(null);
  // Rows open for editing; every other row with something in it reads as one summary line (owner, 2026-12-03).
  const [openRows, setOpenRows] = useState<Set<string>>(() => new Set());
  const keepOpen = (key: string) =>
    setOpenRows((cur) => (cur.has(key) ? cur : new Set(cur).add(key)));
  // "Still present" prompts dismissed or accepted in this session (never stored).
  const [stillPresentDone, setStillPresentDone] = useState<Set<string>>(() => new Set());

  // Collapsed-by-default "+" disclosure state (never stored in payload; auto-opens when data exists)
  const [showTimeline, setShowTimeline] = useState(false);
  const [showConditions, setShowConditions] = useState(false);
  const [showMedsAllergies, setShowMedsAllergies] = useState(false);
  const [showFamily, setShowFamily] = useState(false);
  const [showLifestyle, setShowLifestyle] = useState(false);

  function updateHistory(updater: (cur: HistoryV14) => HistoryV14) {
    onChange((prev) => {
      const nextHistory = updater(prev.history);
      const hasData = hasAnyHistoryData(nextHistory);
      const nextStatements =
        hasData && prev.statements?.noRelevantHistory
          ? { ...prev.statements, noRelevantHistory: undefined }
          : prev.statements;
      return {
        ...prev,
        history: nextHistory,
        statements: nextStatements,
      };
    });
  }

  // Unified dated timeline: surgeries, traumas, and past pain episodes together
  const surgeries = h.surgeries ?? [];
  const traumas = h.traumas ?? [];
  const pains = h.previousPainHistory ?? [];

  const unifiedRows = useMemo<UnifiedRow[]>(() => {
    const all: UnifiedRow[] = [
      ...surgeries.map((s, index) => ({
        kind: 'surgery' as const,
        index,
        date: s.date,
        region: s.region,
        area: s.area,
        side: s.side,
        detail: s.detail,
        recovery: s.recovery,
        residual: s.residual,
        adherentScar: s.adherentScar,
      })),
      ...traumas.map((t, index) => ({
        kind: 'trauma' as const,
        index,
        date: t.date,
        region: t.region,
        area: t.area,
        side: t.side,
        detail: t.detail,
        recovery: t.recovery,
        residual: t.residual,
        adherentScar: t.adherentScar,
      })),
      ...pains.map((r, index) => ({
        kind: 'pain' as const,
        index,
        date: typeof r.date === 'string' ? r.date : undefined,
        region: typeof r.region === 'string' ? r.region : undefined,
        area: typeof r.area === 'string' ? (r.area as ComplaintAreaKey) : undefined,
        side: typeof r.side === 'string' ? r.side : undefined,
        detail: typeof r.detail === 'string' ? r.detail : undefined,
        status: typeof r.status === 'string' ? r.status : undefined,
      })),
    ];
    // Sort newest first (undated at the end); re-evaluated when counts or sortTick change.
    return all
      .map((row, pos) => ({ row, pos, k: histSortKey(row.date) }))
      .sort((a, b) => b.k - a.k || a.pos - b.pos)
      .map((x) => x.row);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [surgeries, traumas, pains, sortTick]);

  /** "Still present — add as a secondary complaint?" under an ongoing past pain, on a summary or an open row. */
  const stillPresent = (row: UnifiedRow, place: string) =>
    row.kind === 'pain' &&
    !readOnly &&
    (row.status === 'Ongoing intermittent' || row.status === 'Ongoing constant') &&
    !stillPresentDone.has(`${row.kind}-${row.index}`) && (
      <div
        role="status"
        data-testid="still-present-prompt"
        className={`flex w-full basis-full flex-wrap items-center gap-2 rounded-md bg-[var(--amber-light)] px-2.5 py-1.5 text-xs text-[var(--amber-strong)] ${place}`}
      >
        <span>Still present — add as a secondary complaint?</span>
        <Button
          type="button"
          onClick={() => {
            const sec = secondaryFromPainRow(crypto.randomUUID(), row, todayIso);
            onChange((prev) => ({
              ...prev,
              chiefComplaint: {
                ...prev.chiefComplaint,
                secondaryComplaints: [...(prev.chiefComplaint.secondaryComplaints ?? []), sec],
              },
            }));
            setStillPresentDone((cur) => new Set(cur).add(`${row.kind}-${row.index}`));
          }}
          className="rounded-full border border-[var(--amber)] bg-[var(--surface)] px-2.5 py-0.5 font-semibold hover:bg-[var(--amber-light)]"
        >
          Add
        </Button>
        <Button
          type="button"
          onClick={() => setStillPresentDone((cur) => new Set(cur).add(`${row.kind}-${row.index}`))}
          className="px-1 font-medium underline"
        >
          Not now
        </Button>
      </div>
    );

  function addTimelineRow(kind: TimelineKind) {
    const nextIdx =
      kind === 'surgery' ? surgeries.length : kind === 'trauma' ? traumas.length : pains.length;
    updateHistory((cur) => {
      if (kind === 'surgery') {
        return { ...cur, surgeries: [...(cur.surgeries ?? []), {}] };
      }
      if (kind === 'trauma') {
        return { ...cur, traumas: [...(cur.traumas ?? []), {}] };
      }
      return { ...cur, previousPainHistory: [...(cur.previousPainHistory ?? []), {}] };
    });
    keepOpen(`${kind}-${nextIdx}`);
    reveal(`history-timeline-row-${kind}-${nextIdx}`, { focusFirst: true });
  }

  function patchTimelineRow(kind: TimelineKind, index: number, patch: Record<string, unknown>) {
    keepOpen(`${kind}-${index}`);
    updateHistory((cur) => {
      if (kind === 'surgery') {
        const next = (cur.surgeries ?? []).map((row, i) =>
          i === index ? { ...row, ...patch } : row
        );
        return { ...cur, surgeries: next };
      }
      if (kind === 'trauma') {
        const next = (cur.traumas ?? []).map((row, i) =>
          i === index ? { ...row, ...patch } : row
        );
        return { ...cur, traumas: next };
      }
      const next = (cur.previousPainHistory ?? []).map((row, i) =>
        i === index ? { ...row, ...patch } : row
      );
      return { ...cur, previousPainHistory: next };
    });
  }

  function removeTimelineRow(kind: TimelineKind, index: number) {
    setOpenDateKey((cur) => (cur === `${kind}-${index}` ? null : cur));
    setOpenRows(new Set()); // the indices after it shift, so no row stays marked open
    const meta = KIND_META[kind];
    if (kind === 'surgery') {
      const removed = surgeries[index];
      updateHistory((cur) => {
        const next = (cur.surgeries ?? []).filter((_, i) => i !== index);
        return { ...cur, surgeries: next.length ? next : undefined };
      });
      if (removed) {
        const label =
          removed.detail?.trim() ||
          (removed.region ? `${meta.label} (${removed.region})` : meta.label);
        notifyRemove(label, () => {
          updateHistory((cur) => {
            const list = [...(cur.surgeries ?? [])];
            list.splice(Math.min(index, list.length), 0, removed);
            return { ...cur, surgeries: list };
          });
        });
      }
      return;
    }
    if (kind === 'trauma') {
      const removed = traumas[index];
      updateHistory((cur) => {
        const next = (cur.traumas ?? []).filter((_, i) => i !== index);
        return { ...cur, traumas: next.length ? next : undefined };
      });
      if (removed) {
        const label =
          removed.detail?.trim() ||
          (removed.region ? `${meta.label} (${removed.region})` : meta.label);
        notifyRemove(label, () => {
          updateHistory((cur) => {
            const list = [...(cur.traumas ?? [])];
            list.splice(Math.min(index, list.length), 0, removed);
            return { ...cur, traumas: list };
          });
        });
      }
      return;
    }
    const removed = pains[index];
    updateHistory((cur) => {
      const next = (cur.previousPainHistory ?? []).filter((_, i) => i !== index);
      return { ...cur, previousPainHistory: next.length ? next : undefined };
    });
    if (removed) {
      const detailStr = typeof removed.detail === 'string' ? removed.detail.trim() : '';
      const regionStr = typeof removed.region === 'string' ? removed.region.trim() : '';
      const label = detailStr || (regionStr ? `${meta.label} (${regionStr})` : meta.label);
      notifyRemove(label, () => {
        updateHistory((cur) => {
          const list = [...(cur.previousPainHistory ?? [])];
          list.splice(Math.min(index, list.length), 0, removed);
          return { ...cur, previousPainHistory: list };
        });
      });
    }
  }

  // Medical conditions
  const conditions = h.medicalConditions ?? [];
  const condUnremarkable = h.medicalConditionsUnremarkable === true;
  const activeCondWarnings = conditions
    .map((c) => CONDITION_WARNINGS[c])
    .filter((w): w is string => Boolean(w));

  // Medications & Allergies chip/text helpers
  const medParsed = splitChipString(
    h.medications,
    MED_CHIPS.map((c) => c.key)
  );
  const allergyParsed = splitChipString(
    h.allergies,
    ALLERGY_CHIPS.map((c) => c.key)
  );

  function toggleMedChip(key: string) {
    if (key === 'None') {
      const next = h.medications?.trim() === 'None' ? undefined : 'None';
      updateHistory((cur) => ({ ...cur, medications: next }));
      return;
    }
    const base = medParsed.chips.filter((c) => c !== 'None');
    const nextChips = base.includes(key) ? base.filter((c) => c !== key) : [...base, key];
    updateHistory((cur) => ({
      ...cur,
      medications: joinChipString(nextChips, medParsed.freeText),
    }));
  }

  function toggleAllergyChip(key: string) {
    if (key === 'NKDA') {
      const next = h.allergies?.trim() === 'NKDA' ? undefined : 'NKDA';
      updateHistory((cur) => ({ ...cur, allergies: next }));
      return;
    }
    const base = allergyParsed.chips.filter((c) => c !== 'NKDA');
    const nextChips = base.includes(key) ? base.filter((c) => c !== key) : [...base, key];
    updateHistory((cur) => ({
      ...cur,
      allergies: joinChipString(nextChips, allergyParsed.freeText),
    }));
  }

  const familyRows = h.family ?? [];
  const timelineOpen = showTimeline || unifiedRows.length > 0;
  const conditionsOpen = showConditions || conditions.length > 0 || condUnremarkable;
  const medsAllergiesOpen =
    showMedsAllergies || Boolean(h.medications?.trim()) || Boolean(h.allergies?.trim());
  const familyOpen = showFamily || familyRows.length > 0;
  const lifestyleOpen =
    showLifestyle ||
    Boolean(h.smoking) ||
    Boolean(h.alcohol) ||
    Boolean(typeof h.activityLevel === 'string' && h.activityLevel);

  const hasHistory = hasAnyHistoryData(h);
  const noRelevantOn = Boolean(payload.statements?.noRelevantHistory) && !hasHistory;
  const carried = payload.historyCarried;

  return (
    <div className="space-y-3" onKeyDown={handleNumberEnterNav}>
      {/* Plain carried-forward line (no box, no tint) — editors stay visible at all times */}
      {carried && (
        <div
          data-testid="history-carried-line"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)]/70 pb-3"
        >
          <span className="text-xs text-[var(--muted)]">
            {carried.confirmed
              ? `Unchanged since ${dmy(carried.from)}`
              : `From the last assessment, ${dmy(carried.from)}`}
          </span>
          {!readOnly && !carried.confirmed && (
            <Button
              type="button"
              onClick={() =>
                onChange((prev) => ({
                  ...prev,
                  historyCarried: prev.historyCarried
                    ? { ...prev.historyCarried, confirmed: true }
                    : undefined,
                }))
              }
              className="min-h-8 rounded-full bg-[var(--teal)] px-3 py-1 text-xs font-semibold text-white transition-colors hover:bg-[var(--teal-strong)]"
            >
              Still the same
            </Button>
          )}
        </div>
      )}

      {/* Compact one-line History entry bar: each "+" opens directly below and shows a count when populated */}
      <div className="flex flex-wrap items-center gap-1.5" data-testid="history-compact-bar">
        <Button
          type="button"
          disabled={readOnly || hasHistory}
          aria-pressed={noRelevantOn}
          data-tone={noRelevantOn ? 'clear' : undefined}
          onClick={() =>
            onChange((prev) => ({
              ...prev,
              statements: {
                ...prev.statements,
                noRelevantHistory: prev.statements?.noRelevantHistory ? undefined : true,
              },
            }))
          }
          className={`inline-flex min-h-7 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${toneClasses(
            'clear',
            noRelevantOn
          )}`}
        >
          ✓ No relevant history
        </Button>
        <InlinePlusToggle
          open={timelineOpen}
          label="Surgery / injury / pain"
          count={unifiedRows.length}
          disabled={readOnly}
          onToggle={() => {
            if (!timelineOpen) reveal('history-panel-timeline');
            setShowTimeline((v) => !v);
          }}
        />
        <InlinePlusToggle
          open={conditionsOpen}
          label="Conditions"
          count={condUnremarkable ? 1 : conditions.length}
          disabled={readOnly}
          onToggle={() => {
            if (!conditionsOpen) reveal('history-panel-conditions');
            setShowConditions((v) => !v);
          }}
        />
        <InlinePlusToggle
          open={medsAllergiesOpen}
          label="Medications & allergies"
          count={(h.medications?.trim() ? 1 : 0) + (h.allergies?.trim() ? 1 : 0)}
          disabled={readOnly}
          onToggle={() => {
            if (!medsAllergiesOpen) reveal('history-panel-meds');
            setShowMedsAllergies((v) => !v);
          }}
        />
        <InlinePlusToggle
          open={familyOpen}
          label="Family"
          count={familyRows.filter((r) => r.relation || r.condition).length}
          disabled={readOnly}
          onToggle={() => {
            if (!familyOpen) {
              reveal('history-panel-family');
              if (familyRows.length === 0) {
                updateHistory((cur) => ({
                  ...cur,
                  family: [{ relation: '', condition: '' }],
                }));
              }
            }
            setShowFamily((v) => !v);
          }}
        />
        <InlinePlusToggle
          open={lifestyleOpen}
          label="Lifestyle"
          count={
            (h.smoking ? 1 : 0) +
            (h.alcohol ? 1 : 0) +
            (typeof h.activityLevel === 'string' && h.activityLevel ? 1 : 0)
          }
          disabled={readOnly}
          onToggle={() => {
            if (!lifestyleOpen) reveal('history-panel-lifestyle');
            setShowLifestyle((v) => !v);
          }}
        />
      </div>

      {/* 1. Unified dated timeline (opens after "+ Surgery / injury / pain" or when rows exist) */}
      {timelineOpen && (
        <div
          data-testid="history-panel-timeline"
          data-highlighted={isHighlighted('history-panel-timeline') ? 'true' : undefined}
          className={`${REVEAL_SCROLL_MT} space-y-2 border-t border-[var(--border)]/70 pt-3 transition-colors duration-700 motion-reduce:transition-none ${isHighlighted('history-panel-timeline') ? REVEAL_HIGHLIGHT_CLS : ''}`}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-hint font-semibold uppercase tracking-[0.09em] text-[var(--muted)]">
              Past surgeries, injuries &amp; pain episodes
            </span>
            <span className="text-hint text-[var(--muted)]">Past history only — newest first</span>
          </div>

          {unifiedRows.length > 0 && (
            <div className="divide-y divide-[var(--border)]/70">
              {unifiedRows.map((row) => {
                const meta = KIND_META[row.kind];
                const key = `${row.kind}-${row.index}`;
                const dateOpen = openDateKey === key && !readOnly;
                const rowLabel = `${meta.label} ${row.index + 1}`;
                const editing = !readOnly && (openRows.has(key) || !historyRowHasContent(row));
                if (!editing) {
                  return (
                    <div
                      key={key}
                      data-testid={`history-timeline-row-${key}`}
                      data-highlighted={
                        isHighlighted(`history-timeline-row-${key}`) ? 'true' : undefined
                      }
                      className={`${REVEAL_SCROLL_MT} flex flex-wrap items-center gap-x-3 gap-y-1 py-2 first:pt-1 last:pb-0.5 tab:grid tab:grid-cols-[4.5rem_11rem_6rem_minmax(0,1fr)_auto] ${isHighlighted(`history-timeline-row-${key}`) ? REVEAL_HIGHLIGHT_CLS : ''}`}
                    >
                      <span
                        className={`w-[4.5rem] shrink-0 rounded-md px-2 py-0.5 text-center text-hint font-semibold uppercase tracking-wide ${meta.badgeCls}`}
                      >
                        {meta.label}
                      </span>
                      <HistoryWhere area={row.area} region={row.region} side={row.side} />
                      <span className="font-num text-label tabular-nums text-[var(--muted)]">
                        {row.date ? dmy(row.date) : '—'}
                      </span>
                      <span className="basis-full tab:basis-auto">
                        <HistorySummaryLine
                          detail={row.detail}
                          recovery={row.recovery}
                          status={row.status}
                          residual={row.residual}
                          scar={row.adherentScar}
                        />
                      </span>
                      {!readOnly && (
                        <span className="ml-auto tab:ml-0">
                          <HistoryRowToggle
                            label={rowLabel}
                            editing={false}
                            onToggle={() => keepOpen(key)}
                          />
                        </span>
                      )}
                      {stillPresent(row, 'tab:col-span-full')}
                    </div>
                  );
                }
                return (
                  <div
                    key={key}
                    data-testid={`history-timeline-row-${key}`}
                    data-highlighted={
                      isHighlighted(`history-timeline-row-${key}`) ? 'true' : undefined
                    }
                    className={`${REVEAL_SCROLL_MT} py-2 transition-colors duration-700 first:pt-1 last:pb-0.5 motion-reduce:transition-none ${isHighlighted(`history-timeline-row-${key}`) ? REVEAL_HIGHLIGHT_CLS : ''}`}
                  >
                    <HistoryEditRow
                      label={rowLabel}
                      badge={meta.label}
                      badgeCls={meta.badgeCls}
                      kind={
                        row.kind === 'surgery'
                          ? 'Surgery'
                          : row.kind === 'trauma'
                            ? 'Injury'
                            : 'Past pain'
                      }
                      row={row}
                      today={todayIso}
                      areaAriaLabel={`${rowLabel} region`}
                      detailPlaceholder={meta.detailPlaceholder}
                      disabled={readOnly}
                      dateOpen={dateOpen}
                      onDateOpenChange={(open) => {
                        setOpenDateKey(open ? key : null);
                        if (!open) setSortTick((t) => t + 1);
                      }}
                      onPatch={(patch) => patchTimelineRow(row.kind, row.index, patch)}
                      footer={stillPresent(row, 'order-9 tab:col-span-6 tab:row-start-4')}
                      onDone={
                        !readOnly && historyRowHasContent(row)
                          ? () => {
                              setOpenRows((cur) => {
                                const next = new Set(cur);
                                next.delete(key);
                                return next;
                              });
                              setOpenDateKey(null);
                              setSortTick((t) => t + 1);
                            }
                          : undefined
                      }
                      onRemove={
                        readOnly ? undefined : () => removeTimelineRow(row.kind, row.index)
                      }
                    />
                  </div>
                );
              })}
            </div>
          )}

          {!readOnly && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              <ChipButton selected={false} dashed onClick={() => addTimelineRow('surgery')}>
                + Past Surgery
              </ChipButton>
              <ChipButton selected={false} dashed onClick={() => addTimelineRow('trauma')}>
                + Past Injury
              </ChipButton>
              <ChipButton selected={false} dashed onClick={() => addTimelineRow('pain')}>
                + Pain Episode
              </ChipButton>
            </div>
          )}
        </div>
      )}

      {/* 2. Medical conditions (only after "+ Conditions" or when conditions exist) */}
      {conditionsOpen && (
        <div
          data-testid="history-panel-conditions"
          data-highlighted={isHighlighted('history-panel-conditions') ? 'true' : undefined}
          className={`${REVEAL_SCROLL_MT} space-y-2.5 border-t border-[var(--border)]/70 pt-3 transition-colors duration-700 motion-reduce:transition-none ${isHighlighted('history-panel-conditions') ? REVEAL_HIGHLIGHT_CLS : ''}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-hint font-semibold uppercase tracking-[0.09em] text-[var(--muted)]">
              Medical conditions
            </span>
            {!readOnly && !condUnremarkable && (
              <Button
                type="button"
                onClick={() =>
                  updateHistory((cur) => ({
                    ...cur,
                    medicalConditions: undefined,
                    medicalConditionsUnremarkable: true,
                  }))
                }
                className="text-xs font-semibold text-[var(--teal)] hover:underline"
              >
                Mark as unremarkable
              </Button>
            )}
          </div>

          {condUnremarkable ? (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-[var(--moss-light)] px-3 py-2 text-xs text-[var(--moss-strong)]">
              <span className="font-medium">
                ✓ No relevant medical conditions — marked unremarkable
              </span>
              {!readOnly && (
                <Button
                  type="button"
                  onClick={() =>
                    updateHistory((cur) => ({
                      ...cur,
                      medicalConditionsUnremarkable: undefined,
                    }))
                  }
                  className="font-semibold underline"
                >
                  Edit
                </Button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 tab:grid-cols-2">
                {CONDITION_GROUPS.map((grp) => (
                  <div key={grp.label}>
                    <div className="mb-1 text-hint font-semibold text-[var(--muted)]">
                      {grp.label}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {grp.items.map((item) => {
                        const active = conditions.includes(item);
                        return (
                          <ChipButton
                            key={item}
                            tone={CAUTION_CONDITIONS.has(item) ? 'caution' : 'neutral'}
                            selected={active}
                            disabled={readOnly}
                            onClick={() => {
                              const next = active
                                ? conditions.filter((c) => c !== item)
                                : [...conditions, item];
                              updateHistory((cur) => ({
                                ...cur,
                                medicalConditions: next.length ? next : undefined,
                                medicalConditionsUnremarkable: undefined,
                              }));
                            }}
                          >
                            {item}
                          </ChipButton>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              {activeCondWarnings.length > 0 && (
                <div className="space-y-1 rounded-lg bg-[var(--amber-light)] px-2.5 py-2 text-xs text-[var(--amber-strong)]">
                  {activeCondWarnings.map((msg, i) => (
                    <p key={i}>{msg}</p>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 3. Medications & Allergies — one-line inputs with quick chips */}
      {medsAllergiesOpen && (
        <div
          data-testid="history-panel-meds"
          data-highlighted={isHighlighted('history-panel-meds') ? 'true' : undefined}
          className={`${REVEAL_SCROLL_MT} grid grid-cols-1 gap-3 border-t border-[var(--border)]/70 pt-3 transition-colors duration-700 tab:grid-cols-2 motion-reduce:transition-none ${isHighlighted('history-panel-meds') ? REVEAL_HIGHLIGHT_CLS : ''}`}
        >
          <div>
            <FieldLabel htmlFor="history-medications">Current medications</FieldLabel>
            <div className="mb-1.5 flex flex-wrap gap-1.5">
              {MED_CHIPS.map((c) => (
                <ChipButton
                  key={c.key}
                  tone={c.key === 'None' ? 'clear' : 'neutral'}
                  selected={medParsed.chips.includes(c.key)}
                  disabled={readOnly}
                  onClick={() => toggleMedChip(c.key)}
                >
                  {c.label}
                </ChipButton>
              ))}
            </div>
            <input
              id="history-medications"
              type="text"
              disabled={readOnly}
              value={medParsed.freeText}
              onChange={(e) => {
                const chips = medParsed.chips.filter((c) => c !== 'None');
                updateHistory((cur) => ({
                  ...cur,
                  medications: joinChipString(chips, e.target.value),
                }));
              }}
              placeholder="List medications…"
              className={assessmentInputCls}
            />
          </div>

          <div>
            <FieldLabel htmlFor="history-allergies">Allergies</FieldLabel>
            <div className="mb-1.5 flex flex-wrap gap-1.5">
              {ALLERGY_CHIPS.map((c) => (
                <ChipButton
                  key={c.key}
                  tone={c.key === 'NKDA' ? 'clear' : 'caution'}
                  selected={allergyParsed.chips.includes(c.key)}
                  disabled={readOnly}
                  onClick={() => toggleAllergyChip(c.key)}
                >
                  {c.label}
                </ChipButton>
              ))}
            </div>
            <input
              id="history-allergies"
              type="text"
              disabled={readOnly}
              value={allergyParsed.freeText}
              onChange={(e) => {
                const chips = allergyParsed.chips.filter((c) => c !== 'NKDA');
                updateHistory((cur) => ({
                  ...cur,
                  allergies: joinChipString(chips, e.target.value),
                }));
              }}
              placeholder="e.g. Penicillin, adhesive tape"
              className={assessmentInputCls}
            />
          </div>
        </div>
      )}

      {/* 4. Family history */}
      {familyOpen && (
        <div
          data-testid="history-panel-family"
          data-highlighted={isHighlighted('history-panel-family') ? 'true' : undefined}
          className={`${REVEAL_SCROLL_MT} space-y-2 border-t border-[var(--border)]/70 pt-3 transition-colors duration-700 motion-reduce:transition-none ${isHighlighted('history-panel-family') ? REVEAL_HIGHLIGHT_CLS : ''}`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-hint font-semibold uppercase tracking-[0.09em] text-[var(--muted)]">
              Family history
            </span>
            {!readOnly && (
              <Button
                type="button"
                onClick={() =>
                  updateHistory((cur) => ({
                    ...cur,
                    family: [...(cur.family ?? []), { relation: '', condition: '' }],
                  }))
                }
                className={revealChipCls}
              >
                + Add family history
              </Button>
            )}
          </div>

          {familyRows.map((fam, idx) => (
            <div key={idx} className="flex flex-wrap items-center gap-2">
              <select
                aria-label={`Family history ${idx + 1} relation`}
                disabled={readOnly}
                value={fam.relation}
                onChange={(e) =>
                  updateHistory((cur) => ({
                    ...cur,
                    family: (cur.family ?? []).map((r, i) =>
                      i === idx ? { ...r, relation: e.target.value } : r
                    ),
                  }))
                }
                className={`${assessmentSelectCls} text-xs`}
              >
                <option value="">Relation…</option>
                {FAMILY_RELATIONS.map((rel) => (
                  <option key={rel} value={rel}>
                    {rel}
                  </option>
                ))}
              </select>
              <input
                type="text"
                aria-label={`Family history ${idx + 1} condition`}
                disabled={readOnly}
                value={fam.condition}
                onChange={(e) =>
                  updateHistory((cur) => ({
                    ...cur,
                    family: (cur.family ?? []).map((r, i) =>
                      i === idx ? { ...r, condition: e.target.value } : r
                    ),
                  }))
                }
                placeholder="e.g. Osteoarthritis"
                className={`${assessmentInputCls} w-full basis-full min-w-0 text-xs tab:w-auto tab:flex-1 tab:basis-0 tab:min-w-[180px]`}
              />
              {!readOnly && (
                <Button
                  type="button"
                  aria-label={`Remove family history ${idx + 1}`}
                  onClick={() => {
                    const removed = fam;
                    const removedIdx = idx;
                    updateHistory((cur) => {
                      const next = (cur.family ?? []).filter((_, i) => i !== removedIdx);
                      if (!next.length) setShowFamily(false);
                      return { ...cur, family: next.length ? next : undefined };
                    });
                    const label =
                      [removed.relation, removed.condition].filter(Boolean).join(' — ') ||
                      'family history';
                    notifyRemove(label, () => {
                      setShowFamily(true);
                      updateHistory((cur) => {
                        const list = [...(cur.family ?? [])];
                        list.splice(Math.min(removedIdx, list.length), 0, removed);
                        return { ...cur, family: list };
                      });
                    });
                  }}
                  className="min-h-8 min-w-8 rounded-md px-2 py-1 text-xs text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--rust)]"
                >
                  ✕
                </Button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* 5. Lifestyle */}
      {lifestyleOpen && (
        <div
          data-testid="history-panel-lifestyle"
          data-highlighted={isHighlighted('history-panel-lifestyle') ? 'true' : undefined}
          className={`${REVEAL_SCROLL_MT} flex flex-col gap-3 border-t border-[var(--border)]/70 pt-3 transition-colors duration-700 tab:flex-row tab:flex-wrap tab:gap-x-6 motion-reduce:transition-none ${isHighlighted('history-panel-lifestyle') ? REVEAL_HIGHLIGHT_CLS : ''}`}
        >
          <div>
            <FieldLabel>Smoking status</FieldLabel>
            <SegmentedChoice
              ariaLabel="Smoking status"
              disabled={readOnly}
              value={h.smoking}
              options={SMOKING_OPTIONS}
              onChange={(smoking) => updateHistory((cur) => ({ ...cur, smoking }))}
            />
          </div>

          <div>
            <FieldLabel>Alcohol use</FieldLabel>
            <SegmentedChoice
              ariaLabel="Alcohol use"
              disabled={readOnly}
              value={h.alcohol}
              options={ALCOHOL_OPTIONS}
              onChange={(alcohol) => updateHistory((cur) => ({ ...cur, alcohol }))}
            />
          </div>

          <div>
            <FieldLabel>Physical activity level</FieldLabel>
            <SegmentedChoice
              ariaLabel="Physical activity level"
              disabled={readOnly}
              value={typeof h.activityLevel === 'string' ? h.activityLevel : undefined}
              options={ACTIVITY_LEVEL_OPTIONS}
              onChange={(activityLevel) =>
                updateHistory((cur) => {
                  const next = { ...cur };
                  if (activityLevel) next.activityLevel = activityLevel;
                  else delete next.activityLevel;
                  return next;
                })
              }
            />
          </div>
        </div>
      )}
    </div>
  );
}
