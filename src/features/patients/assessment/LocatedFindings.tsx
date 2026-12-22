// The Observation and Palpation chips with the "Where?" picker and the grouped tokens (plan 2026-12-09, Part 2).
// Tapping a chip opens one picker below it: region, side, grade, then the muscle or structure. Each tap on a site
// adds that place as its own entry and the picker stays open for the next. Entries show as one group per finding.
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/Button';
import { orderByArea } from '@/domain/assessment/areaExamItems';
import {
  REGION_KEYS,
  type FindingSide,
  type ObjectiveV14,
  type RegionKey,
} from '@/domain/assessment/payload';
import { regionLabel } from '@/domain/assessment/regions';
import { ChipButton, SegmentedChoice } from './AssessmentControls';
import {
  buildItem,
  DEGREES_REGIONS,
  DIGITS_BY_REGION,
  entriesOf,
  FIXED_FLEXION,
  gradeOf,
  patchEntry,
  type EntryChange,
  groupTokens,
  isOn,
  specFor,
  specsFor,
  TENDER_SEVERITY_HINT,
  toggleEntry,
  upsertEntry,
  type FindingItem,
  type FindingKind,
  type FindingList,
  type KindSpec,
  type PickContext,
} from './locatedEntries';
import {
  LOCAL_DEFORMITY_BY_REGION,
  MUSCLES_BY_REGION,
  STRUCTURES_BY_REGION,
} from './objectiveCatalogs';

const SIDES: readonly { key: FindingSide; label: string }[] = [
  { key: 'R', label: 'R' },
  { key: 'L', label: 'L' },
  { key: 'Both', label: 'Both' },
];

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const chipCls =
  'inline-flex min-h-[30px] items-center gap-1 rounded-full border px-2.5 py-1 text-label font-medium transition-colors disabled:opacity-50';

function sitesFor(spec: KindSpec, region: RegionKey | undefined): readonly string[] {
  if (!region) return [];
  const table =
    spec.siteKind === 'muscle'
      ? MUSCLES_BY_REGION
      : spec.siteKind === 'deformity'
        ? LOCAL_DEFORMITY_BY_REGION
        : STRUCTURES_BY_REGION;
  return table[region] ?? [];
}

