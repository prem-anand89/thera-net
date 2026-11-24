import { useMemo, useState } from 'react';
import { Button } from '@/components/Button';
import type { AssessmentPayloadV14, HistoryV14 } from '@/domain/assessment/payload';
import { REGION_OPTIONS } from '@/domain/assessment/regions';
import { historySentence } from '@/domain/assessment/sentences/history';
import { dmy } from '@/domain/assessment/sentences/secondary';
import {
  assessmentInputCls,
  assessmentSelectCls,
  ChipButton,
  FieldLabel,
  InlinePlusToggle,
  noSpinnerCls,
  SegmentedChoice,
} from './AssessmentControls';
import { toneClasses } from './assessmentColours';
import { handleNumberEnterNav, useUndoRemove } from './AssessmentRefinements';

type TimelineKind = 'surgery' | 'trauma' | 'pain';
type RecoveryValue = 'Full' | 'Partial' | 'Ongoing' | 'Unknown';
type PainStatusValue = 'Resolved' | 'Ongoing intermittent' | 'Ongoing constant';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

const HIST_REGIONS: readonly { key: string; label: string }[] = [
  ...REGION_OPTIONS,
  { key: 'Other', label: 'Other' },
];

const SIDE_CHOICES = ['Left', 'Right', 'Bilateral', 'N/A'] as const;
const RECOVERY_CHOICES: readonly RecoveryValue[] = ['Full', 'Partial', 'Ongoing', 'Unknown'];
const PAIN_STATUS_CHOICES: readonly PainStatusValue[] = [
  'Resolved',
  'Ongoing intermittent',
  'Ongoing constant',
];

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

function parsePartialIso(iso?: string): { year: string; month: string; day: string } {
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec((iso ?? '').trim());
  if (!m) return { year: '', month: '', day: '' };
  return { year: m[1], month: m[2] ?? '', day: m[3] ?? '' };
}

function buildPartialIso(year: string, month: string, day: string): string | undefined {
  const y = year.trim();
  if (!/^\d{4}$/.test(y)) return undefined;
  if (!month) return y;
  const mm = month.padStart(2, '0');
  if (!day) return `${y}-${mm}`;
  return `${y}-${mm}-${day.padStart(2, '0')}`;
}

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
    (typeof h.activityLevel === 'string' && h.activityLevel),
  );
}

