import { useState, type ReactNode } from 'react';
import { Button } from '@/components/Button';
import { pillSmAccent, pillSmNeutral } from '@/components/ui';
import {
  CONDITION_CAUTION_CHIPS,
  conditionDetailOf,
  isBloodThinnerName,
  isInjectionName,
  medicationsOf,
  splitMedicineNames,
  statusOptionsFor,
} from '@/domain/assessment/historyLists';
import type {
  ConditionDetail,
  ConditionStatus,
  HistoryV14,
  MedicationEntry,
} from '@/domain/assessment/payload';
import { assessmentInputCls, ChipButton, FieldLabel, SegmentedChoice } from './AssessmentControls';

type Update = (updater: (cur: HistoryV14) => HistoryV14) => void;
type NotifyRemove = (label: string, restore: () => void) => void;

const CONDITION_GROUPS: readonly { label: string; items: readonly string[] }[] = [
  { label: 'Cardiopulmonary', items: ['Cardiac', 'Hypertension', 'Respiratory'] },
  {
    label: 'Bone & Joint',
    items: ['Osteoporosis', 'Arthritis', 'Hypermobility syndrome (EDS/JHS)'],
  },
  {
    label: 'Metabolic / Immune',
    items: ['Diabetes', 'Thyroid disorder', 'Autoimmune', 'Blood disorder', 'Cancer'],
  },
  {
    label: 'Neurological / Complex',
    items: ['Neurological', 'Seizure/epilepsy disorder', 'Mental health'],
  },
];

const TREATMENT_ELSEWHERE = [
  'Chemo / radiotherapy',
  'Dialysis',
  'Physio elsewhere',
  'Other',
] as const;

/** One-line editor hints (never printed, never blocking). */
const EDITOR_HINT: Readonly<Record<string, string>> = {
  Osteoporosis: 'Shown as a quiet caution in Safety alerts (thrust techniques).',
  'Blood disorder': 'Shown as a quiet caution in Safety alerts (bruising / bleeding).',
};

const MED_CHIPS = [
  'NSAIDs',
  'Steroids',
  'Blood thinner',
  'Insulin',
  'Painkillers',
  'Injection',
  'None',
] as const;

/** One summary line per condition / medicine, like the surgery and injury lines; Edit opens the detail card below it. */
function SummaryRow({
  badge,
  past,
  name,
  meta,
  text,
  extra,
  editing,
  readOnly,
  onToggle,
  testId,
}: {
  badge: string;
  past: boolean;
  name: string;
  meta?: string;
  text?: string;
  extra?: ReactNode;
  editing: boolean;
  readOnly: boolean;
  onToggle: () => void;
  testId?: string;
}) {
  return (
    <div
      data-testid={testId}
      className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 first:pt-1 last:pb-0.5 tab:grid tab:grid-cols-[4.5rem_minmax(0,15rem)_minmax(0,1fr)_auto]"
    >
      <span
        className={`w-[4.5rem] shrink-0 rounded-md px-2 py-0.5 text-center text-hint font-semibold uppercase tracking-wide ${
          past
            ? 'bg-[var(--slate-light)] text-[var(--slate)]'
            : 'bg-[var(--teal-light)] text-[var(--teal-strong)]'
        }`}
      >
        {badge}
      </span>
      <span className="min-w-0 text-label">
        <span className={`font-medium ${past ? 'text-[var(--muted)]' : 'text-[var(--ink)]'}`}>
          {name}
        </span>
        {meta && <span className="text-[var(--muted)]"> · {meta}</span>}
      </span>
      <span className="basis-full text-xs text-[var(--muted)] tab:basis-auto">
        {text}
        {extra}
      </span>
      {!readOnly && (
        <Button
          type="button"
          aria-label={`Edit ${name}`}
          aria-expanded={editing}
          onClick={onToggle}
          className={`${pillSmNeutral} ml-auto tab:ml-0`}
        >
          {editing ? 'Close' : 'Edit'}
        </Button>
      )}
    </div>
  );
}

