// The Posture row of Objective (plan 2026-12-09, Part 4): static alignment chips for the complaint region first,
// "+ More" for the other groups, a few optional measures, "Normal", "+ Other…" and "Relevant to the complaint".
// Movement (gait, squat, scapular control) lives in Functional screening only.
import { useState } from 'react';
import { Button } from '@/components/Button';
import { postureGroupsForRegion, POSTURE_GROUPS_FIRST, type PostureItemDef } from '@/domain/assessment/objectiveFindings';
import type { FindingSide, ObjectiveV14, PostureV14 } from '@/domain/assessment/payload';
import { isPostureObservation } from '@/domain/assessment/objectiveFindings';
import { posturePrintSentences } from '@/domain/assessment/sentences/located';
import { assessmentInputCls, ChipButton, SegmentedChoice, revealChipSmCls } from './AssessmentControls';
import { useQuickFold } from './QuickView';

type Finding = NonNullable<PostureV14['findings']>[number];
type Measures = NonNullable<PostureV14['measures']>;
type PairKey = 'legTrue' | 'legApparent' | 'fpi' | 'navicularDrop' | 'qAngle' | 'scapularDistance';

const SIDES: readonly { key: FindingSide; label: string }[] = [
  { key: 'R', label: 'R' },
  { key: 'L', label: 'L' },
  { key: 'Both', label: 'Both' },
];

interface MeasureDef {
  id: 'scap' | 'cva' | 'leg' | 'fpi' | 'nav' | 'q';
  label: string;
  unit: string;
}
const MEASURES: readonly MeasureDef[] = [
  { id: 'scap', label: 'Scapular distance', unit: 'cm' },
  { id: 'cva', label: 'CVA', unit: '°' },
  { id: 'leg', label: 'Leg length (true)', unit: 'cm' },
  { id: 'fpi', label: 'FPI-6', unit: '' },
  { id: 'nav', label: 'Navicular drop', unit: 'mm' },
  { id: 'q', label: 'Q-angle', unit: '°' },
];
const MEASURES_FIRST: Readonly<Record<string, readonly MeasureDef['id'][]>> = {
  'Head / Face': ['cva'],
  'Cervical Spine': ['cva', 'scap'],
  'Thoracic Spine': ['scap', 'cva'],
  'Lumbar Spine': ['leg'],
  Shoulder: ['scap', 'cva'],
  Elbow: ['scap'],
  'Wrist / Hand': ['scap', 'cva'],
  Hip: ['leg'],
  Knee: ['q', 'fpi'],
  'Ankle / Foot': ['fpi', 'nav'],
};
const PAIR_KEY: Readonly<Record<'scap' | 'leg' | 'fpi' | 'nav' | 'q', PairKey>> = {
  scap: 'scapularDistance',
  leg: 'legTrue',
  fpi: 'fpi',
  nav: 'navicularDrop',
  q: 'qAngle',
};

/** Plausible values; outside them the box is flagged (a typo, not a rule). */
const RANGE: Readonly<Record<MeasureDef['id'], readonly [number, number]>> = {
  scap: [0, 25],
  cva: [20, 80],
  leg: [40, 120],
  fpi: [-12, 12],
  nav: [0, 30],
  q: [0, 40],
};
const outOfRange = (id: MeasureDef['id'], n: number | undefined) =>
  typeof n === 'number' && (n < RANGE[id][0] || n > RANGE[id][1]);

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Findings as the row shows them: the posture object's, then old Observation posture items not yet moved over. */
function currentFindings(obj: ObjectiveV14): Finding[] {
  const own = obj.posture?.findings ?? [];
  const legacy = (obj.observation ?? [])
    .filter((o) => isPostureObservation(o))
    .map((o) => o.finding.trim())
    .filter((name) => name && !own.some((f) => same(f.item, name)))
    .map((item): Finding => ({ item }));
  return [...own, ...legacy];
}