/** Splits a comma-joined string into known quick-chips + remaining free text. */
function splitChipString(
  raw: string | undefined,
  chipKeys: readonly string[],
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

/** Expandable partial date panel: Year (required), optional Month, optional Day. Renders below the row so inline controls never shift. */
function PartialDatePanel({
  value,
  onChange,
  onClose,
  ariaLabel,
}: {
  value?: string;
  onChange: (next: string | undefined) => void;
  onClose: () => void;
  ariaLabel: string;
}) {
  const parsed = parsePartialIso(value);
  const [yearDraft, setYearDraft] = useState(parsed.year);
  const [monthDraft, setMonthDraft] = useState(parsed.month);
  const [dayDraft, setDayDraft] = useState(parsed.day);

  const commit = (y: string, m: string, d: string) => {
    setYearDraft(y);
    setMonthDraft(m);
    setDayDraft(d);
    onChange(buildPartialIso(y, m, d));
  };

  const currentYear = new Date().getFullYear();
  const recentYears = Array.from({ length: 12 }, (_, i) => String(currentYear - i));

  return (
    <div
      data-testid="partial-date-panel"
      className="mt-2 max-w-lg space-y-2 rounded-xl border border-[var(--border)] bg-[var(--paper)]/70 p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-[11px] font-semibold text-[var(--muted)]">
          Year
          <input
            type="text"
            inputMode="numeric"
            maxLength={4}
            aria-label={`${ariaLabel} year`}
            value={yearDraft}
            onChange={(e) => {
              const y = e.target.value.replace(/\D/g, '').slice(0, 4);
              commit(y, y.length === 4 ? monthDraft : '', y.length === 4 ? dayDraft : '');
            }}
            placeholder="YYYY"
            className="font-num ml-1.5 w-20 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs tabular-nums text-[var(--ink)] focus:border-[var(--teal)] focus:outline-none"
          />
        </label>
        <div className="flex flex-wrap gap-1">
          {recentYears.slice(0, 6).map((y) => (
            <Button
              key={y}
              type="button"
              onClick={() => commit(y, monthDraft, dayDraft)}
              className={`font-num rounded-md border px-1.5 py-0.5 text-[11px] font-medium tabular-nums ${yearDraft === y
                  ? 'border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--teal)]'
                }`}
            >
              {y}
            </Button>
          ))}
        </div>
      </div>

      {yearDraft.length === 4 && (
        <div>
          <div className="mb-1 text-[11px] font-semibold text-[var(--muted)]">
            Month <span className="font-normal">(optional)</span>
          </div>
          <div className="flex flex-wrap gap-1">
            {MONTHS.map((mon, idx) => {
              const mm = String(idx + 1).padStart(2, '0');
              const active = monthDraft === mm;
              return (
                <Button
                  key={mon}
                  type="button"
                  onClick={() => commit(yearDraft, active ? '' : mm, active ? '' : dayDraft)}
                  className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${active
                      ? 'border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--teal)]'
                    }`}
                >
                  {mon}
                </Button>
              );
            })}
          </div>
        </div>
      )}

      {yearDraft.length === 4 && monthDraft && (
        <div className="flex items-center gap-2">
          <label className="text-[11px] font-semibold text-[var(--muted)]">
            Day <span className="font-normal">(optional)</span>
            <input
              type="number"
              min={1}
              max={31}
              inputMode="numeric"
              aria-label={`${ariaLabel} day`}
              value={dayDraft ? String(Number(dayDraft)) : ''}
              onChange={(e) => {
                const n = parseInt(e.target.value, 10);
                const dd = n >= 1 && n <= 31 ? String(n).padStart(2, '0') : '';
                commit(yearDraft, monthDraft, dd);
              }}
              placeholder="DD"
              className={`${noSpinnerCls} font-num ml-1.5 w-16 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs tabular-nums text-[var(--ink)] focus:border-[var(--teal)] focus:outline-none`}
            />
          </label>
        </div>
      )}

      <div className="flex items-center justify-between pt-1">
        <Button
          type="button"
          onClick={() => {
            commit('', '', '');
            onClose();
          }}
          className="text-xs text-[var(--muted)] hover:text-[var(--rust)]"
        >
          Clear date
        </Button>
        <Button
          type="button"
          onClick={onClose}
          className="rounded-md bg-[var(--teal)] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[var(--teal-strong)]"
        >
          Done
        </Button>
      </div>
    </div>
  );
}

interface UnifiedRow {
  kind: TimelineKind;
  index: number;
  date?: string;
  region?: string;
  side?: string;
  detail?: string;
  recovery?: string;
  status?: string;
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
}: {
  payload: AssessmentPayloadV14;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
}) {
  const notifyRemove = useUndoRemove();
  const h = payload.history;

  // Re-sort trigger: incremented only when a date picker closes so rows never jump while picking a date.
  const [sortTick, setSortTick] = useState(0);
  const [openDateKey, setOpenDateKey] = useState<string | null>(null);
  const [carryEditing, setCarryEditing] = useState(false);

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
        side: s.side,
        detail: s.detail,
        recovery: s.recovery,
        adherentScar: s.adherentScar,
      })),
      ...traumas.map((t, index) => ({
        kind: 'trauma' as const,
        index,
        date: t.date,
        region: t.region,
        side: t.side,
        detail: t.detail,
        recovery: t.recovery,
      })),
      ...pains.map((r, index) => ({
        kind: 'pain' as const,
        index,
        date: typeof r.date === 'string' ? r.date : undefined,
        region: typeof r.region === 'string' ? r.region : undefined,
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

  function addTimelineRow(kind: TimelineKind) {
    updateHistory((cur) => {
      if (kind === 'surgery') {
        return { ...cur, surgeries: [...(cur.surgeries ?? []), {}] };
      }
      if (kind === 'trauma') {
        return { ...cur, traumas: [...(cur.traumas ?? []), {}] };
      }
      return { ...cur, previousPainHistory: [...(cur.previousPainHistory ?? []), {}] };
    });
  }

  function patchTimelineRow(kind: TimelineKind, index: number, patch: Record<string, unknown>) {
    updateHistory((cur) => {
      if (kind === 'surgery') {
        const next = (cur.surgeries ?? []).map((row, i) =>
          i === index ? { ...row, ...patch } : row,
        );
        return { ...cur, surgeries: next };
      }
      if (kind === 'trauma') {
        const next = (cur.traumas ?? []).map((row, i) =>
          i === index ? { ...row, ...patch } : row,
        );
        return { ...cur, traumas: next };
      }
      const next = (cur.previousPainHistory ?? []).map((row, i) =>
        i === index ? { ...row, ...patch } : row,
      );
      return { ...cur, previousPainHistory: next };
    });
  }

  function removeTimelineRow(kind: TimelineKind, index: number) {
    setOpenDateKey((cur) => (cur === `${kind}-${index}` ? null : cur));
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
    MED_CHIPS.map((c) => c.key),
  );
  const allergyParsed = splitChipString(
    h.allergies,
    ALLERGY_CHIPS.map((c) => c.key),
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
  const showEditors = !carried || carryEditing;

  return (
    <div className="space-y-3" onKeyDown={handleNumberEnterNav}>
      {/* Carry-forward banner from latest signed assessment */}
      {carried && (
        <div className="rounded-xl border border-[var(--teal)]/30 bg-[var(--teal-mist)] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-[var(--ink)]">
              <span className="font-semibold text-[var(--teal-strong)]">
                Carried from {dmy(carried.from)}
              </span>
              {carried.confirmed && (
                <span className="ml-2 rounded-full bg-[var(--moss-light)] px-2 py-0.5 text-[11px] font-semibold text-[var(--moss-strong)]">
                  ✓ Confirmed accurate
                </span>
              )}
            </div>
            {!readOnly && !carried.confirmed && (
              <div className="flex flex-wrap gap-1.5">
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
                  className="rounded-full bg-[var(--teal)] px-3 py-1 text-xs font-semibold text-white hover:bg-[var(--teal-strong)]"
                >
                  ✓ Still accurate
                </Button>
                <Button
                  type="button"
                  onClick={() => setCarryEditing((v) => !v)}
                  className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-xs font-medium text-[var(--ink)] hover:border-[var(--teal)]"
                >
                  {carryEditing ? 'Done' : 'Edit'}
                </Button>
              </div>
            )}
          </div>
          {!carryEditing && (
            <p className="mt-1.5 text-xs text-[var(--muted)]">
              {historySentence(payload, 'print') || 'Previous history carried forward.'}
            </p>
          )}
        </div>
      )}

      {showEditors && (
        <>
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
                noRelevantOn,
              )}`}
            >
              ✓ No relevant history
            </Button>
            <InlinePlusToggle
              open={timelineOpen}
              label="Surgery / injury / pain"
              count={unifiedRows.length}
              disabled={readOnly}
              onToggle={() => setShowTimeline((v) => !v)}
            />
            <InlinePlusToggle
              open={conditionsOpen}
              label="Conditions"
              count={condUnremarkable ? 1 : conditions.length}
              disabled={readOnly}
              onToggle={() => setShowConditions((v) => !v)}
            />
            <InlinePlusToggle
              open={medsAllergiesOpen}
              label="Medications & allergies"
              count={(h.medications?.trim() ? 1 : 0) + (h.allergies?.trim() ? 1 : 0)}
              disabled={readOnly}
              onToggle={() => setShowMedsAllergies((v) => !v)}
            />
            <InlinePlusToggle
              open={familyOpen}
              label="Family"
              count={familyRows.filter((r) => r.relation || r.condition).length}
              disabled={readOnly}
              onToggle={() => {
                if (!familyOpen && familyRows.length === 0) {
                  updateHistory((cur) => ({
                    ...cur,
                    family: [{ relation: '', condition: '' }],
                  }));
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
              onToggle={() => setShowLifestyle((v) => !v)}
            />
          </div>

          {/* 1. Unified dated timeline (opens after "+ Surgery / injury / pain" or when rows exist) */}
          {timelineOpen && (
            <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                  Past surgeries, injuries &amp; pain episodes
                </span>
                <span className="text-hint text-[var(--muted)]">
                  Past history only — newest first
                </span>
              </div>

              {unifiedRows.length > 0 && (
                <div className="divide-y divide-[var(--border)]/80 border-t border-[var(--border)]/70">
                  {unifiedRows.map((row) => {
                    const meta = KIND_META[row.kind];
                    const key = `${row.kind}-${row.index}`;
                    const dateOpen = openDateKey === key && !readOnly;
                    const dateAriaLabel = `${meta.label} ${row.index + 1} date`;
                    return (
                      <div key={key} className="py-2 first:pt-2.5 last:pb-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`w-16 shrink-0 rounded-md px-2 py-0.5 text-center text-[11px] font-bold uppercase tracking-wide ${meta.badgeCls}`}
                          >
                            {meta.label}
                          </span>

                          <Button
                            type="button"
                            disabled={readOnly}
                            aria-label={dateAriaLabel}
                            aria-expanded={dateOpen}
                            onClick={() => {
                              if (dateOpen) {
                                setOpenDateKey(null);
                                setSortTick((t) => t + 1);
                              } else {
                                setOpenDateKey(key);
                              }
                            }}
                            className={`font-num min-h-8 min-w-[96px] rounded-lg border px-2.5 py-1 text-left text-xs font-medium tabular-nums transition-colors disabled:opacity-60 ${dateOpen
                                ? 'border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]'
                                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]'
                              }`}
                          >
                            {row.date ? dmy(row.date) : 'Date…'}
                          </Button>

                          <select
                            aria-label={`${meta.label} ${row.index + 1} region`}
                            disabled={readOnly}
                            value={row.region ?? ''}
                            onChange={(e) =>
                              patchTimelineRow(row.kind, row.index, {
                                region: e.target.value || undefined,
                              })
                            }
                            className={`${assessmentSelectCls} text-xs`}
                          >
                            <option value="">Region…</option>
                            {HIST_REGIONS.map((r) => (
                              <option key={r.key} value={r.key}>
                                {r.label}
                              </option>
                            ))}
                          </select>

                          <select
                            aria-label={`${meta.label} ${row.index + 1} side`}
                            disabled={readOnly}
                            value={row.side ?? ''}
                            onChange={(e) =>
                              patchTimelineRow(row.kind, row.index, {
                                side: e.target.value || undefined,
                              })
                            }
                            className={`${assessmentSelectCls} text-xs`}
                          >
                            <option value="">Side…</option>
                            {SIDE_CHOICES.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>

                          <input
                            type="text"
                            aria-label={`${meta.label} ${row.index + 1} detail`}
                            disabled={readOnly}
                            value={row.detail ?? ''}
                            onChange={(e) =>
                              patchTimelineRow(row.kind, row.index, {
                                detail: e.target.value || undefined,
                              })
                            }
                            placeholder={meta.detailPlaceholder}
                            className={`${assessmentInputCls} w-full min-w-0 flex-1 text-xs tab:w-auto tab:min-w-[160px]`}
                          />

                          {row.kind === 'pain' ? (
                            <select
                              aria-label={`${meta.label} ${row.index + 1} status`}
                              disabled={readOnly}
                              value={row.status ?? ''}
                              onChange={(e) =>
                                patchTimelineRow(row.kind, row.index, {
                                  status: e.target.value || undefined,
                                })
                              }
                              className={`${assessmentSelectCls} text-xs`}
                            >
                              <option value="">Status…</option>
                              {PAIN_STATUS_CHOICES.map((st) => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <select
                              aria-label={`${meta.label} ${row.index + 1} recovery`}
                              disabled={readOnly}
                              value={row.recovery ?? ''}
                              onChange={(e) =>
                                patchTimelineRow(row.kind, row.index, {
                                  recovery: e.target.value || undefined,
                                })
                              }
                              className={`${assessmentSelectCls} text-xs`}
                            >
                              <option value="">Recovery…</option>
                              {RECOVERY_CHOICES.map((rec) => (
                                <option key={rec} value={rec}>
                                  {rec}
                                </option>
                              ))}
                            </select>
                          )}

                          {row.kind === 'surgery' && (
                            <ChipButton
                              selected={Boolean(row.adherentScar)}
                              disabled={readOnly}
                              onClick={() =>
                                patchTimelineRow('surgery', row.index, {
                                  adherentScar: row.adherentScar ? undefined : true,
                                })
                              }
                            >
                              Adherent scar
                            </ChipButton>
                          )}

                          {!readOnly && (
                            <Button
                              type="button"
                              aria-label={`Remove ${meta.label.toLowerCase()} ${row.index + 1}`}
                              onClick={() => removeTimelineRow(row.kind, row.index)}
                              className="ml-auto rounded-md px-2 py-1 text-xs text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--rust)]"
                            >
                              ✕
                            </Button>
                          )}
                        </div>

                        {dateOpen && (
                          <PartialDatePanel
                            value={row.date}
                            ariaLabel={dateAriaLabel}
                            onChange={(date) => patchTimelineRow(row.kind, row.index, { date })}
                            onClose={() => {
                              setOpenDateKey(null);
                              setSortTick((t) => t + 1);
                            }}
                          />
                        )}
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
            <div className="space-y-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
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
                <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--moss)]/40 bg-[var(--moss-light)] px-3 py-2 text-xs text-[var(--moss-strong)]">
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
                        <div className="mb-1 text-[11px] font-semibold text-[var(--muted)]">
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
                    <div className="space-y-1 rounded-lg border border-[var(--amber)]/40 bg-[var(--amber-light)] px-2.5 py-2 text-xs text-[var(--amber-strong)]">
                      {activeCondWarnings.map((msg, i) => (
                        <p key={i}>{msg}</p>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 3. Medications & Allergies — one-line inputs with quick chips (no tall textareas) */}
          {medsAllergiesOpen && (
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 tab:grid-cols-2">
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
                <FieldLabel htmlFor="history-allergies" hint="feeds taping caution">
                  Allergies
                </FieldLabel>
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
                  placeholder="List allergies…"
                  className={assessmentInputCls}
                />
              </div>
            </div>
          )}

          {/* 4. Family history */}
          {familyOpen && (
            <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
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
                    className="text-xs font-semibold text-[var(--teal)] hover:underline"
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
                          i === idx ? { ...r, relation: e.target.value } : r,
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
                          i === idx ? { ...r, condition: e.target.value } : r,
                        ),
                      }))
                    }
                    placeholder="e.g. Osteoarthritis"
                    className={`${assessmentInputCls} w-full min-w-0 flex-1 text-xs tab:w-auto tab:min-w-[180px]`}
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
                      className="rounded-md px-2 py-1 text-xs text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--rust)]"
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
            <div className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 tab:flex-row tab:flex-wrap tab:gap-x-6">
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
        </>
      )}
    </div>
  );
}