function DetailCard({ children }: { children: ReactNode }) {
  return (
    <div className="space-y-2.5 rounded-xl border border-[var(--teal)]/30 bg-[var(--teal-mist)] p-3">
      {children}
    </div>
  );
}

export function ConditionsPanel({
  h,
  readOnly,
  update,
  notifyRemove,
}: {
  h: HistoryV14;
  readOnly: boolean;
  update: Update;
  notifyRemove: NotifyRemove;
}) {
  const conditions = h.medicalConditions ?? [];
  const [openName, setOpenName] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const treat = h.treatmentElsewhere ?? [];

  function addCondition(name: string, open = false) {
    const n = name.trim();
    if (!n || conditions.some((c) => c.toLowerCase() === n.toLowerCase())) return;
    update((cur) => ({
      ...cur,
      medicalConditions: [...(cur.medicalConditions ?? []), n],
      medicalConditionsUnremarkable: undefined,
    }));
    if (open) setOpenName(n);
  }

  function removeCondition(name: string) {
    const idx = conditions.indexOf(name);
    const detail = h.conditionDetails?.[name];
    update((cur) => {
      const next = (cur.medicalConditions ?? []).filter((c) => c !== name);
      const details = { ...(cur.conditionDetails ?? {}) };
      delete details[name];
      return {
        ...cur,
        medicalConditions: next.length ? next : undefined,
        conditionDetails: Object.keys(details).length ? details : undefined,
      };
    });
    setOpenName((cur) => (cur === name ? null : cur));
    notifyRemove(name, () =>
      update((cur) => {
        const list = [...(cur.medicalConditions ?? [])];
        list.splice(Math.min(idx, list.length), 0, name);
        return {
          ...cur,
          medicalConditions: list,
          conditionDetails: detail
            ? { ...(cur.conditionDetails ?? {}), [name]: detail }
            : cur.conditionDetails,
        };
      })
    );
  }

  function patchDetail(name: string, patch: Partial<ConditionDetail>) {
    update((cur) => {
      const merged: ConditionDetail = { ...(cur.conditionDetails?.[name] ?? {}), ...patch };
      for (const k of Object.keys(merged) as (keyof ConditionDetail)[]) {
        const v = merged[k];
        if (v === undefined || v === '' || (Array.isArray(v) && v.length === 0)) delete merged[k];
      }
      const details = { ...(cur.conditionDetails ?? {}) };
      if (Object.keys(merged).length) details[name] = merged;
      else delete details[name];
      return { ...cur, conditionDetails: Object.keys(details).length ? details : undefined };
    });
  }

  const open = openName && conditions.includes(openName) ? openName : null;
  const od = open ? conditionDetailOf(h, open) : {};
  const cautionChips = open ? (CONDITION_CAUTION_CHIPS[open] ?? []) : [];

  const conditionCard = open ? (
    <DetailCard>
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <FieldLabel>Status</FieldLabel>
          <SegmentedChoice<ConditionStatus>
            ariaLabel={`${open} status`}
            allowDeselect={false}
            value={od.status ?? (/^cancer/i.test(open) ? undefined : 'Current')}
            options={statusOptionsFor(open).map((k) => ({ key: k, label: k }))}
            onChange={(status) =>
              patchDetail(open, { status: status === 'Current' ? undefined : status })
            }
          />
        </div>
        <div className="w-32">
          <FieldLabel htmlFor="hist-cond-since">Since</FieldLabel>
          <input
            id="hist-cond-since"
            type="text"
            value={od.since ?? ''}
            onChange={(e) => patchDetail(open, { since: e.target.value })}
            placeholder="e.g. 2018"
            className={assessmentInputCls}
          />
        </div>
        <div className="min-w-48 flex-1">
          <FieldLabel htmlFor="hist-cond-note">Note</FieldLabel>
          <input
            id="hist-cond-note"
            type="text"
            value={od.note ?? ''}
            onChange={(e) => patchDetail(open, { note: e.target.value })}
            placeholder="e.g. controlled on metformin"
            className={assessmentInputCls}
          />
        </div>
      </div>
      <div>
        <FieldLabel htmlFor="hist-cond-treatment">Under treatment (optional)</FieldLabel>
        <input
          id="hist-cond-treatment"
          type="text"
          value={od.treatment ?? ''}
          onChange={(e) => patchDetail(open, { treatment: e.target.value })}
          placeholder="e.g. oncology review, yearly"
          className={assessmentInputCls}
        />
      </div>
      {cautionChips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-[var(--muted)]">Highlight for treatment (optional)</span>
          {cautionChips.map((c) => {
            const on = (od.cautions ?? []).includes(c);
            return (
              <ChipButton
                key={c}
                tone="caution"
                selected={on}
                onClick={() =>
                  patchDetail(open, {
                    cautions: on
                      ? (od.cautions ?? []).filter((x) => x !== c)
                      : [...(od.cautions ?? []), c],
                  })
                }
              >
                {c}
              </ChipButton>
            );
          })}
        </div>
      )}
      {EDITOR_HINT[open] && <p className="text-xs text-[var(--muted)]">{EDITOR_HINT[open]}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => setOpenName(null)} className={pillSmAccent}>
          Done
        </Button>
        <Button type="button" onClick={() => removeCondition(open)} className={pillSmNeutral}>
          Remove
        </Button>
      </div>
    </DetailCard>
  ) : null;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 tab:grid-cols-2">
        {CONDITION_GROUPS.map((grp) => (
          <div key={grp.label}>
            <div className="mb-1 text-hint font-semibold text-[var(--muted)]">{grp.label}</div>
            <div className="flex flex-wrap gap-1.5">
              {grp.items.map((item) => {
                const active = conditions.includes(item);
                return (
                  <ChipButton
                    key={item}
                    selected={active}
                    disabled={readOnly}
                    onClick={() =>
                      active ? removeCondition(item) : addCondition(item, item === 'Cancer')
                    }
                  >
                    {item}
                  </ChipButton>
                );
              })}
              {grp.label === 'Neurological / Complex' && !readOnly && (
                <ChipButton selected={false} dashed onClick={() => setAdding(true)}>
                  + Other condition
                </ChipButton>
              )}
            </div>
          </div>
        ))}
      </div>

      {adding && !readOnly && (
        <input
          type="text"
          aria-label="Other condition"
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addCondition(draft, true);
              setDraft('');
              setAdding(false);
            } else if (e.key === 'Escape') {
              setDraft('');
              setAdding(false);
            }
          }}
          onBlur={() => {
            if (draft.trim()) addCondition(draft, true);
            setDraft('');
            setAdding(false);
          }}
          placeholder="Condition, then Enter"
          className={assessmentInputCls}
        />
      )}

      {conditions.length > 0 && (
        <div
          className="divide-y divide-[var(--border)]/70 border-t border-[var(--border)]/70 pt-2"
          data-testid="history-condition-tags"
        >
          {conditions.map((name) => {
            const d = conditionDetailOf(h, name);
            const needsStatus = /^cancer/i.test(name) && !d.status;
            const meta = [
              d.status && d.status !== 'Current' ? d.status.toLowerCase() : '',
              d.since?.trim() ?? '',
            ]
              .filter(Boolean)
              .join(' · ');
            return (
              <div key={name}>
                <SummaryRow
                  badge={d.status === 'Past' ? 'Past' : 'Condition'}
                  past={d.status === 'Past'}
                  name={name}
                  meta={meta}
                  text={[
                    d.note?.trim(),
                    d.treatment?.trim() ? `Under treatment: ${d.treatment.trim()}` : '',
                  ]
                    .filter(Boolean)
                    .join(' — ')}
                  extra={
                    <>
                      {needsStatus && (
                        <span className="text-[var(--amber-strong)]"> Set status</span>
                      )}
                      {(d.cautions ?? []).map((c) => (
                        <span
                          key={c}
                          className="ml-1.5 rounded-full bg-[var(--amber-light)] px-2 py-0.5 text-[var(--amber-strong)]"
                        >
                          {c}
                        </span>
                      ))}
                    </>
                  }
                  editing={open === name}
                  readOnly={readOnly}
                  onToggle={() => setOpenName(open === name ? null : name)}
                />
                {open === name && !readOnly && conditionCard}
              </div>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-[var(--muted)]">Under treatment elsewhere</span>
        {TREATMENT_ELSEWHERE.map((t) => {
          const on = treat.includes(t);
          return (
            <ChipButton
              key={t}
              selected={on}
              disabled={readOnly}
              onClick={() =>
                update((cur) => {
                  const base = cur.treatmentElsewhere ?? [];
                  const next = on ? base.filter((x) => x !== t) : [...base, t];
                  return { ...cur, treatmentElsewhere: next.length ? next : undefined };
                })
              }
            >
              {t}
            </ChipButton>
          );
        })}
      </div>
    </div>
  );
}

export function MedicationsPanel({
  h,
  readOnly,
  update,
  onBloodThinner,
  notifyRemove,
}: {
  h: HistoryV14;
  readOnly: boolean;
  update: Update;
  /** A blood-thinner medicine was added: pre-answer Safety → Blood thinner. */
  onBloodThinner: (name: string) => void;
  notifyRemove: NotifyRemove;
}) {
  const meds = medicationsOf(h);
  const [openIdx, setOpenIdx] = useState<number | null>(null);
  const [draft, setDraft] = useState('');

  function setList(fn: (list: MedicationEntry[]) => MedicationEntry[]) {
    update((cur) => {
      const next = fn(medicationsOf(cur));
      return { ...cur, medications: undefined, medicationList: next.length ? next : undefined };
    });
  }

  function addNames(names: string[], status: MedicationEntry['status'] = 'Current') {
    const fresh = names.filter((n) => !meds.some((m) => m.name.toLowerCase() === n.toLowerCase()));
    if (!fresh.length) return;
    setList((list) => [
      ...list.filter((m) => !(fresh.length && m.name === 'None')),
      ...fresh.map((name) => ({ name, status })),
    ]);
    const bt = fresh.find(isBloodThinnerName);
    if (bt) onBloodThinner(bt);
  }

  function toggleChip(label: string) {
    const idx = meds.findIndex((m) => m.name.toLowerCase() === label.toLowerCase());
    if (idx >= 0) return removeAt(idx);
    if (label === 'None') {
      setList(() => [{ name: 'None', status: 'Current' }]);
      return;
    }
    addNames([label], label === 'Injection' ? 'Past' : 'Current');
    if (label === 'Injection') setOpenIdx(meds.filter((m) => m.name !== 'None').length);
  }

  function removeAt(idx: number) {
    const removed = meds[idx];
    if (!removed) return;
    setList((list) => list.filter((_, i) => i !== idx));
    setOpenIdx(null);
    notifyRemove(removed.name, () =>
      setList((list) => {
        const next = [...list];
        next.splice(Math.min(idx, next.length), 0, removed);
        return next;
      })
    );
  }

  function patchAt(idx: number, patch: Partial<MedicationEntry>) {
    setList((list) =>
      list.map((m, i) => {
        if (i !== idx) return m;
        const merged = { ...m, ...patch };
        for (const k of ['period', 'site', 'reason'] as const) if (!merged[k]) delete merged[k];
        return merged;
      })
    );
  }

  function commitDraft(raw: string) {
    const names = splitMedicineNames(raw);
    if (names.length) addNames(names);
    setDraft('');
  }

  const current = meds.map((m, i) => ({ m, i })).filter(({ m }) => m.status !== 'Past');
  const past = meds.map((m, i) => ({ m, i })).filter(({ m }) => m.status === 'Past');

  const medCard = (m: MedicationEntry, idx: number) => (
    <DetailCard>
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <FieldLabel>Status</FieldLabel>
          <SegmentedChoice<'Current' | 'Past'>
            ariaLabel={`${m.name} status`}
            allowDeselect={false}
            value={m.status ?? 'Current'}
            options={[
              { key: 'Current', label: 'Current' },
              { key: 'Past', label: 'Past' },
            ]}
            onChange={(status) => status && patchAt(idx, { status })}
          />
        </div>
        <div className="w-40">
          <FieldLabel htmlFor="hist-med-period">When</FieldLabel>
          <input
            id="hist-med-period"
            type="text"
            value={m.period ?? ''}
            onChange={(e) => patchAt(idx, { period: e.target.value })}
            placeholder="e.g. since 2018"
            className={assessmentInputCls}
          />
        </div>
        {isInjectionName(m.name) && (
          <div className="w-48">
            <FieldLabel htmlFor="hist-med-site">Site</FieldLabel>
            <input
              id="hist-med-site"
              type="text"
              value={m.site ?? ''}
              onChange={(e) => patchAt(idx, { site: e.target.value })}
              placeholder="e.g. R shoulder"
              className={assessmentInputCls}
            />
          </div>
        )}
        <div className="min-w-40 flex-1">
          <FieldLabel htmlFor="hist-med-reason">Reason</FieldLabel>
          <input
            id="hist-med-reason"
            type="text"
            value={m.reason ?? ''}
            onChange={(e) => patchAt(idx, { reason: e.target.value })}
            placeholder="optional"
            className={assessmentInputCls}
          />
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => setOpenIdx(null)} className={pillSmAccent}>
          Done
        </Button>
        <Button type="button" onClick={() => removeAt(idx)} className={pillSmNeutral}>
          Remove
        </Button>
      </div>
    </DetailCard>
  );

  const medRow = ({ m, i }: { m: MedicationEntry; i: number }) => (
    <div key={`${m.name}-${i}`}>
      <SummaryRow
        badge={m.status === 'Past' ? 'Past' : 'Medicine'}
        past={m.status === 'Past'}
        name={m.name}
        meta={[m.site, m.period].filter(Boolean).join(' · ')}
        text={m.reason}
        editing={openIdx === i}
        readOnly={readOnly}
        onToggle={() => setOpenIdx(openIdx === i ? null : i)}
      />
      {openIdx === i && !readOnly && medCard(m, i)}
    </div>
  );

  return (
    <div className="space-y-2.5">
      <FieldLabel htmlFor="history-medications">Medications</FieldLabel>
      <div className="flex flex-wrap gap-1.5">
        {MED_CHIPS.map((label) => (
          <ChipButton
            key={label}
            tone={label === 'None' ? 'clear' : 'neutral'}
            selected={meds.some((m) => m.name.toLowerCase() === label.toLowerCase())}
            disabled={readOnly}
            onClick={() => toggleChip(label)}
          >
            {label}
          </ChipButton>
        ))}
      </div>
      {!readOnly && (
        <input
          id="history-medications"
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitDraft(draft);
            }
          }}
          onBlur={() => draft.trim() && commitDraft(draft)}
          onPaste={(e) => {
            const text = e.clipboardData.getData('text');
            if (/[,;\n]/.test(text)) {
              e.preventDefault();
              commitDraft(`${draft} ${text}`);
            }
          }}
          placeholder="Type a medicine and press Enter — paste a list to add several"
          className={assessmentInputCls}
        />
      )}
      {current.length > 0 && (
        <div className="divide-y divide-[var(--border)]/70" data-testid="history-med-current">
          {current.map(medRow)}
        </div>
      )}
      {past.length > 0 && (
        <div className="divide-y divide-[var(--border)]/70" data-testid="history-med-past">
          {past.map(medRow)}
        </div>
      )}
    </div>
  );
}
