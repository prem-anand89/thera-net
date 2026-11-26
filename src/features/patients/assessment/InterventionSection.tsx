import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/Button';
import type {
  AssessmentPayloadV14,
  InterventionDoseV14,
  Response3,
  TreatmentV14,
} from '@/domain/assessment/payload';
import {
  findTreatment,
  moreTreatments,
  sameAsLastTime,
  searchTreatments,
  TREATMENT_CATEGORIES,
  treatmentLabel,
  treatmentRows,
  type RowSource,
  type TreatmentCategory,
} from '@/domain/assessment/treatmentCatalog';
import {
  assessmentInputCls,
  ChipButton,
  FieldLabel,
  InlinePlusToggle,
  noSpinnerCls,
  SegmentedChoice,
} from './AssessmentControls';
import { handleNumberEnterNav, useUndoRemove } from './AssessmentRefinements';

const ROW_LABEL: Readonly<Record<TreatmentCategory, string>> = {
  'Manual therapy': 'Manual',
  Modality: 'Modalities',
  'Therapeutic exercise': 'Exercise',
};

const CUSTOM_BUTTON_LABEL: Readonly<Record<TreatmentCategory, string>> = {
  'Manual therapy': 'Manual',
  Modality: 'Modality',
  'Therapeutic exercise': 'Exercise',
};

const SOURCE_NOTE: Readonly<Record<RowSource, string | null>> = {
  default: null,
  usual: 'Your usual',
  neuro: 'Neuro lens',
  cardio: 'Cardio lens',
};

const GRADE_OPTIONS = [
  { key: 'I' as const, label: 'I' },
  { key: 'II' as const, label: 'II' },
  { key: 'III' as const, label: 'III' },
  { key: 'IV' as const, label: 'IV' },
  { key: 'V' as const, label: 'V' },
] as const;

const RESPONSE_OPTIONS = [
  { key: 'Better' as const, label: 'Better', tone: 'clear' as const },
  { key: 'Same' as const, label: 'Same', tone: 'quiet' as const },
  { key: 'Worse' as const, label: 'Worse', tone: 'concern' as const },
] as const;

const RPE_OPTIONS = [
  { key: '4', label: 'RPE 3–4 (Light)' },
  { key: '6', label: 'RPE 5–6 (Mod)' },
  { key: '8', label: 'RPE 7–8 (Hard)' },
  { key: '10', label: 'RPE 9–10 (Max)' },
] as const;

const ASSISTANCE_OPTIONS = [
  { key: 'Independent', label: 'Independent' },
  { key: 'Supervision', label: 'Supervision' },
  { key: 'Min assist', label: 'Min assist' },
  { key: 'Mod assist', label: 'Mod assist' },
  { key: 'Max assist', label: 'Max assist' },
] as const;

const WB_OPTIONS = ['NWB', 'TDWB', 'PWB', 'WBAT', 'FWB'] as const;

const SLING_OPTIONS = [
  { key: 'Sling worn', label: 'Sling worn' },
  { key: 'Weaning', label: 'Weaning' },
  { key: 'Out of sling', label: 'Out of sling' },
] as const;

const MOTION_PERMISSION_OPTIONS = [
  { key: 'PROM only', label: 'PROM only' },
  { key: 'AAROM', label: 'AAROM' },
  { key: 'AROM', label: 'AROM' },
] as const;

const PAIN_CEILING_OPTIONS = [
  { key: '≤3/10', label: '≤3/10' },
  { key: '≤5/10', label: '≤5/10' },
] as const;

function collectRiskAlerts(p: AssessmentPayloadV14): { alerts: string[]; hasAllergy: boolean } {
  const alerts: string[] = [];
  const rawAllergies = (p.history.allergies ?? '').trim();
  const allergies = rawAllergies
    .split(',')
    .map((x) => x.trim())
    .filter((x) => x && x !== 'NKDA')
    .join(', ');
  if (allergies) {
    alerts.push(
      `Allergy: ${allergies}${/latex|adhesive|tape|plaster|rubber/i.test(allergies) ? ' — check before taping' : ''}`,
    );
  }
  if (p.screening.bloodThinner?.yes) {
    const det = (p.screening.bloodThinner.details ?? '').trim();
    alerts.push(`On blood thinner${det ? `: ${det}` : ''}`);
  }
  if (p.screening.implants?.yes) {
    const det = (p.screening.implants.details ?? '').trim();
    alerts.push(`Implants / pacemaker${det ? `: ${det}` : ''}`);
  }
  return { alerts, hasAllergy: Boolean(allergies) };
}

function doseHasDetails(d: InterventionDoseV14): boolean {
  return Boolean(
    d.region?.trim() ||
      d.grade ||
      d.duration?.trim() ||
      d.parameters?.trim() ||
      d.location?.trim() ||
      d.contraindicationsChecked ||
      d.exercise?.trim() ||
      d.sets !== undefined ||
      d.reps !== undefined ||
      d.load?.trim() ||
      d.rpe !== undefined ||
      d.assistance ||
      d.response,
  );
}