/** Write posture, moving old Observation posture items into it in the same patch; empties are dropped. */
function writePosture(cur: ObjectiveV14, fn: (p: PostureV14) => PostureV14): ObjectiveV14 {
  const moved = currentFindings(cur);
  const base: PostureV14 = { ...(cur.posture ?? {}), ...(moved.length ? { findings: moved } : {}) };
  const next = fn(base);
  const m = next.measures ?? {};
  const measures = Object.fromEntries(
    Object.entries(m).filter(([, v]) =>
      typeof v === 'object' && v ? Object.values(v).some((n) => typeof n === 'number') : typeof v === 'number' || typeof v === 'string'
    )
  ) as Measures;
  const cleaned: PostureV14 = {
    ...(next.normal ? { normal: true } : {}),
    ...(next.seen ? { seen: next.seen } : {}),
    ...(next.findings?.length ? { findings: next.findings } : {}),
    ...(Object.keys(measures).length ? { measures } : {}),
    ...(next.relevant ? { relevant: true } : {}),
  };
  const observation = (cur.observation ?? []).filter((o) => !isPostureObservation(o));
  const out: ObjectiveV14 = { ...cur, observation: observation.length ? observation : undefined };
  if (!observation.length) delete out.observation;
  if (Object.keys(cleaned).length) out.posture = cleaned;
  else delete out.posture;
  return out;
}