export function LocatedFindings({
  list,
  obj,
  readOnly,
  patch,
  regions,
  defaultRegion,
  defaultSide,
  complaintAreas,
  headFaceProblems,
  extraChips,
  onMeasureGirth,
  children,
}: {
  list: FindingList;
  obj: ObjectiveV14;
  readOnly: boolean;
  patch: (updater: (cur: ObjectiveV14) => ObjectiveV14) => void;
  /** The primary region and the other regions being examined (the tabs shown without tapping "Other"). */
  regions: readonly RegionKey[];
  defaultRegion: RegionKey | '';
  defaultSide: FindingSide | undefined;
  complaintAreas: readonly unknown[];
  headFaceProblems: readonly string[] | undefined;
  /** Chips that sit after the kind chips (the Incision / girth chip, the old Posture pill). */
  extraChips?: ReactNode;
  onMeasureGirth?: () => void;
  /** Content under the tokens (the old Posture strip). */
  children?: ReactNode;
}) {
  const [open, setOpen] = useState<FindingKind | 'other' | null>(null);
  const [ctx, setCtx] = useState<PickContext>({});
  const [extraRegion, setExtraRegion] = useState<RegionKey | undefined>(undefined);
  const [customSite, setCustomSite] = useState('');
  const [editIdx, setEditIdx] = useState<number | null>(null);
  const [otherText, setOtherText] = useState('');
  const [otherSide, setOtherSide] = useState<FindingSide | undefined>(undefined);

  const entries = entriesOf(obj, list);
  const stored: readonly FindingItem[] = (list === 'observation' ? obj.observation : obj.palpation) ?? [];
  const groups = groupTokens(entries);
  const specs = specsFor(list);
  const openSpec = open && open !== 'other' ? specFor(open) : null;

  function write(next: (cur: readonly FindingItem[] | undefined) => FindingItem[]) {
    patch((cur) =>
      list === 'observation'
        ? { ...cur, observation: next(cur.observation) as NonNullable<ObjectiveV14['observation']> }
        : { ...cur, palpation: next(cur.palpation) as NonNullable<ObjectiveV14['palpation']> }
    );
  }

  function openKind(kind: FindingKind | 'other') {
    setEditIdx(null);
    if (open === kind) {
      setOpen(null);
      return;
    }
    const spec = kind === 'other' ? null : specFor(kind);
    setCtx({
      region: (defaultRegion || regions[0]) as RegionKey | undefined,
      side: defaultSide,
      grade: spec?.defaultGrade,
      sub: spec?.subs?.[0],
    });
    setExtraRegion(undefined);
    setCustomSite('');
    setOtherText('');
    setOtherSide(defaultSide);
    setOpen(kind);
  }

  function removeAt(idx: number) {
    setEditIdx(null);
    write((cur) => (cur ?? []).filter((_, i) => i !== idx));
  }

  function toggleSite(spec: KindSpec, site: string) {
    const item = buildItem(spec, ctx, site);
    write((cur) => toggleEntry(cur, item));
  }

  function addOther() {
    const text = otherText.trim();
    if (!text) return;
    const item: FindingItem = {
      finding: text,
      other: true,
      ...(otherSide ? { where: { side: otherSide } } : {}),
    };
    write((cur) => upsertEntry(cur, item));
    setOtherText('');
  }

  const editEntry = editIdx === null ? undefined : entries.find((e) => e.idx === editIdx);
  const editSpec = editEntry && editEntry.kind !== 'other' ? specFor(editEntry.kind) : null;
  function change(c: EntryChange) {
    if (editIdx === null) return;
    const r = patchEntry(stored, editIdx, c, editSpec?.gradeField ?? 'grade');
    write(() => r.list);
    setEditIdx(r.idx);
  }

  // The examined regions as tabs, plus one more picked from the "Other region" list (a long row of ten tabs wraps).
  const pickerRegions: readonly RegionKey[] =
    extraRegion && !regions.includes(extraRegion) ? [...regions, extraRegion] : regions;
  const moreRegions = REGION_KEYS.filter((r) => !pickerRegions.includes(r));
  // Ordered by the complaint area, but each site keeps the catalog's own spelling (it is what prints).
  const orderedSites = (() => {
    if (!openSpec || !ctx.region) return [] as string[];
    const catalog = sitesFor(openSpec, ctx.region);
    const byLow = new Map(catalog.map((c) => [c.toLowerCase(), c]));
    return orderByArea(catalog, ctx.region, complaintAreas, headFaceProblems).map(
      (x) => byLow.get(x.toLowerCase()) ?? x
    );
  })();

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {specs.map((spec) => {
          const n = entries.filter((e) => e.kind === spec.kind).length;
          const on = n > 0;
          const isOpen = open === spec.kind;
          return (
            <Button
              key={spec.kind}
              type="button"
              disabled={readOnly}
              aria-expanded={open === spec.kind}
              aria-label={spec.ariaLabel}
              onClick={() => openKind(spec.kind)}
              className={`${chipCls} ${
                on
                  ? 'border-[var(--teal-mid)] bg-[var(--teal-mid)] text-white'
                  : isOpen
                    ? 'border-[var(--teal)] bg-[var(--surface)] text-[var(--teal)]'
                    : 'border-[var(--border)] bg-[var(--paper)] text-[#5c6469] hover:border-[var(--teal)] hover:text-[var(--ink)]'
              }`}
            >
              <span>{n > 0 ? `✓ ${spec.label}` : spec.label}</span>
              {n > 0 && <span className="text-hint opacity-85">{n}</span>}
            </Button>
          );
        })}
        {extraChips}
        {!readOnly && (
          <ChipButton
            selected={open === 'other'}
            dashed
            ariaLabel={`Other ${list === 'observation' ? 'observation' : 'palpation'} finding`}
            onClick={() => openKind('other')}
          >
            + Other…
          </ChipButton>
        )}
      </div>

      {!readOnly && open && (
        <div
          data-testid={`located-picker-${list}`}
          className="flex flex-col gap-2 rounded-lg border border-[var(--border)] bg-[var(--paper)] p-2.5"
        >
          {open === 'other' ? (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                aria-label="Other finding"
                placeholder="Describe the finding…"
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
              <SegmentedChoice
                ariaLabel="Other finding side"
                options={SIDES}
                value={otherSide}
                onChange={setOtherSide}
              />
              <Button
                type="button"
                disabled={!otherText.trim()}
                onClick={addOther}
                className="min-h-8 rounded-lg px-3 text-label font-semibold text-[var(--teal)] disabled:opacity-50"
              >
                Add
              </Button>
            </div>
          ) : openSpec ? (
            <>
              <div className="flex items-center justify-between">
                <span className="text-label font-semibold text-[var(--ink)]">{openSpec.label}: where?</span>
                <Button
                  type="button"
                  onClick={() => setOpen(null)}
                  className="min-h-8 text-label font-semibold text-[var(--teal)]"
                >
                  Done
                </Button>
              </div>
              {openSpec.subs && (
                <SegmentedChoice
                  ariaLabel={`${openSpec.label} type`}
                  allowDeselect={false}
                  options={openSpec.subs.map((s) => ({ key: s, label: s }))}
                  value={ctx.sub}
                  onChange={(s) => s && setCtx((c) => ({ ...c, sub: s }))}
                />
              )}

              <div className="flex flex-wrap items-center gap-2">
                {pickerRegions.length > 1 ? (
                  <SegmentedChoice
                    ariaLabel="Region"
                    allowDeselect={false}
                    options={pickerRegions.map((r) => ({ key: r, label: regionLabel(r) }))}
                    value={ctx.region}
                    onChange={(r) => r && setCtx((c) => ({ ...c, region: r, digit: undefined, degrees: undefined }))}
                  />
                ) : (
                  ctx.region && (
                    <span className="text-label font-medium text-[var(--ink)]">{regionLabel(ctx.region)}</span>
                  )
                )}
                {moreRegions.length > 0 && (
                  <select
                    aria-label="Other region"
                    value=""
                    onChange={(e) => {
                      const r = e.target.value as RegionKey;
                      if (!r) return;
                      setExtraRegion(r);
                      setCtx((c) => ({ ...c, region: r, digit: undefined, degrees: undefined }));
                    }}
                    className="min-h-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-label font-semibold text-[var(--teal)]"
                  >
                    <option value="">{pickerRegions.length ? 'Other region ▾' : 'Region ▾'}</option>
                    {moreRegions.map((r) => (
                      <option key={r} value={r}>
                        {regionLabel(r)}
                      </option>
                    ))}
                  </select>
                )}
                <SegmentedChoice
                  ariaLabel="Side"
                  options={SIDES}
                  value={ctx.side}
                  onChange={(side) => setCtx((c) => ({ ...c, side }))}
                />
                {openSpec.grades && (
                  <SegmentedChoice
                    ariaLabel={`${openSpec.label} grade`}
                    allowDeselect={!openSpec.defaultGrade}
                    options={openSpec.grades.map((g) => ({
                      key: g,
                      label: g,
                    }))}
                    value={ctx.grade}
                    onChange={(grade) => setCtx((c) => ({ ...c, grade }))}
                  />
                )}
              </div>
              {openSpec.kind === 'deformity' && ctx.region && DIGITS_BY_REGION[ctx.region] && (
                <SegmentedChoice
                  ariaLabel="Digit"
                  options={DIGITS_BY_REGION[ctx.region]!.map((d) => ({ key: d, label: d }))}
                  value={ctx.digit}
                  onChange={(digit) => setCtx((c) => ({ ...c, digit }))}
                />
              )}
              {openSpec.kind === 'deformity' && ctx.region && DEGREES_REGIONS.has(ctx.region) && (
                <label className="inline-flex items-center gap-1.5 text-label text-[var(--muted)]">
                  Fixed flexion
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={90}
                    aria-label="Degrees"
                    value={ctx.degrees ?? ''}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      setCtx((c) => ({ ...c, degrees: e.target.value && Number.isFinite(n) && n > 0 ? n : undefined }));
                    }}
                    className="min-h-8 !w-16 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-center text-label"
                  />
                  °
                </label>
              )}
              {openSpec.kind === 'tender' && ctx.grade && (
                <p className="text-hint text-[var(--muted)]">
                  {TENDER_SEVERITY_HINT[ctx.grade]}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-1.5">
                {orderedSites.map((site) => (
                  <ChipButton
                    key={site}
                    selected={isOn(stored, buildItem(openSpec, ctx, site))}
                    onClick={() => toggleSite(openSpec, site)}
                  >
                    {cap(site)}
                  </ChipButton>
                ))}
                <input
                  type="text"
                  aria-label={`Other ${openSpec.siteKind === 'muscle' ? 'muscle' : 'site'}`}
                  placeholder="Other…"
                  value={customSite}
                  onChange={(e) => setCustomSite(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && customSite.trim()) {
                      e.preventDefault();
                      toggleSite(openSpec, customSite.trim());
                      setCustomSite('');
                    }
                  }}
                  className="min-h-[30px] w-28 rounded-full border border-dashed border-[var(--border)] bg-[var(--surface)] px-2.5 text-label"
                />
              </div>

              <div className={`flex flex-wrap items-center gap-3 ${openSpec.siteRequired && openSpec.kind !== 'tender' ? 'hidden' : ''}`}>
                {!openSpec.siteRequired && (
                  <Button
                    type="button"
                    onClick={() => write((cur) => upsertEntry(cur, buildItem(openSpec, ctx)))}
                    className="min-h-8 text-label font-semibold text-[var(--teal)]"
                  >
                    Add without a site
                  </Button>
                )}
                {openSpec.kind === 'tender' && (
                  <Button
                    type="button"
                    onClick={() => write((cur) => upsertEntry(cur, buildItem(openSpec, ctx, undefined, true)))}
                    className="min-h-8 text-label font-semibold text-[var(--teal)]"
                  >
                    Diffuse (no one site)
                  </Button>
                )}
              </div>
            </>
          ) : null}
        </div>
      )}

      {groups.length > 0 && (
        <div data-testid={`located-tokens-${list}`} className="flex flex-wrap items-center gap-1.5">
          {groups.map((g) => (
            <span
              key={g.heading}
              data-testid={`located-group-${g.heading.toLowerCase().replace(/\s+/g, '-')}`}
              className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded-lg border border-[var(--border)] bg-[var(--paper)] px-2.5 py-1 text-label text-[var(--ink)]"
            >
              <b className="font-semibold">{g.heading}</b>
              {g.tokens.map((t) => (
                <span
                  key={t.id}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--surface)] py-0.5 pl-2 pr-1"
                >
                  {t.editable && !readOnly ? (
                    <Button
                      type="button"
                      aria-label={`Edit ${g.heading} ${t.text}`}
                      aria-expanded={editIdx === t.idx}
                      onClick={() => {
                        setOpen(null);
                        setEditIdx(editIdx === t.idx ? null : t.idx);
                      }}
                      className="min-h-6 rounded text-left hover:underline"
                    >
                      {t.bare ? 'Edit' : t.text}
                    </Button>
                  ) : (
                    !t.bare && <span>{t.text}</span>
                  )}
                  {t.girth && !readOnly && onMeasureGirth && (
                    <Button
                      type="button"
                      onClick={onMeasureGirth}
                      className="text-hint font-semibold text-[var(--teal)] underline"
                    >
                      Measure girth
                    </Button>
                  )}
                  {!readOnly && (
                    <Button
                      type="button"
                      aria-label={`Remove ${g.heading} ${t.text}`}
                      onClick={() => removeAt(t.idx)}
                      className="min-h-6 px-1 text-xs text-[var(--muted)] hover:text-[var(--ink)]"
                    >
                      ✕
                    </Button>
                  )}
                </span>
              ))}
            </span>
          ))}
        </div>
      )}
      {!readOnly && editEntry && (
        <div
          data-testid={`located-edit-${list}`}
          className="flex flex-col gap-2 rounded-lg border border-[var(--border)] bg-[var(--paper)] p-2.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-label font-semibold text-[var(--ink)]">
              Editing: {groups.find((g) => g.tokens.some((t) => t.idx === editEntry.idx))?.heading}{' '}
              {groups.flatMap((g) => g.tokens).find((t) => t.idx === editEntry.idx)?.text}
            </span>
            <Button
              type="button"
              onClick={() => setEditIdx(null)}
              className="min-h-8 text-label font-semibold text-[var(--teal)]"
            >
              Done
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedChoice
              ariaLabel="Edit side"
              options={SIDES}
              value={editEntry.item.where?.side}
              onChange={(side) => change({ side: side ?? null })}
            />
            {editSpec?.grades && !(editSpec.kind === 'tender' && editEntry.item.grade === 'Diffuse') && (
              <SegmentedChoice
                ariaLabel={`Edit ${editSpec.label} grade`}
                allowDeselect={!editSpec.defaultGrade}
                options={editSpec.grades.map((g) => ({ key: g, label: g }))}
                value={gradeOf(editEntry.item) || undefined}
                onChange={(grade) => change({ grade: grade ?? null })}
              />
            )}
            {editSpec?.kind === 'deformity' &&
              editEntry.item.where?.region &&
              DIGITS_BY_REGION[editEntry.item.where.region] && (
                <SegmentedChoice
                  ariaLabel="Edit digit"
                  options={DIGITS_BY_REGION[editEntry.item.where.region]!.map((d) => ({ key: d, label: d }))}
                  value={editEntry.item.where.digit}
                  onChange={(digit) => change({ digit: digit ?? null })}
                />
              )}
            {editSpec?.kind === 'deformity' && FIXED_FLEXION.test(editEntry.item.where?.site ?? '') && (
              <label className="inline-flex items-center gap-1.5 text-label text-[var(--muted)]">
                Degrees
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={90}
                  aria-label="Edit degrees"
                  value={editEntry.item.where?.degrees ?? ''}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    change({ degrees: e.target.value && Number.isFinite(n) && n > 0 ? n : null });
                  }}
                  className="min-h-8 !w-16 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-center text-label"
                />
                °
              </label>
            )}
          </div>
        </div>
      )}
      {children}
    </div>
  );
}