function cleanLoadManagement(
  lm?: TreatmentV14['loadManagement'],
): TreatmentV14['loadManagement'] | undefined {
  if (!lm) return undefined;
  const next: NonNullable<TreatmentV14['loadManagement']> = {};
  if (lm.weightBearing?.trim()) next.weightBearing = lm.weightBearing.trim();
  if (lm.brace?.trim()) next.brace = lm.brace.trim();
  if (lm.romLimit?.trim()) next.romLimit = lm.romLimit.trim();
  if (lm.sling?.trim()) next.sling = lm.sling.trim();
  if (lm.motionPermission?.trim()) next.motionPermission = lm.motionPermission.trim();
  if (lm.liftCap?.trim()) next.liftCap = lm.liftCap.trim();
  if (lm.painCeiling?.trim()) next.painCeiling = lm.painCeiling.trim();
  if (lm.volumeCap?.trim()) next.volumeCap = lm.volumeCap.trim();
  if (lm.restrictions?.trim()) next.restrictions = lm.restrictions.trim();
  return Object.keys(next).length > 0 ? next : undefined;
}

function countLoadFields(lm?: TreatmentV14['loadManagement']): number {
  if (!lm) return 0;
  return Object.values(lm).filter((v) => typeof v === 'string' && v.trim().length > 0).length;
}