export function PostureRow({
  obj,
  readOnly,
  patch,
  region,
  defaultSide,
}: {
  obj: ObjectiveV14;
  readOnly: boolean;
  patch: (updater: (cur: ObjectiveV14) => ObjectiveV14) => void;
  region: string;
  defaultSide?: FindingSide;
}) {
  const quick = useQuickFold(Boolean(obj.posture?.seen || obj.posture?.relevant || obj.posture?.measures) || currentFindings(obj).length > 0);
  const [showMore, setShowMore] = useState(false);
  const [showMeasures, setShowMeasures] = useState(false);
  const [pending, setPending] = useState<PostureItemDef | null>(null);
  const [otherOpen, setOtherOpen] = useState(false);
  const [otherText, setOtherText] = useState('');
  const [otherSide, setOtherSide] = useState<FindingSide | undefined>(defaultSide);

  const posture = obj.posture;
  const findings = currentFindings(obj);
  const groups = postureGroupsForRegion(region);
  const firstCount = (POSTURE_GROUPS_FIRST[region] ?? []).length || 3;
  const hiddenHasFinding = groups
    .slice(firstCount)
    .some((g) => g.items.some((i) => findings.some((f) => same(f.item, i.name))));
  const moreOpen = showMore || hiddenHasFinding;
  const shownGroups = moreOpen ? groups : groups.slice(0, firstCount);
  const catalogNames = groups.flatMap((g) => g.items.map((i) => i.name));
  const extras = findings.filter((f) => !catalogNames.some((n) => same(n, f.item)));

  if (readOnly) {
    const lines = posturePrintSentences(posture);
    const legacy = findings.filter((f) => !posture?.findings?.some((p) => same(p.item, f.item))).map((f) => f.item);
    const text = [...lines, ...(legacy.length ? [legacy.join(', ')] : [])].join('. ');
    return text ? <p data-testid="posture-readonly" className="text-label text-[var(--ink)]">{text}</p> : null;
  }

  const set = (fn: (p: PostureV14) => PostureV14) => patch((cur) => writePosture(cur, fn));

  function addFinding(f: Finding) {
    set((p) => ({ ...p, findings: [...(p.findings ?? []), f] }));
  }
  function removeItem(name: string) {
    set((p) => ({ ...p, findings: (p.findings ?? []).filter((f) => !same(f.item, name)) }));
  }
  function tapItem(def: PostureItemDef) {
    if (findings.some((f) => same(f.item, def.name))) {
      removeItem(def.name);
      setPending(null);
    } else if (def.side || def.subs) {
      setPending(pending?.name === def.name ? null : def);
    } else {
      addFinding({ item: def.name });
    }
  }
  function addOther() {
    const text = otherText.trim();
    if (!text) return;
    addFinding({ item: text, other: true, ...(otherSide ? { side: otherSide } : {}) });
    setOtherText('');
  }

  const readSummary = posturePrintSentences({ ...(posture ?? {}), ...(findings.length ? { findings } : {}) }).join('. ');
  const m = posture?.measures ?? {};
  const first = MEASURES_FIRST[region] ?? ['leg'];
  const shownMeasures = MEASURES.filter((d) => showMeasures || first.includes(d.id) || hasMeasure(m, d.id));
  const noLegNumbers = !m.legTrue && !m.legApparent;

  function setPair(key: PairKey, side: 'R' | 'L', raw: string) {
    const n = raw.trim() === '' ? undefined : Number(raw);
    set((p) => {
      const cur = { ...(p.measures?.[key] ?? {}) };
      if (n === undefined || !Number.isFinite(n)) delete cur[side];
      else cur[side] = n;
      return { ...p, measures: { ...p.measures, [key]: cur } };
    });
  }
  function setCva(raw: string) {
    const n = raw.trim() === '' ? undefined : Number(raw);
    set((p) => {
      const measures = { ...p.measures };
      if (n === undefined || !Number.isFinite(n)) delete measures.cva;
      else measures.cva = n;
      return { ...p, measures };
    });
  }

  if (quick.folded) {
    return (
      <div className="flex flex-wrap items-center gap-1.5" data-testid="posture-row">
        <ChipButton
          selected={Boolean(posture?.normal)}
          ariaLabel="Posture normal"
          onClick={() => set((p) => ({ ...p, normal: !p.normal }))}
        >
          Normal
        </ChipButton>
        <Button type="button" onClick={quick.open} className={revealChipSmCls}>+ Posture findings</Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2" data-testid="posture-row">
      <div className="flex flex-wrap items-center gap-1.5">
        <ChipButton
          selected={Boolean(posture?.normal)}
          ariaLabel="Posture normal"
          onClick={() => set((p) => ({ ...p, normal: !p.normal }))}
        >
          Normal
        </ChipButton>
        <SegmentedChoice
          ariaLabel="Posture seen"
          options={[
            { key: 'Standing', label: 'Standing' },
            { key: 'Sitting', label: 'Sitting' },
          ]}
          value={posture?.seen}
          onChange={(seen) => set((p) => ({ ...p, seen }))}
        />
        <ChipButton
          selected={Boolean(posture?.relevant)}
          ariaLabel="Posture relevant to the complaint"
          onClick={() => set((p) => ({ ...p, relevant: !p.relevant }))}
        >
          Relevant to the complaint
        </ChipButton>
      </div>

      {shownGroups.map((g) => (
        <div key={g.group} className="flex flex-wrap items-center gap-1.5" data-testid={`posture-group-${g.group}`}>
          <span className="w-full text-hint font-semibold text-[var(--muted)] tab:w-auto">{g.group}</span>
          {g.items.map((def) => {
            const found = findings.filter((f) => same(f.item, def.name));
            const selected = found.length > 0;
            const tail = found.map((f) => f.side ?? f.sub).filter(Boolean).join(', ');
            return (
              <ChipButton key={def.name} selected={selected} open={pending?.name === def.name} onClick={() => tapItem(def)}>
                {selected ? `✓ ${def.name}${tail ? ` ${tail}` : ''}` : def.name}
              </ChipButton>
            );
          })}
        </div>
      ))}

      {readSummary && (
        <p data-testid="posture-summary" className="text-label text-[var(--muted)]">
          Reads: {readSummary}
        </p>
      )}

      {pending && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--paper)] px-2.5 py-1.5">
          <span className="text-label font-medium text-[var(--ink)]">{pending.name}</span>
          <SegmentedChoice
            ariaLabel={pending.subs ? 'Posture choice' : 'Posture side'}
            options={(pending.subs ?? SIDES.map((s) => s.key)).map((k) => ({ key: k, label: k }))}
            value={undefined}
            allowDeselect={false}
            onChange={(v) => {
              if (!v) return;
              addFinding(pending.subs ? { item: pending.name, sub: v } : { item: pending.name, side: v as FindingSide });
              setPending(null);
            }}
          />
        </div>
      )}

      {extras.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {extras.map((f) => (
            <ChipButton key={`${f.item}|${f.side ?? ''}`} selected onClick={() => removeItem(f.item)}>
              {`✓ ${f.item}${f.side ? ` ${f.side}` : ''}`}
            </ChipButton>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {!moreOpen && groups.length > firstCount && (
          <Button type="button" onClick={() => setShowMore(true)} className="min-h-8 text-label font-semibold text-[var(--teal)]">
            + More
          </Button>
        )}
        <ChipButton selected={otherOpen} dashed ariaLabel="Other posture finding" onClick={() => setOtherOpen((v) => !v)}>
          + Other…
        </ChipButton>
      </div>

      {otherOpen && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--paper)] p-2.5">
          <input
            type="text"
            aria-label="Other posture finding text"
            placeholder="Describe the posture finding…"
            value={otherText}
            onChange={(e) => setOtherText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addOther();
              }
            }}
            className="min-h-8 min-w-[220px] flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-label"
          />
          <SegmentedChoice ariaLabel="Other posture side" options={SIDES} value={otherSide} onChange={setOtherSide} />
          <Button
            type="button"
            disabled={!otherText.trim()}
            onClick={addOther}
            className="min-h-8 rounded-lg px-3 text-label font-semibold text-[var(--teal)] disabled:opacity-50"
          >
            Add
          </Button>
        </div>
      )}

      {legDifference(m) && (
        <p data-testid="posture-leg-difference" className="text-label text-[var(--muted)]">
          {legDifference(m)}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {shownMeasures.map((d) => (
          <MeasureInput key={d.id} def={d} m={m} setPair={setPair} setCva={setCva} />
        ))}
        {showMeasures && noLegNumbers && (
          <span className="inline-flex items-center gap-1.5 text-label text-[var(--muted)]">
            Shorter leg
            <SegmentedChoice
              ariaLabel="Shorter leg"
              options={[
                { key: 'R', label: 'R' },
                { key: 'L', label: 'L' },
              ]}
              value={m.legShortSide}
              onChange={(side) =>
                set((p) => {
                  const measures = { ...p.measures };
                  if (side) measures.legShortSide = side;
                  else delete measures.legShortSide;
                  return { ...p, measures };
                })
              }
            />
          </span>
        )}
        {!showMeasures && (
          <Button type="button" onClick={() => setShowMeasures(true)} className="min-h-8 text-label font-semibold text-[var(--teal)]">
            + More measures
          </Button>
        )}
      </div>
    </div>
  );
}