export function InterventionSection({
  payload,
  previous,
  usual,
  onChange,
  readOnly,
}: {
  payload: AssessmentPayloadV14;
  previous?: AssessmentPayloadV14 | null;
  usual?: Record<TreatmentCategory, string[]> | null;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
}) {
  const notifyRemove = useUndoRemove();
  const tx = payload.treatment;
  const doses = useMemo(() => tx.interventionDosage ?? [], [tx.interventionDosage]);
  const selectedLower = useMemo(
    () => new Set(doses.map((d) => d.type.trim().toLowerCase())),
    [doses],
  );
  const hasTreatments = doses.length > 0;

  const [query, setQuery] = useState('');
  const [openMore, setOpenMore] = useState<Set<TreatmentCategory>>(() => new Set());
  const [openDoseTypes, setOpenDoseTypes] = useState<Set<string>>(() => new Set());
  const [manualLoadOpen, setManualLoadOpen] = useState<boolean | null>(null);
  const [showAllLoadFields, setShowAllLoadFields] = useState(false);
  const [showNotes, setShowNotes] = useState(() => Boolean(tx.notes?.trim()));
  const notesRef = useRef<HTMLTextAreaElement>(null);
  const prevHasTreatmentsRef = useRef(hasTreatments);

  // When the therapist adds a first treatment, fold the "Or write today's treatment" box behind "+ Notes".
  useEffect(() => {
    if (!prevHasTreatmentsRef.current && hasTreatments) {
      setShowNotes(false);
    }
    prevHasTreatmentsRef.current = hasTreatments;
  }, [hasTreatments]);

  const inlineWriteNotesOpen = !readOnly && !hasTreatments;
  const bottomNotesOpen = readOnly ? Boolean(tx.notes?.trim()) : showNotes;
  const anyNotesVisible = inlineWriteNotesOpen || bottomNotesOpen;

  useEffect(() => {
    const el = notesRef.current;
    if (!el || !anyNotesVisible) return;
    el.style.height = 'auto';
    if (el.scrollHeight > 0) {
      el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
    }
  }, [tx.notes, anyNotesVisible]);

  const { alerts, hasAllergy } = useMemo(() => collectRiskAlerts(payload), [payload]);
  const tapingSelected = selectedLower.has('taping/kt');

  const isPostOpTemplate = Boolean(payload.template?.id?.startsWith('postop-'));
  const isPostSurg = payload.chiefComplaint.onset === 'Post-Surgical';
  const loadCount = countLoadFields(tx.loadManagement);
  // Shown open automatically for post-op templates / post-surgical onset (without auto-filling data)
  const loadOpen =
    manualLoadOpen !== null ? manualLoadOpen : isPostOpTemplate || isPostSurg || loadCount > 0;

  const region = payload.chiefComplaint.anatomicalRegion;
  const tplId = payload.template?.id;
  const isShoulderCtx =
    tplId === 'postop-rc' ||
    tplId === 'postop-labral' ||
    region === 'Shoulder' ||
    region === 'Elbow' ||
    region === 'Wrist / Hand';
  const isTendonCtx = tplId === 'postop-achilles';
  const hasShoulderData = Boolean(
    tx.loadManagement?.sling || tx.loadManagement?.motionPermission || tx.loadManagement?.liftCap,
  );
  const hasTendonData = Boolean(tx.loadManagement?.painCeiling || tx.loadManagement?.volumeCap);

  const neuroOn = Boolean(payload.lenses?.neuro);
  const cardioOn = Boolean(payload.lenses?.cardio);

  const rows = useMemo(
    () => treatmentRows({ usual: usual ?? null, neuro: neuroOn, cardio: cardioOn }),
    [usual, neuroOn, cardioOn],
  );
  const searchResult = useMemo(() => searchTreatments(query), [query]);
  const showSearchResults =
    query.trim().length > 0 &&
    (searchResult.hits.length > 0 || Boolean(searchResult.offerCustom));

  const prevDoses = useMemo(
    () => previous?.treatment?.interventionDosage ?? [],
    [previous],
  );
  const toAddFromPrev = useMemo(
    () => sameAsLastTime(prevDoses, doses),
    [prevDoses, doses],
  );

  function updateTreatment(updater: (cur: TreatmentV14) => TreatmentV14) {
    onChange((prev) => ({
      ...prev,
      treatment: updater(prev.treatment),
    }));
  }

  function removeTreatment(type: string) {
    if (readOnly) return;
    const key = type.trim().toLowerCase();
    const removedIdx = doses.findIndex((d) => d.type.trim().toLowerCase() === key);
    if (removedIdx < 0) return;
    const removedDose = doses[removedIdx];
    const wasOpen = openDoseTypes.has(removedDose.type);
    setOpenDoseTypes((prev) => {
      if (!prev.has(removedDose.type)) return prev;
      const next = new Set(prev);
      next.delete(removedDose.type);
      return next;
    });
    updateTreatment((cur) => {
      const next = (cur.interventionDosage ?? []).filter(
        (d) => d.type.trim().toLowerCase() !== key,
      );
      return { ...cur, interventionDosage: next.length ? next : undefined };
    });
    notifyRemove(removedDose.type, () => {
      updateTreatment((cur) => {
        const list = [...(cur.interventionDosage ?? [])];
        if (list.some((d) => d.type.trim().toLowerCase() === key)) return cur;
        list.splice(Math.min(removedIdx, list.length), 0, removedDose);
        return { ...cur, interventionDosage: list };
      });
      if (wasOpen) {
        setOpenDoseTypes((prev) => new Set(prev).add(removedDose.type));
      }
    });
  }

  function addTreatmentIfMissing(category: TreatmentCategory, type: string) {
    if (readOnly) return;
    const trimmed = type.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (selectedLower.has(key)) return;
    updateTreatment((cur) => {
      const existing = cur.interventionDosage ?? [];
      if (existing.some((d) => d.type.trim().toLowerCase() === key)) return cur;
      return {
        ...cur,
        interventionDosage: [...existing, { category, type: trimmed }],
      };
    });
  }

  function toggleTreatment(category: TreatmentCategory, type: string) {
    if (readOnly) return;
    if (selectedLower.has(type.trim().toLowerCase())) {
      removeTreatment(type);
    } else {
      addTreatmentIfMissing(category, type);
    }
  }

  function handleSameAsLastTime() {
    if (readOnly || toAddFromPrev.length === 0) return;
    const added = toAddFromPrev;
    const addedKeys = new Set(added.map((d) => d.type.trim().toLowerCase()));
    updateTreatment((cur) => {
      const existing = cur.interventionDosage ?? [];
      const toAppend = sameAsLastTime(prevDoses, existing);
      if (toAppend.length === 0) return cur;
      return {
        ...cur,
        interventionDosage: [...existing, ...toAppend],
      };
    });
    notifyRemove(
      `${added.length} from last time`,
      () => {
        updateTreatment((cur) => {
          const next = (cur.interventionDosage ?? []).filter(
            (d) => !addedKeys.has(d.type.trim().toLowerCase()),
          );
          return { ...cur, interventionDosage: next.length ? next : undefined };
        });
      },
      'Added',
    );
  }

  function toggleMore(category: TreatmentCategory) {
    setOpenMore((prev) => {
      const next = new Set(prev);
      if (next.has(category)) next.delete(category);
      else next.add(category);
      return next;
    });
  }

  function setTreatmentNotes(raw: string) {
    updateTreatment((cur) => {
      if (!raw.trim()) {
        if (cur.notes === undefined) return cur;
        const rest = { ...cur };
        delete rest.notes;
        return rest;
      }
      return { ...cur, notes: raw };
    });
  }

  function patchDose(type: string, patch: Partial<InterventionDoseV14>) {
    updateTreatment((cur) => {
      const next = (cur.interventionDosage ?? []).map((d) => {
        if (d.type !== type) return d;
        const merged: InterventionDoseV14 = { ...d, ...patch };
        if (!merged.region?.trim()) delete merged.region;
        if (!merged.grade) delete merged.grade;
        if (!merged.duration?.trim()) delete merged.duration;
        if (!merged.parameters?.trim()) delete merged.parameters;
        if (!merged.location?.trim()) delete merged.location;
        if (!merged.contraindicationsChecked) delete merged.contraindicationsChecked;
        if (!merged.exercise?.trim()) delete merged.exercise;
        if (merged.sets === undefined || !Number.isFinite(merged.sets)) delete merged.sets;
        if (merged.reps === undefined || !Number.isFinite(merged.reps)) delete merged.reps;
        if (!merged.load?.trim()) delete merged.load;
        if (merged.rpe === undefined || !Number.isFinite(merged.rpe)) delete merged.rpe;
        if (!merged.assistance) delete merged.assistance;
        if (!merged.response) delete merged.response;
        return merged;
      });
      return { ...cur, interventionDosage: next.length ? next : undefined };
    });
  }

  function patchLoad(patch: Partial<NonNullable<TreatmentV14['loadManagement']>>) {
    updateTreatment((cur) => ({
      ...cur,
      loadManagement: cleanLoadManagement({ ...cur.loadManagement, ...patch }),
    }));
  }

  function setSessionResponse(response: Response3 | undefined) {
    updateTreatment((cur) => {
      if (!response) {
        if (!cur.session) return cur;
        const rest = { ...cur.session };
        delete rest.response;
        return { ...cur, session: Object.keys(rest).length ? rest : undefined };
      }
      return { ...cur, session: { ...cur.session, response } };
    });
  }

  const sessionResp =
    tx.session?.response === 'Better' ||
    tx.session?.response === 'Same' ||
    tx.session?.response === 'Worse'
      ? tx.session.response
      : undefined;

  return (
    <div className="space-y-4" onKeyDown={handleNumberEnterNav}>
      {/* Risk summary line — read-only, shown only when allergies / blood thinner / implants exist */}
      {alerts.length > 0 && (
        <div
          data-testid="intervention-risk-line"
          className="rounded-lg border border-[var(--amber)]/50 bg-[var(--amber-light)] px-3 py-2 text-xs text-[var(--amber-strong)]"
        >
          <span className="font-semibold">⚠ Risks on file: </span>
          {alerts.join(' · ')}
        </div>
      )}

      {/* Treatment today: Same as last time, Search/add bar, 3 rows, and selected list */}
      <div className="space-y-3">
        {!readOnly && (
          <>
            <div>
              <FieldLabel hint="tap what you did — dosage is optional">Treatment today</FieldLabel>

              {/* Same as last time */}
              {prevDoses.length > 0 && (
                <div
                  data-testid="same-as-last-time"
                  className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--paper)] px-3 py-2 text-xs"
                >
                  <span className="min-w-0 flex-1 text-[var(--ink)]">
                    <span className="font-semibold text-[var(--muted)]">Last assessment: </span>
                    {prevDoses.map((d) => treatmentLabel(d.type)).join(', ')}
                  </span>
                  <Button
                    type="button"
                    disabled={toAddFromPrev.length === 0}
                    onClick={handleSameAsLastTime}
                    className="shrink-0 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-semibold text-[var(--teal-strong)] transition-colors hover:border-[var(--teal)] disabled:opacity-50"
                  >
                    {toAddFromPrev.length > 0
                      ? `Same as last time (${toAddFromPrev.length})`
                      : 'All added'}
                  </Button>
                </div>
              )}

              {/* Search / add bar */}
              <div className="relative">
                <input
                  type="search"
                  aria-label="Search or add a treatment"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      setQuery('');
                    } else if (e.key === 'Enter') {
                      e.preventDefault();
                      if (searchResult.hits.length > 0) {
                        const first = searchResult.hits[0];
                        addTreatmentIfMissing(first.category, first.full);
                        setQuery('');
                      }
                    }
                  }}
                  placeholder="Search or add a treatment (IFT, mob, eccentric, cupping)"
                  className={assessmentInputCls}
                />

                {showSearchResults && (
                  <div
                    data-testid="treatment-search-results"
                    className="mt-1.5 divide-y divide-[var(--border)]/70 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xs"
                  >
                    {searchResult.hits.map((hit) => {
                      const alreadyAdded = selectedLower.has(hit.full.toLowerCase());
                      return (
                        <Button
                          key={hit.full}
                          type="button"
                          onClick={() => {
                            addTreatmentIfMissing(hit.category, hit.full);
                            setQuery('');
                          }}
                          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-[var(--paper)]"
                        >
                          <span className="font-medium text-[var(--ink)]">{hit.full}</span>
                          <span
                            className={`shrink-0 text-[11px] ${
                              alreadyAdded
                                ? 'font-semibold text-[var(--teal-strong)]'
                                : 'text-[var(--muted)]'
                            }`}
                          >
                            {alreadyAdded ? 'Added' : CUSTOM_BUTTON_LABEL[hit.category]}
                          </span>
                        </Button>
                      );
                    })}

                    {searchResult.offerCustom && (
                      <div
                        data-testid="treatment-custom-offer"
                        className="flex flex-wrap items-center justify-between gap-2 bg-[var(--paper)]/60 px-3 py-2 text-xs"
                      >
                        <span className="text-[var(--muted)]">
                          Add &ldquo;{searchResult.offerCustom}&rdquo; as
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {TREATMENT_CATEGORIES.map((cat) => (
                            <Button
                              key={cat}
                              type="button"
                              onClick={() => {
                                addTreatmentIfMissing(cat, searchResult.offerCustom!);
                                setQuery('');
                              }}
                              className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-semibold text-[var(--teal-strong)] transition-colors hover:border-[var(--teal)]"
                            >
                              {CUSTOM_BUTTON_LABEL[cat]}
                            </Button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Three category rows: Manual, Modalities, Exercise */}
            <div className="space-y-2.5" data-testid="treatment-picker-rows">
              {rows.map((row) => {
                const label = ROW_LABEL[row.category];
                const sourceNote = SOURCE_NOTE[row.source];
                const isMoreOpen = openMore.has(row.category);
                const moreGroups = moreTreatments(row, { neuro: neuroOn, cardio: cardioOn });
                const moreCount = moreGroups.reduce((sum, g) => sum + g.items.length, 0);

                return (
                  <div
                    key={row.category}
                    data-testid={`treatment-row-${row.category}`}
                    className="flex flex-col gap-1.5 min-[520px]:flex-row min-[520px]:items-start min-[520px]:gap-3"
                  >
                    <div className="flex items-baseline gap-2 min-[520px]:w-24 min-[520px]:shrink-0 min-[520px]:flex-col min-[520px]:gap-0 min-[520px]:pt-1">
                      <span className="text-xs font-semibold text-[var(--ink)]">{label}</span>
                      {sourceNote && (
                        <span className="text-[10px] font-medium text-[var(--muted)]">
                          {sourceNote}
                        </span>
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-2">
                      <div
                        className="flex flex-wrap items-center gap-1.5"
                        role="group"
                        aria-label={label}
                      >
                        {row.items.map((full) => (
                          <ChipButton
                            key={full}
                            selected={selectedLower.has(full.toLowerCase())}
                            onClick={() => toggleTreatment(row.category, full)}
                          >
                            {treatmentLabel(full)}
                          </ChipButton>
                        ))}
                        {moreCount > 0 && (
                          <ChipButton
                            selected={false}
                            dashed
                            onClick={() => toggleMore(row.category)}
                          >
                            {isMoreOpen ? 'Less' : `+ ${moreCount} more`}
                          </ChipButton>
                        )}
                      </div>

                      {isMoreOpen && moreGroups.length > 0 && (
                        <div
                          data-testid={`treatment-more-${row.category}`}
                          className="space-y-2.5 rounded-xl border border-[var(--border)] bg-[var(--paper)]/60 p-2.5"
                        >
                          {moreGroups.map((grp, idx) => (
                            <div key={grp.group ?? idx}>
                              {grp.group && (
                                <div className="mb-1 text-[11px] font-semibold text-[var(--muted)]">
                                  {grp.group}
                                </div>
                              )}
                              <div className="flex flex-wrap gap-1.5">
                                {grp.items.map((full) => (
                                  <ChipButton
                                    key={full}
                                    selected={selectedLower.has(full.toLowerCase())}
                                    onClick={() => toggleTreatment(row.category, full)}
                                  >
                                    {treatmentLabel(full)}
                                  </ChipButton>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* "Or write today's treatment" — open directly under rows until a treatment is added */}
            {inlineWriteNotesOpen && (
              <div className="pt-1">
                <FieldLabel htmlFor="tx-notes">Or write today&apos;s treatment</FieldLabel>
                <textarea
                  ref={notesRef}
                  id="tx-notes"
                  rows={2}
                  value={tx.notes ?? ''}
                  onChange={(e) => setTreatmentNotes(e.target.value)}
                  placeholder="e.g. Mobilised R knee, IFC to lumbar spine 15 min, taught quad sets"
                  className={`${assessmentInputCls} field-sizing-content min-h-[3.25rem] max-h-36 resize-none overflow-y-auto`}
                />
              </div>
            )}
          </>
        )}

        {/* Taping caution when Taping/KT is selected and patient has allergies */}
        {tapingSelected && hasAllergy && (
          <div
            data-testid="taping-caution"
            className="rounded-lg border border-[var(--amber)]/50 bg-[var(--amber-light)] px-3 py-2 text-xs text-[var(--amber-strong)]"
          >
            ⚠ Allergies on file — check adhesive/latex sensitivity before taping.
          </div>
        )}

        {/* Selected treatments: full name + category (+ "typed" tag for custom), "+ dose" and × */}
        {doses.length > 0 && (
          <div
            data-testid="selected-treatments-list"
            className="divide-y divide-[var(--border)]/80 rounded-xl border border-[var(--border)] bg-[var(--surface)]"
          >
            {doses.map((dose) => {
              const isOpen = openDoseTypes.has(dose.type) || doseHasDetails(dose);
              const isTyped = !findTreatment(dose.type);
              return (
                <div key={dose.type} className="px-3 py-2.5" data-testid={`dose-slot-${dose.type}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-[var(--ink)]">{dose.type}</span>
                      <span className="text-[11px] text-[var(--muted)]">{dose.category}</span>
                      {isTyped && (
                        <span className="rounded-full border border-[var(--border)] bg-[var(--paper)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--muted)]">
                          typed
                        </span>
                      )}
                    </div>
                    {!readOnly && (
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          aria-expanded={isOpen}
                          aria-label={`${isOpen ? 'Hide' : 'Add'} dose for ${dose.type}`}
                          onClick={() =>
                            setOpenDoseTypes((prev) => {
                              const next = new Set(prev);
                              if (next.has(dose.type)) next.delete(dose.type);
                              else next.add(dose.type);
                              return next;
                            })
                          }
                          className="text-xs font-semibold text-[var(--teal)] hover:underline"
                        >
                          {isOpen ? '− dose' : '+ dose'}
                        </Button>
                        <Button
                          type="button"
                          aria-label={`Remove ${dose.type}`}
                          onClick={() => removeTreatment(dose.type)}
                          className="rounded-md px-1.5 py-0.5 text-xs text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--rust)]"
                        >
                          ✕
                        </Button>
                      </div>
                    )}
                  </div>

                  {isOpen && (
                    <div className="mt-2.5 grid grid-cols-1 gap-2.5 border-t border-[var(--border)]/60 pt-2.5 tab:grid-cols-2">
                      {dose.category === 'Manual therapy' && (
                        <>
                          <div>
                            <FieldLabel htmlFor={`dose-region-${dose.type}`}>
                              Target region / structure
                            </FieldLabel>
                            <input
                              id={`dose-region-${dose.type}`}
                              type="text"
                              disabled={readOnly}
                              aria-label={`${dose.type} target region`}
                              value={dose.region ?? ''}
                              onChange={(e) =>
                                patchDose(dose.type, { region: e.target.value || undefined })
                              }
                              placeholder="e.g. C5–C6 facet"
                              className={`${assessmentInputCls} text-xs`}
                            />
                          </div>

                          {(dose.type === 'Joint mobilisation' || dose.type === 'Manipulation') && (
                            <div>
                              <FieldLabel>Grade</FieldLabel>
                              <SegmentedChoice
                                ariaLabel={`${dose.type} grade`}
                                disabled={readOnly}
                                value={dose.grade}
                                options={GRADE_OPTIONS}
                                onChange={(grade) => patchDose(dose.type, { grade })}
                              />
                            </div>
                          )}

                          <div>
                            <FieldLabel htmlFor={`dose-dur-${dose.type}`}>Duration</FieldLabel>
                            <input
                              id={`dose-dur-${dose.type}`}
                              type="text"
                              disabled={readOnly}
                              aria-label={`${dose.type} duration`}
                              value={dose.duration ?? ''}
                              onChange={(e) =>
                                patchDose(dose.type, { duration: e.target.value || undefined })
                              }
                              placeholder="e.g. 5 mins"
                              className={`${assessmentInputCls} text-xs`}
                            />
                          </div>

                          <div>
                            <FieldLabel>Patient response</FieldLabel>
                            <SegmentedChoice
                              ariaLabel={`${dose.type} response`}
                              disabled={readOnly}
                              value={dose.response}
                              options={RESPONSE_OPTIONS}
                              onChange={(response) => patchDose(dose.type, { response })}
                            />
                          </div>
                        </>
                      )}

                      {dose.category === 'Modality' && (
                        <>
                          <div>
                            <FieldLabel htmlFor={`dose-param-${dose.type}`}>Parameters</FieldLabel>
                            <input
                              id={`dose-param-${dose.type}`}
                              type="text"
                              disabled={readOnly}
                              aria-label={`${dose.type} parameters`}
                              value={dose.parameters ?? ''}
                              onChange={(e) =>
                                patchDose(dose.type, { parameters: e.target.value || undefined })
                              }
                              placeholder="e.g. 1 MHz, 1.5 W/cm², cont."
                              className={`${assessmentInputCls} text-xs`}
                            />
                          </div>

                          <div>
                            <FieldLabel htmlFor={`dose-dur-${dose.type}`}>Duration</FieldLabel>
                            <input
                              id={`dose-dur-${dose.type}`}
                              type="text"
                              disabled={readOnly}
                              aria-label={`${dose.type} duration`}
                              value={dose.duration ?? ''}
                              onChange={(e) =>
                                patchDose(dose.type, { duration: e.target.value || undefined })
                              }
                              placeholder="e.g. 10 mins"
                              className={`${assessmentInputCls} text-xs`}
                            />
                          </div>

                          <div>
                            <FieldLabel htmlFor={`dose-loc-${dose.type}`}>Location</FieldLabel>
                            <input
                              id={`dose-loc-${dose.type}`}
                              type="text"
                              disabled={readOnly}
                              aria-label={`${dose.type} location`}
                              value={dose.location ?? ''}
                              onChange={(e) =>
                                patchDose(dose.type, { location: e.target.value || undefined })
                              }
                              placeholder="e.g. Right lateral epicondyle"
                              className={`${assessmentInputCls} text-xs`}
                            />
                          </div>

                          <div className="flex items-end pb-1">
                            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--ink)]">
                              <input
                                type="checkbox"
                                disabled={readOnly}
                                checked={Boolean(dose.contraindicationsChecked)}
                                onChange={(e) =>
                                  patchDose(dose.type, {
                                    contraindicationsChecked: e.target.checked || undefined,
                                  })
                                }
                                className="h-4 w-4 rounded border-[var(--border)] accent-[var(--teal)]"
                              />
                              Contraindications screened
                            </label>
                          </div>

                          <div>
                            <FieldLabel>Patient response</FieldLabel>
                            <SegmentedChoice
                              ariaLabel={`${dose.type} response`}
                              disabled={readOnly}
                              value={dose.response}
                              options={RESPONSE_OPTIONS}
                              onChange={(response) => patchDose(dose.type, { response })}
                            />
                          </div>
                        </>
                      )}

                      {dose.category === 'Therapeutic exercise' && (
                        <>
                          <div>
                            <FieldLabel htmlFor={`dose-ex-${dose.type}`}>
                              Exercise / description
                            </FieldLabel>
                            <input
                              id={`dose-ex-${dose.type}`}
                              type="text"
                              disabled={readOnly}
                              aria-label={`${dose.type} exercise`}
                              value={dose.exercise ?? ''}
                              onChange={(e) =>
                                patchDose(dose.type, { exercise: e.target.value || undefined })
                              }
                              placeholder="e.g. Bulgarian split squats"
                              className={`${assessmentInputCls} text-xs`}
                            />
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <FieldLabel htmlFor={`dose-sets-${dose.type}`}>Sets</FieldLabel>
                              <input
                                id={`dose-sets-${dose.type}`}
                                type="number"
                                min={1}
                                inputMode="numeric"
                                disabled={readOnly}
                                aria-label={`${dose.type} sets`}
                                value={dose.sets ?? ''}
                                onChange={(e) => {
                                  const raw = e.target.value.trim();
                                  const n = raw === '' ? undefined : Number(raw);
                                  patchDose(dose.type, {
                                    sets: n !== undefined && Number.isFinite(n) ? n : undefined,
                                  });
                                }}
                                placeholder="3"
                                className={`${assessmentInputCls} ${noSpinnerCls} font-num text-xs tabular-nums`}
                              />
                            </div>
                            <div>
                              <FieldLabel htmlFor={`dose-reps-${dose.type}`}>Reps</FieldLabel>
                              <input
                                id={`dose-reps-${dose.type}`}
                                type="number"
                                min={1}
                                inputMode="numeric"
                                disabled={readOnly}
                                aria-label={`${dose.type} reps`}
                                value={dose.reps ?? ''}
                                onChange={(e) => {
                                  const raw = e.target.value.trim();
                                  const n = raw === '' ? undefined : Number(raw);
                                  patchDose(dose.type, {
                                    reps: n !== undefined && Number.isFinite(n) ? n : undefined,
                                  });
                                }}
                                placeholder="10"
                                className={`${assessmentInputCls} ${noSpinnerCls} font-num text-xs tabular-nums`}
                              />
                            </div>
                          </div>

                          <div>
                            <FieldLabel htmlFor={`dose-load-${dose.type}`}>
                              Load / resistance
                            </FieldLabel>
                            <input
                              id={`dose-load-${dose.type}`}
                              type="text"
                              disabled={readOnly}
                              aria-label={`${dose.type} load`}
                              value={dose.load ?? ''}
                              onChange={(e) =>
                                patchDose(dose.type, { load: e.target.value || undefined })
                              }
                              placeholder="e.g. 5 kg dumbbells"
                              className={`${assessmentInputCls} text-xs`}
                            />
                          </div>

                          <div>
                            <FieldLabel>RPE / intensity</FieldLabel>
                            <SegmentedChoice
                              ariaLabel={`${dose.type} RPE`}
                              disabled={readOnly}
                              value={dose.rpe !== undefined ? String(dose.rpe) : undefined}
                              options={RPE_OPTIONS}
                              onChange={(v) =>
                                patchDose(dose.type, { rpe: v ? Number(v) : undefined })
                              }
                            />
                          </div>

                          <div className="tab:col-span-2">
                            <FieldLabel>Assistance level</FieldLabel>
                            <SegmentedChoice
                              ariaLabel={`${dose.type} assistance`}
                              disabled={readOnly}
                              value={dose.assistance}
                              options={ASSISTANCE_OPTIONS}
                              onChange={(assistance) => patchDose(dose.type, { assistance })}
                            />
                          </div>

                          <div>
                            <FieldLabel>Patient response</FieldLabel>
                            <SegmentedChoice
                              ariaLabel={`${dose.type} response`}
                              disabled={readOnly}
                              value={dose.response}
                              options={RESPONSE_OPTIONS}
                              onChange={(response) => patchDose(dose.type, { response })}
                            />
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Response to treatment (session-level) */}
      <div className="border-t border-[var(--border)]/60 pt-3">
        <FieldLabel>Response to treatment</FieldLabel>
        <SegmentedChoice
          ariaLabel="Response to treatment"
          disabled={readOnly}
          value={sessionResp}
          options={RESPONSE_OPTIONS}
          onChange={setSessionResponse}
        />
      </div>

      {/* "+ Load management" — opens automatically for post-op templates, never auto-fills */}
      <div className="space-y-2.5 border-t border-[var(--border)]/60 pt-3">
        {!readOnly && (
          <InlinePlusToggle
            open={loadOpen}
            label="Load management"
            count={loadCount}
            onToggle={() => setManualLoadOpen(!loadOpen)}
          />
        )}

        {loadOpen && (
          <div
            data-testid="load-management-panel"
            className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                Load management
              </span>
              {!readOnly && (
                <Button
                  type="button"
                  onClick={() => setShowAllLoadFields((v) => !v)}
                  className="text-xs font-medium text-[var(--teal)] hover:underline"
                >
                  {showAllLoadFields ? 'Fewer load fields' : '+ All load fields'}
                </Button>
              )}
            </div>

            {/* Lower-limb / general weight-bearing, ROM limit, brace */}
            <div className="grid grid-cols-1 gap-3 tab:grid-cols-2">
              <div>
                <FieldLabel>Weight-bearing status</FieldLabel>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Weight-bearing status">
                  {WB_OPTIONS.map((wb) => (
                    <ChipButton
                      key={wb}
                      selected={tx.loadManagement?.weightBearing === wb}
                      disabled={readOnly}
                      onClick={() =>
                        patchLoad({
                          weightBearing: tx.loadManagement?.weightBearing === wb ? undefined : wb,
                        })
                      }
                    >
                      {wb}
                    </ChipButton>
                  ))}
                </div>
              </div>

              <div>
                <FieldLabel htmlFor="lm-rom-limit">ROM limit</FieldLabel>
                <input
                  id="lm-rom-limit"
                  type="text"
                  disabled={readOnly}
                  value={tx.loadManagement?.romLimit ?? ''}
                  onChange={(e) => patchLoad({ romLimit: e.target.value || undefined })}
                  placeholder="e.g. 0–110° pain-free"
                  className={`${assessmentInputCls} text-xs`}
                />
              </div>

              <div>
                <FieldLabel htmlFor="lm-brace">Brace</FieldLabel>
                <input
                  id="lm-brace"
                  type="text"
                  disabled={readOnly}
                  value={tx.loadManagement?.brace ?? ''}
                  onChange={(e) => patchLoad({ brace: e.target.value || undefined })}
                  placeholder="e.g. hinged knee brace locked 0–90°"
                  className={`${assessmentInputCls} text-xs`}
                />
              </div>

              <div>
                <FieldLabel htmlFor="lm-restrictions">Restrictions</FieldLabel>
                <input
                  id="lm-restrictions"
                  type="text"
                  disabled={readOnly}
                  value={tx.loadManagement?.restrictions ?? ''}
                  onChange={(e) => patchLoad({ restrictions: e.target.value || undefined })}
                  placeholder="e.g. no lifting over 5 kg for 6 weeks"
                  className={`${assessmentInputCls} text-xs`}
                />
              </div>
            </div>

            {/* Upper-limb / shoulder load fields */}
            {(isShoulderCtx || hasShoulderData || showAllLoadFields) && (
              <div className="grid grid-cols-1 gap-3 border-t border-[var(--border)]/60 pt-3 tab:grid-cols-2">
                <div>
                  <FieldLabel>Sling / immobilizer</FieldLabel>
                  <SegmentedChoice
                    ariaLabel="Sling or immobilizer"
                    disabled={readOnly}
                    value={tx.loadManagement?.sling}
                    options={SLING_OPTIONS}
                    onChange={(sling) => patchLoad({ sling })}
                  />
                </div>

                <div>
                  <FieldLabel>Motion permission</FieldLabel>
                  <SegmentedChoice
                    ariaLabel="Motion permission"
                    disabled={readOnly}
                    value={tx.loadManagement?.motionPermission}
                    options={MOTION_PERMISSION_OPTIONS}
                    onChange={(motionPermission) => patchLoad({ motionPermission })}
                  />
                </div>

                <div className="tab:col-span-2">
                  <FieldLabel htmlFor="lm-lift-cap">Lifting / weight cap</FieldLabel>
                  <input
                    id="lm-lift-cap"
                    type="text"
                    disabled={readOnly}
                    value={tx.loadManagement?.liftCap ?? ''}
                    onChange={(e) => patchLoad({ liftCap: e.target.value || undefined })}
                    placeholder="e.g. No lifting > 1 kg, no pushed weight"
                    className={`${assessmentInputCls} text-xs`}
                  />
                </div>
              </div>
            )}

            {/* Tendon / load-monitoring fields */}
            {(isTendonCtx || hasTendonData || showAllLoadFields) && (
              <div className="grid grid-cols-1 gap-3 border-t border-[var(--border)]/60 pt-3 tab:grid-cols-2">
                <div>
                  <FieldLabel>Pain-monitoring ceiling</FieldLabel>
                  <SegmentedChoice
                    ariaLabel="Pain-monitoring ceiling"
                    disabled={readOnly}
                    value={tx.loadManagement?.painCeiling}
                    options={PAIN_CEILING_OPTIONS}
                    onChange={(painCeiling) => patchLoad({ painCeiling })}
                  />
                </div>

                <div>
                  <FieldLabel htmlFor="lm-volume-cap">Load / volume cap</FieldLabel>
                  <input
                    id="lm-volume-cap"
                    type="text"
                    disabled={readOnly}
                    value={tx.loadManagement?.volumeCap ?? ''}
                    onChange={(e) => patchLoad({ volumeCap: e.target.value || undefined })}
                    placeholder="e.g. Heavy slow 3×/wk; avoid plyos if next-day AM pain ↑"
                    className={`${assessmentInputCls} text-xs`}
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* "+ Notes" — shown once treatments are added (or on read-only notes with saved notes) */}
      {(!inlineWriteNotesOpen && (!readOnly || bottomNotesOpen)) && (
        <div className="space-y-2 border-t border-[var(--border)]/60 pt-3">
          {!readOnly && (
            <InlinePlusToggle
              open={bottomNotesOpen}
              label="Notes"
              count={tx.notes?.trim() ? 1 : 0}
              onToggle={() => setShowNotes((v) => !v)}
            />
          )}
          {bottomNotesOpen && (
            <div>
              <FieldLabel htmlFor="tx-notes">Treatment notes</FieldLabel>
              <textarea
                ref={notesRef}
                id="tx-notes"
                rows={2}
                disabled={readOnly}
                value={tx.notes ?? ''}
                onChange={(e) => setTreatmentNotes(e.target.value)}
                placeholder="e.g. Tolerated well; stairs less painful after taping"
                className={`${assessmentInputCls} field-sizing-content min-h-[3.25rem] max-h-36 resize-none overflow-y-auto`}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