function legDifference(m: Measures): string {
  const r = m.legTrue?.R;
  const l = m.legTrue?.L;
  if (typeof r !== 'number' || typeof l !== 'number' || r === l) return '';
  const diff = Math.round(Math.abs(r - l) * 10) / 10;
  return `${r < l ? 'R' : 'L'} leg shorter by ${diff} cm`;
}

function hasMeasure(m: Measures, id: MeasureDef['id']): boolean {
  if (id === 'cva') return typeof m.cva === 'number';
  const v = m[PAIR_KEY[id]];
  return Boolean(v && (typeof v.R === 'number' || typeof v.L === 'number'));
}

function MeasureInput({
  def,
  m,
  setPair,
  setCva,
}: {
  def: MeasureDef;
  m: Measures;
  setPair: (key: PairKey, side: 'R' | 'L', raw: string) => void;
  setCva: (raw: string) => void;
}) {
  const boxBase = `${assessmentInputCls} !w-16 text-center [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none`;
  const flag = ' !border-[var(--amber-strong)]';
  const unit = def.unit ? <span className="text-hint text-[var(--muted)]">{def.unit}</span> : null;
  if (def.id === 'cva') {
    return (
      <label className="inline-flex items-center gap-1.5 text-label text-[var(--muted)]">
        {def.label}
        <input
          type="number"
          inputMode="decimal"
          aria-label="CVA degrees"
          className={boxBase + (outOfRange('cva', m.cva) ? flag : '')}
          title={outOfRange('cva', m.cva) ? 'Unusual value, please check' : undefined}
          value={m.cva ?? ''}
          onChange={(e) => setCva(e.target.value)}
        />
        {unit}
      </label>
    );
  }
  const key = PAIR_KEY[def.id];
  const v = m[key] ?? {};
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 text-label text-[var(--muted)]">
      {def.label}
      {(['R', 'L'] as const).map((side) => (
        <label key={side} className="inline-flex items-center gap-1">
          {side}
          <input
            type="number"
            inputMode="decimal"
            aria-label={`${def.label} ${side}`}
            className={boxBase + (outOfRange(def.id as MeasureDef['id'], v[side]) ? flag : '')}
            title={outOfRange(def.id as MeasureDef['id'], v[side]) ? 'Unusual value, please check' : undefined}
            value={v[side] ?? ''}
            onChange={(e) => setPair(key, side, e.target.value)}
          />
        </label>
      ))}
      {unit}
    </span>
  );
}
