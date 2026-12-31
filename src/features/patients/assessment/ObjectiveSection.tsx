import { useEffect, useMemo, useState } from 'react';
import { useQuickFold } from './QuickView';
import { Button } from '@/components/Button';
import { linkChip } from '@/components/ui';
import { hintItems, type SchoolKey } from '@/domain/assessment/hints';
import { isLegacyMobilityGrade, mobilityTone } from '@/domain/assessment/jointMobilityScale';
import { BEIGHTON_KEY, isBeightonScore } from '@/domain/assessment/neuroScreen';
import type {
  AssessmentPayloadV14,
  GirthMeasurementV14,
  IncisionStatus,
  NamedFindingV14,
  ObjectiveV14,
  RegionKey,
  RomRowV14,
  StrengthRowV14,
  SweepTestGrade,
  SwellingIncisionV14,
} from '@/domain/assessment/payload';
import { orderByArea } from '@/domain/assessment/areaExamItems';
import { wastingOutsideComplaint } from '@/domain/assessment/objectiveFindings';
import { retestItems, retestKey, type RetestItem } from '@/domain/assessment/retest';
import { ExamAreaSelect } from './ExamAreaSelect';
import { ObjectiveRetestStrip } from './ObjectiveRetestStrip';
import { cleanAreas, neighbourRegions, regionsForAreas } from '@/domain/assessment/complaintAreas';
import type { ComplaintAreaKey } from '@/domain/assessment/payload';
import { complaintSideFor } from '@/domain/assessment/complaintSide';
import { alsoAssessChips } from '@/domain/assessment/regionNeighbours';
import { splitRegionPrefix } from '@/domain/assessment/regionPrefix';
import { regionLabel } from '@/domain/assessment/regions';
import { isRegionKey } from '@/domain/assessment/upcast';
import {
  assessmentInputCls,
  assessmentSelectCls,
  Block,
  ChipButton,
  FieldRow,
  InlinePlusToggle,
  revealChipSmCls,
  ScaleKeyButton,
  SegmentedChoice,
  useRevealFocus,
} from './AssessmentControls';
import { handleNumberEnterNav } from './AssessmentRefinements';
import { KALTENBORN_SCALE_KEY } from './scaleKeys';
import {
  ObjectiveFuncScreenCard,
  ObjectiveNeurodynamicsCard,
  ObjectiveNeuroScreenCard,
  ObjectiveSideScaleCard,
  ObjectiveSpecialTestsCard,
} from './ObjectiveAuxCards';
import {
  JOINT_MOBILITY_BY_REGION,
  JOINT_MOBILITY_GRADES,
  MUSCLE_LENGTH_BY_REGION,
  MUSCLE_LENGTH_GRADES,
  PIN_CAP,
  SECONDARY_REGION_OPTIONS,
} from './objectiveCatalogs';
import { LocatedFindings } from './LocatedFindings';
import { PostureRow } from './PostureRow';
import { applyCarry, carryItemsOf, examinedRegions, sideFromComplaint } from './locatedEntries';
import { useUndoRemove } from './AssessmentRefinements';
import { regionExam, withRegionExam, withoutRegionExam } from '@/domain/assessment/regionExam';
import { ObjectiveCarryStrip } from './ObjectiveCarryStrip';
import { ObjectiveRomCard } from './ObjectiveRomCard';
import { ObjectiveStrengthCard } from './ObjectiveStrengthCard';
import { BatteryBlock } from './BatteryBlock';
import { VitalsBodyBlock } from './VitalsBodyBlock';
import { weightsOf, type EpisodeNote } from '@/domain/sports/episode';
import { resolveBodyWeight } from '@/domain/sports/derive';
import { pastFlexionLimit, takesLimits, testsHeldAfterRepair } from '@/domain/sports/limits';
import { clinicToday } from '@/domain/clinicRegion';
import type { AthleteProfile } from '@/domain/athleteProfile';
import type { PacksPatient } from '@/domain/sports/packs';

const SCHOOLS_OFF: Record<SchoolKey, boolean> = {
  fm: false,
  vm: false,
  cst: false,
  nkt: false,
  dns: false,
};


function countNeuroScreenLevels(ns: ObjectiveV14['neuroScreen']): number {
  if (!ns) return 0;
  return (
    (ns.dermatomes ? Object.keys(ns.dermatomes as Record<string, unknown>).length : 0) +
    (ns.myotomes ? Object.keys(ns.myotomes as Record<string, unknown>).length : 0) +
    (ns.reflexes ? Object.keys(ns.reflexes as Record<string, unknown>).length : 0) +
    (ns.umn ? Object.keys(ns.umn).length : 0)
  );
}

function hasNeuroScreenData(ns: ObjectiveV14['neuroScreen']): boolean {
  return countNeuroScreenLevels(ns) > 0;
}

/**
 * Section 4 — Objective (v1.4).
 *
 * Faithful port of `clinical-note.html` (`sec-objective` after the 23 Nov prune):
 * - Observation & Palpation as two labelled finding rows (graded opens only its own grade;
 *   one-tap records on tap; scar mobility is the grade on Scarring; untouched stays absent)
 * - Range of motion & Strength / MMT (lean chip-to-row; region changes never delete rows)
 * - Special tests
 * - Expandable `+` blocks: Joint mobility, Muscle length, Functional screening,
 *   Neurodynamics, Neuro screen, Another region, Questionnaire placeholder
 * - ⭐ Pins (max 6), "Screened — no other deficits", Examination notes, and hint line.
 */

/** Hidden until P4 modules ship. */
const UNBUILT_HINTS: ReadonlySet<string> = new Set(['sports-profile', 'hf-facial', 'hf-vest']);

const SWEEP_GRADES: readonly { key: SweepTestGrade; label: string }[] = [
  { key: '0', label: '0' },
  { key: 'Trace', label: 'Trace' },
  { key: '1+', label: '1+' },
  { key: '2+', label: '2+' },
  { key: '3+', label: '3+' },
];

const INCISION_STATUSES: readonly IncisionStatus[] = [
  'Clean & dry',
  'Healing well',
  'Erythema / warmth',
  'Drainage / dehiscence',
  'Healed scar',
  'Adherent scar',
];

const GIRTH_PRESETS = ['Joint line', '10 cm above patella', 'Mid-calf', 'Ankle (figure-of-8)'] as const;

function hasSwellingData(sw: SwellingIncisionV14 | undefined): boolean {
  if (!sw) return false;
  return Boolean(
    (sw.girth?.length ?? 0) > 0 ||
      sw.sweepTest ||
      sw.incisionStatus ||
      (sw.incisionNote ?? '').trim()
  );
}

/**
 * Keeps the card's state as typed: a just-added (blank) girth row must stay so it can be filled in, and the incision note
 * keeps its spaces while the therapist types. Blank rows and padding are dropped where the data is read (print, counts).
 */
function cleanSwelling(sw: SwellingIncisionV14): SwellingIncisionV14 | undefined {
  const out: SwellingIncisionV14 = {
    ...(sw.girth?.length ? { girth: sw.girth } : {}),
    ...(sw.sweepTest ? { sweepTest: sw.sweepTest } : {}),
    ...(sw.incisionStatus ? { incisionStatus: sw.incisionStatus } : {}),
    ...(sw.incisionNote ? { incisionNote: sw.incisionNote } : {}),
  };
  return hasSwellingData(out) ? out : undefined;
}

export function ObjectiveSection({
  payload,
  onChange,
  readOnly,
  previous,
  previousDate,
  patient,
  episode,
  today,
  onSaveShankLength,
  shankSaveError,
}: {
  payload: AssessmentPayloadV14;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
  /** Sports battery (beta): the patient (for the sport pack), the episode's other completed notes, and this note's date. */
  patient?: (PacksPatient & { athleteProfile?: AthleteProfile | null }) | null;
  episode?: readonly EpisodeNote[];
  today?: string;
  /** Saves the shank length (cm) to the patient's athlete profile (Strength card, knee Quadriceps / Hamstrings). Omitted: the field is not offered. */
  onSaveShankLength?: (cm: number | undefined) => void;
  /** Message when the last shank-length save failed (shown under the field). */
  shankSaveError?: string | null;
  /** Latest earlier completed assessment (read-only reference for ROM & strength "last: …"). */
  previous?: AssessmentPayloadV14 | null;
  /** YYYY-MM-DD the previous assessment was saved, for the "From last assessment (dd/mm)" strip. */
  previousDate?: string | null;
}) {
  const primaryRegion = payload.chiefComplaint.anatomicalRegion || '';
  const complaintSide = payload.chiefComplaint.side;
  const sideFor = (reg: string | undefined) => complaintSideFor(payload.chiefComplaint, reg);
  const obj = payload.objective;
  const moreExams = useQuickFold(false);
  // Body weight for per-kg figures on the Strength card: typed in this note (Vitals & body), else the latest episode weight within
  // 30 days (same rule as the battery block); the shank length comes from the athlete profile.
  const noteWeightRaw =
    typeof payload.generalHealth?.weightKg === 'number' && payload.generalHealth.weightKg > 0
      ? payload.generalHealth.weightKg
      : undefined;
  const episodeWeights = useMemo(() => weightsOf([...(episode ?? [])]), [episode]);
  const pathway = payload.pathway;
  const resolvedWeight = resolveBodyWeight(today ?? clinicToday({}), noteWeightRaw, episodeWeights);
  const noteWeightKg = resolvedWeight.kg ?? undefined;
  const noteWeightFrom = resolvedWeight.source === 'recent' ? resolvedWeight.from : undefined;
  // A completed note shows what was recorded that day (its snapshot) only, never today's live profile.
  const athlete = readOnly ? payload.athleteSnapshot : patient?.athleteProfile;
  const shank =
    athlete && (readOnly || onSaveShankLength)
      ? { cm: athlete.shankLengthCm, onSave: onSaveShankLength ?? (() => {}), error: readOnly ? null : shankSaveError }
      : undefined;

  // "Re-test from last assessment": names added this session (the cards turn them into empty local rows).
  const [retestAdded, setRetestAdded] = useState<RetestItem[]>([]);
  const retestOffer = useMemo(
    () =>
      readOnly || payload.noteMode !== 'followup'
        ? []
        : retestItems(previous, obj).filter((i) => !retestAdded.some((a) => retestKey(a) === retestKey(i))),
    [readOnly, payload.noteMode, previous, obj, retestAdded]
  );
  const retestFor = (kind: RetestItem['kind']) => retestAdded.filter((i) => i.kind === kind);

  // Shared region preview when Chief Complaint region is unset (never mutates Chief Complaint)
  const [previewRegion, setPreviewRegion] = useState<string>('');
  const effectiveRegion = primaryRegion || previewRegion;

  // Pin cap / validation message
  const [pinWarning, setPinWarning] = useState<string>('');

  // Expandable optional cards (auto-open if payload already contains data)
  const { reveal, isHighlighted } = useRevealFocus();
  const [openJointMob, setOpenJointMob] = useState(() => Boolean(obj.jointMobility?.length));
  const [openMuscleLen, setOpenMuscleLen] = useState(() => Boolean(obj.muscleLength?.length));
  const [openFuncScreen, setOpenFuncScreen] = useState(() => Boolean(obj.functionalScreen?.length));
  const [openNeurodyn, setOpenNeurodyn] = useState(() => Boolean(obj.neurodynamics?.length));
  const [openNeuroScreen, setOpenNeuroScreen] = useState(() => hasNeuroScreenData(obj.neuroScreen));
  const [openBeighton, setOpenBeighton] = useState(() => isBeightonScore(obj.beighton));
  const [openSwelling, setOpenSwelling] = useState(() => hasSwellingData(obj.swellingIncision));
  const [openAnotherRegion, setOpenAnotherRegion] = useState(false);
  // The Battery's "from the X card" lines: open the card if it is collapsible, then scroll to it.
  const jumpToCard = (cardTestId: string) => {
    if (cardTestId === 'objective-block-swelling') setOpenSwelling(true);
    reveal(cardTestId);
  };

  // Secondary assessed regions (e.g. ['Hip'])
  const effectiveRegionKey: RegionKey | '' = isRegionKey(effectiveRegion) ? effectiveRegion : '';
  const [secondaryRegions, setSecondaryRegions] = useState<RegionKey[]>(() => {
    const found = new Set<RegionKey>();
    const extract = (label: string) => {
      const { region } = splitRegionPrefix(label);
      if (region && SECONDARY_REGION_OPTIONS.includes(region)) found.add(region);
    };
    obj.rom?.forEach((r) => extract(r.movement));
    obj.strength?.forEach((r) => extract(r.muscle));
    obj.specialTests?.forEach((r) => extract(r.test));
    return [...found];
  });
  // The complaint's other areas open their own regions (e.g. Neck + Shoulder → Cervical Spine too); never the
  // radiation destinations. Re-run only when the areas change, so a region closed by hand stays closed.
  // Areas picked here for another exam region (not stored): they join the complaint's areas for item ordering.
  const [extraAreas, setExtraAreas] = useState<ComplaintAreaKey[]>([]);
  const complaintAreas = [...cleanAreas(payload.chiefComplaint.complaintAreas), ...extraAreas];
  const areaRegionsKey = regionsForAreas(complaintAreas).join('|');
  useEffect(() => {
    const extra = areaRegionsKey
      ? (areaRegionsKey.split('|') as RegionKey[]).filter((r) => r !== effectiveRegionKey)
      : [];
    setSecondaryRegions((prev) => {
      // "Make main" can turn an open extra region into the main one: it must not show twice.
      const kept = prev.filter((r) => r !== effectiveRegionKey);
      const add = extra.filter((r) => !kept.includes(r));
      return add.length || kept.length !== prev.length ? [...kept, ...add] : prev;
    });
  }, [areaRegionsKey, effectiveRegionKey]);
  const [activeRegion, setActiveRegion] = useState<RegionKey | ''>(effectiveRegionKey);
  useEffect(() => {
    setActiveRegion(effectiveRegionKey);
  }, [effectiveRegionKey]);
  const resolvedActiveRegion: RegionKey | '' =
    activeRegion && (activeRegion === effectiveRegionKey || secondaryRegions.includes(activeRegion))
      ? activeRegion
      : effectiveRegionKey;

  const [dismissedHints, setDismissedHints] = useState<Set<string>>(() => new Set());
  const visibleHints = useMemo(
    () =>
      hintItems(payload, SCHOOLS_OFF)
        .filter((item) => !UNBUILT_HINTS.has(item.key) && !dismissedHints.has(item.key))
        .slice(0, 3),
    [payload, dismissedHints]
  );
  const wasting = useMemo(() => wastingOutsideComplaint(payload), [payload]);
  // Re-assessment: last visit's findings, offered until this note has any of its own (observation, palpation, posture).
  const carryOffer = useMemo(() => {
    if (readOnly || payload.noteMode !== 'followup') return [];
    if (obj.observation?.length || obj.palpation?.length || obj.posture) return [];
    return carryItemsOf(previous?.objective);
  }, [readOnly, payload.noteMode, previous, obj.observation, obj.palpation, obj.posture]);
  const pinnedIds = payload.pinnedFindingIds ?? [];
  const notifyRemove = useUndoRemove();
  // Joint mobility / muscle length rows that left with their region (those cards keep a row on screen otherwise).
  const [removedScaleNames, setRemovedScaleNames] = useState<readonly string[]>([]);

  // C6: Smart "Also assess:" strip (secondary complaints -> past surgery/injury -> kinetic-chain neighbours; max 3)
  const alsoChips = useMemo(() => {
    const primary: RegionKey | '' = isRegionKey(effectiveRegion) ? effectiveRegion : '';
    const secondary = (payload.chiefComplaint.secondaryComplaints ?? [])
      .map((c) => c.region)
      .filter((r): r is RegionKey => isRegionKey(r));
    const past = [
      ...(payload.history.surgeries ?? []).map((r) => ({
        region: r.region,
        kind: 'surgery' as const,
      })),
      ...(payload.history.traumas ?? []).map((r) => ({
        region: r.region,
        kind: 'injury' as const,
      })),
      // Past pain episodes only while still ongoing (a resolved one is history, not a region to examine).
      ...(payload.history.previousPainHistory ?? [])
        .filter((r) => typeof r.status === 'string' && r.status.startsWith('Ongoing'))
        .map((r) => ({
          region: typeof r.region === 'string' ? r.region : undefined,
          kind: 'pain' as const,
        })),
    ].filter((r): r is { region: RegionKey; kind: 'surgery' | 'injury' | 'pain' } =>
      isRegionKey(r.region)
    );
    const areas = cleanAreas(payload.chiefComplaint.complaintAreas);
    return alsoAssessChips({
      primary,
      secondary,
      past,
      examined: secondaryRegions,
      neighbours: areas.length
        ? neighbourRegions(areas, [...(primary ? [primary] : []), ...secondaryRegions])
        : undefined,
    });
  }, [
    effectiveRegion,
    payload.chiefComplaint.complaintAreas,
    payload.chiefComplaint.secondaryComplaints,
    payload.history.surgeries,
    payload.history.traumas,
    payload.history.previousPainHistory,
    secondaryRegions,
  ]);

  function patchObjective(updater: (cur: ObjectiveV14) => ObjectiveV14) {
    onChange((prev) => {
      const nextObj = updater({ ...prev.objective });
      // Clean empty arrays/keys so untouched stays absent
      if (nextObj.observation && nextObj.observation.length === 0) delete nextObj.observation;
      if (nextObj.palpation && nextObj.palpation.length === 0) delete nextObj.palpation;
      if (nextObj.rom && nextObj.rom.length === 0) delete nextObj.rom;
      if (nextObj.strength && nextObj.strength.length === 0) delete nextObj.strength;
      if (nextObj.specialTests && nextObj.specialTests.length === 0) delete nextObj.specialTests;
      if (nextObj.jointMobility && nextObj.jointMobility.length === 0) delete nextObj.jointMobility;
      if (nextObj.muscleLength && nextObj.muscleLength.length === 0) delete nextObj.muscleLength;
      if (nextObj.functionalScreen && nextObj.functionalScreen.length === 0) {
        delete nextObj.functionalScreen;
      }
      if (nextObj.neurodynamics && nextObj.neurodynamics.length === 0) delete nextObj.neurodynamics;
      if (nextObj.neuroScreen && !hasNeuroScreenData(nextObj.neuroScreen)) {
        delete nextObj.neuroScreen;
      }
      if (!isBeightonScore(nextObj.beighton)) {
        delete nextObj.beighton;
      }
      return { ...prev, objective: nextObj };
    });
  }

  const headFaceProblems = payload.chiefComplaint.headFaceProblems;
  /* ---- Pin toggle (cap = 6) ---- */
  function handleTogglePin(pinId: string, hasName: boolean) {
    if (pinnedIds.includes(pinId)) {
      setPinWarning('');
      onChange((prev) => {
        const next = (prev.pinnedFindingIds ?? []).filter((id) => id !== pinId);
        if (next.length === 0) {
          const copy = { ...prev };
          delete copy.pinnedFindingIds;
          return copy;
        }
        return { ...prev, pinnedFindingIds: next };
      });
      return;
    }
    if (!hasName) {
      setPinWarning('Name the finding before pinning it');
      return;
    }
    if (pinnedIds.length >= PIN_CAP) {
      setPinWarning(`Max ${PIN_CAP} pins — unpin one first`);
      return;
    }
    setPinWarning('');
    onChange((prev) => ({
      ...prev,
      pinnedFindingIds: [...(prev.pinnedFindingIds ?? []), pinId],
    }));
  }

  /* ---- Secondary region helpers ---- */
  function addSecondaryRegion(reg: RegionKey) {
    if (reg === effectiveRegionKey || secondaryRegions.includes(reg)) return;
    setSecondaryRegions((prev) => [...prev, reg]);
  }

  /** Takes the region and everything recorded under it out together; Undo brings all of it back where it was. */
  function removeSecondaryRegion(reg: RegionKey) {
    const main = effectiveRegionKey;
    const exam = regionExam(
      payload,
      reg,
      new Set([...(JOINT_MOBILITY_BY_REGION[main] ?? []), ...(MUSCLE_LENGTH_BY_REGION[main] ?? [])])
    );
    const at = secondaryRegions.indexOf(reg);
    const wasActive = activeRegion === reg;
    setSecondaryRegions((prev) => prev.filter((r) => r !== reg));
    setActiveRegion((cur) => (cur === reg ? main : cur));
    setRemovedScaleNames(exam.scaleNames);
    onChange((prev) => withoutRegionExam(prev, exam));
    notifyRemove(
      `${regionLabel(reg)}${exam.count ? ` and its ${exam.count === 1 ? 'finding' : `${exam.count} findings`}` : ''}`,
      () => {
        setRemovedScaleNames([]);
        setSecondaryRegions((prev) => {
          if (prev.includes(reg)) return prev;
          const next = [...prev];
          next.splice(Math.min(at, next.length), 0, reg);
          return next;
        });
        if (wasActive) setActiveRegion(reg);
        onChange((prev) => withRegionExam(prev, exam, PIN_CAP));
      }
    );
  }

  const screened = Boolean(payload.statements?.screenedNoOtherDeficits);

  const notesRow = (
        <FieldRow label="Examination notes" htmlFor="objective-notes">
          <textarea
            id="objective-notes"
            rows={2}
            disabled={readOnly}
            placeholder="e.g. Patient guarded on right knee flexion."
            value={payload.notes?.objective ?? ''}
            onChange={(e) => {
              const val = e.target.value;
              onChange((prev) => {
                const nextNotes = { ...(prev.notes ?? {}) };
                if (val.trim()) nextNotes.objective = val;
                else delete nextNotes.objective;
                if (Object.keys(nextNotes).length === 0) {
                  const copy = { ...prev };
                  delete copy.notes;
                  return copy;
                }
                return { ...prev, notes: nextNotes };
              });
            }}
            className={`${assessmentInputCls} max-w-[75ch]`}
          />
        </FieldRow>
  );

  const mlRegion: string = resolvedActiveRegion || effectiveRegion;

  return (
    <div onKeyDown={handleNumberEnterNav}>
      <VitalsBodyBlock payload={payload} onChange={onChange} readOnly={readOnly} patient={patient} previous={previous} today={today} />
      <BatteryBlock payload={payload} onChange={onChange} readOnly={readOnly} patient={patient} episode={episode} today={today} onJumpToCard={jumpToCard} />

      {/* Shared region preview when Chief complaint region is unset (plain, no box) */}
      {!primaryRegion && (
        <div className="flex flex-col gap-1.5 pb-2">
          <div className="text-xs text-[var(--muted)]">
            No region selected in Chief complaint yet — pick one below to preview suggested exam
            items (does not change Chief complaint):
          </div>
          <div className="max-w-xs">
            <ExamAreaSelect
              ariaLabel="Preview area"
              region={previewRegion as RegionKey | ''}
              disabled={readOnly}
              className={`${assessmentSelectCls} !py-1 !text-xs`}
              onPick={(pick) => {
                setPreviewRegion(pick?.region ?? '');
                setExtraAreas(pick ? [pick.area] : []);
              }}
            />
          </div>
        </div>
      )}

      {/* Pin summary / cap warning (plain status line, no box) */}
      {(pinnedIds.length > 0 || pinWarning) && (
        <div
          role={pinWarning ? 'alert' : 'status'}
          data-testid="pin-summary"
          className={`border-l-2 py-0.5 pl-2.5 pb-2 text-xs font-medium ${
            pinWarning
              ? 'border-[var(--amber)] text-[var(--amber-strong)]'
              : 'border-[var(--teal)] text-[var(--teal-strong)]'
          }`}
        >
          {pinWarning ||
            `★ ${pinnedIds.length} pinned for follow-up (max ${PIN_CAP}) — re-measured at every visit`}
        </div>
      )}

      {/* C6: "Also assess:" strip at the top — max 3 smart chips (secondary, past injury/surgery, neighbours); hidden when empty */}
      {!readOnly && alsoChips.length > 0 && (
        <div
          data-testid="objective-also-assess"
          className="flex flex-wrap items-center gap-1.5 pb-2.5"
        >
          <span className="text-xs font-semibold text-[var(--muted)]">Also assess:</span>
          {alsoChips.map((chip) => {
            const reasonText =
              chip.reason === 'secondary'
                ? 'secondary'
                : chip.reason === 'surgery'
                  ? 'past surgery'
                  : chip.reason === 'injury'
                    ? 'past injury'
                    : chip.reason === 'pain'
                      ? 'ongoing past pain'
                      : 'neighbour';
            return (
              <Button
                key={chip.region}
                type="button"
                onClick={() => {
                  addSecondaryRegion(chip.region);
                  setActiveRegion(chip.region);
                  reveal('objective-block-rom');
                }}
                className={revealChipSmCls}
              >
                + {regionLabel(chip.region)} · {reasonText}
              </Button>
            );
          })}
        </div>
      )}

      {/* Block 1: Observation & palpation */}
      <Block title="Observation & palpation" testId="objective-block-observation">
        <ObjectiveCarryStrip
          items={carryOffer}
          previousDate={previousDate}
          onKeep={(picked) => patchObjective((cur) => applyCarry(cur, previous?.objective, picked))}
        />
        <FieldRow label="Observation">
          <LocatedFindings
            list="observation"
            obj={obj}
            readOnly={readOnly}
            patch={patchObjective}
            regions={examinedRegions(effectiveRegionKey, secondaryRegions)}
            defaultRegion={resolvedActiveRegion}
            defaultSide={sideFromComplaint(sideFor(resolvedActiveRegion))}
            complaintAreas={complaintAreas}
            headFaceProblems={headFaceProblems}
            onMeasureGirth={() => {
              if (!openSwelling) reveal('objective-block-swelling');
              setOpenSwelling(true);
            }}
            extraChips={
              <>
                <ChipButton
                  selected={openSwelling}
                  disabled={readOnly}
                  ariaLabel="Incision / girth"
                  onClick={() => {
                    if (!openSwelling) reveal('objective-block-swelling');
                    setOpenSwelling((v) => !v);
                  }}
                >
                  Incision / girth…
                </ChipButton>
                {/* Knee: the sweep-test effusion grade lives in the same swelling block; this chip opens it directly. */}
                {examinedRegions(effectiveRegionKey, secondaryRegions).includes('Knee') && (
                  <ChipButton
                    selected={openSwelling}
                    disabled={readOnly}
                    ariaLabel="Effusion (sweep test)"
                    onClick={() => {
                      if (!openSwelling) reveal('objective-block-swelling');
                      setOpenSwelling(true);
                    }}
                  >
                    Effusion (sweep)…
                  </ChipButton>
                )}
              </>
            }
          >
            {wasting.length > 0 && (
              <p data-testid="wasting-neuro-hint" className="text-label text-[var(--amber-strong)]">
                Wasting outside the complaint region.{' '}
                <Button
                  type="button"
                  onClick={() => {
                    if (!openNeuroScreen) reveal('objective-block-neuro-screen');
                    setOpenNeuroScreen(true);
                  }}
                  className="font-semibold underline"
                >
                  Open neuro screen
                </Button>
              </p>
            )}
          </LocatedFindings>
        </FieldRow>

        <FieldRow label="Palpation">
          <LocatedFindings
            list="palpation"
            obj={obj}
            readOnly={readOnly}
            patch={patchObjective}
            regions={examinedRegions(effectiveRegionKey, secondaryRegions)}
            defaultRegion={resolvedActiveRegion}
            defaultSide={sideFromComplaint(sideFor(resolvedActiveRegion))}
            complaintAreas={complaintAreas}
            headFaceProblems={headFaceProblems}
          />
        </FieldRow>

        <FieldRow label="Posture">
          <PostureRow
            obj={obj}
            readOnly={readOnly}
            patch={patchObjective}
            region={effectiveRegion ?? ''}
            defaultSide={sideFromComplaint(sideFor(resolvedActiveRegion))}
          />
        </FieldRow>
      </Block>

      {!readOnly && (
        <ObjectiveRetestStrip
          items={retestOffer}
          previousDate={previousDate}
          onAdd={(added) => setRetestAdded((cur) => [...cur, ...added])}
        />
      )}

      {/* Which region new rows go to: sits right above the cards it controls (only when another region is examined). */}
      {secondaryRegions.length > 0 && (
        <div
          role="group"
          aria-label="Entering findings for"
          data-testid="objective-entering-region"
          className="flex flex-wrap items-center gap-1.5 pb-1"
        >
          <span className="text-xs font-semibold text-[var(--muted)]">Entering findings for:</span>
          {effectiveRegionKey && (
            <ChipButton
              selected={resolvedActiveRegion === effectiveRegionKey}
              disabled={readOnly}
              onClick={() => setActiveRegion(effectiveRegionKey)}
            >
              {regionLabel(effectiveRegionKey)}
            </ChipButton>
          )}
          {secondaryRegions.map((secReg) => (
            <ChipButton
              key={secReg}
              selected={resolvedActiveRegion === secReg}
              disabled={readOnly}
              onClick={() => setActiveRegion(secReg)}
            >
              {regionLabel(secReg)}
            </ChipButton>
          ))}
        </div>
      )}

      {/* Block 2: Range of motion */}
      <ObjectiveRomCard
        region={effectiveRegion}
        primaryRegion={effectiveRegionKey}
        activeRegion={resolvedActiveRegion}
        secondaryRegions={secondaryRegions}
        complaintSide={complaintSide}
        sideFor={sideFor}
        rows={obj.rom ?? []}
        previousRom={previous?.objective.rom}
        retest={retestFor('rom')}
        onChangeRows={(next: RomRowV14[]) => patchObjective((cur) => ({ ...cur, rom: next }))}
        pinnedIds={pinnedIds}
        onTogglePin={handleTogglePin}
        readOnly={readOnly}
        highlighted={isHighlighted('objective-block-rom')}
        pastFlexionLimit={(side, angle) => (pathway && takesLimits(pathway) && side === pathway.side ? pastFlexionLimit(pathway, angle, today ?? clinicToday({})) : null)}
      />

      {/* Muscle length sits under range: same region, own list, own line in the note. */}
      {(!readOnly || openMuscleLen) && (
        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] py-3">
          <InlinePlusToggle
            open={openMuscleLen}
            label="Muscle length"
            count={obj.muscleLength?.length ?? 0}
            onToggle={() => {
              if (!openMuscleLen) reveal('objective-block-muscle-length');
              setOpenMuscleLen((v) => !v);
            }}
            disabled={readOnly}
          />
          {!openMuscleLen && mlRegion && <span className="text-xs text-[var(--muted)]">for the {regionLabel(mlRegion as RegionKey).toLowerCase()}: {(MUSCLE_LENGTH_BY_REGION[mlRegion] ?? []).length} muscles, or type your own</span>}
        </div>
      )}
      {openMuscleLen && (
        <ObjectiveSideScaleCard
          heading="Muscle length"
          hint="Rating, measure, or both. Kept apart from joint range."
          notePlaceholder="e.g. 35°, hip at 90°"
          addLabel="Add a muscle"
          region={mlRegion}
          complaintSide={complaintSide}
          sideFor={sideFor}
          suggestions={
            mlRegion
              ? orderByArea(
                  MUSCLE_LENGTH_BY_REGION[mlRegion] ?? [],
                  mlRegion,
                  complaintAreas,
                  headFaceProblems,
                  (obj.muscleLength ?? []).map((r) => r.name)
                )
              : []
          }
          grades={MUSCLE_LENGTH_GRADES}
          rows={obj.muscleLength ?? []}
          removedNames={removedScaleNames}
          onChangeRows={(next: NamedFindingV14[]) =>
            patchObjective((cur) => ({ ...cur, muscleLength: next }))
          }
          readOnly={readOnly}
          placeholder="Muscle…"
          highlighted={isHighlighted('objective-block-muscle-length')}
        />
      )}

      {/* Block 3: Strength / MMT */}
      <ObjectiveStrengthCard
        region={effectiveRegion}
        primaryRegion={effectiveRegionKey}
        activeRegion={resolvedActiveRegion}
        secondaryRegions={secondaryRegions}
        complaintSide={complaintSide}
        sideFor={sideFor}
        rows={obj.strength ?? []}
        previousStrength={previous?.objective.strength}
        retest={retestFor('strength')}
        onChangeRows={(next: StrengthRowV14[]) =>
          patchObjective((cur) => ({ ...cur, strength: next }))
        }
        pinnedIds={pinnedIds}
        onTogglePin={handleTogglePin}
        readOnly={readOnly}
        bodyWeightKg={noteWeightKg}
        bodyWeightFrom={noteWeightFrom}
        shank={shank}
      />

      {/* Block 4: Special tests */}
      <ObjectiveSpecialTestsCard
        region={effectiveRegion}
        primaryRegion={effectiveRegionKey}
        activeRegion={resolvedActiveRegion}
        secondaryRegions={secondaryRegions}
        complaintSide={complaintSide}
        sideFor={sideFor}
        rows={obj.specialTests ?? []}
        retest={retestFor('test')}
        problems={headFaceProblems}
        onChangeRows={(next) => patchObjective((cur) => ({ ...cur, specialTests: next }))}
        readOnly={readOnly}
        complaintAreas={complaintAreas}
        heldTests={(tests) => testsHeldAfterRepair(pathway, tests, today ?? clinicToday({}))}
      />

      {/* Optional exam Blocks opened from More — always placed BEFORE More */}
      {openJointMob && (
        <ObjectiveSideScaleCard
          heading="Joint mobility"
          hint="Kaltenborn 0–6, local accessory motion"
          addLabel="Add a joint"
          region={effectiveRegion}
          complaintSide={complaintSide}
          sideFor={sideFor}
          suggestions={
            effectiveRegion
              ? orderByArea(
                  JOINT_MOBILITY_BY_REGION[effectiveRegion] ?? [],
                  effectiveRegion,
                  complaintAreas,
                  headFaceProblems,
                  (obj.jointMobility ?? []).map((r) => r.name)
                )
              : []
          }
          grades={JOINT_MOBILITY_GRADES}
          rows={obj.jointMobility ?? []}
          removedNames={removedScaleNames}
          onChangeRows={(next: NamedFindingV14[]) =>
            patchObjective((cur) => ({ ...cur, jointMobility: next }))
          }
          readOnly={readOnly}
          placeholder="Joint…"
          highlighted={isHighlighted('objective-block-joint-mobility')}
          scaleKey={{ title: 'Kaltenborn joint mobility (0–6)', rows: KALTENBORN_SCALE_KEY }}
          legacyGradeCheck={isLegacyMobilityGrade}
          gradeTone={mobilityTone}
        />
      )}

      {openFuncScreen && (
        <ObjectiveFuncScreenCard
          region={effectiveRegion}
          rows={obj.functionalScreen ?? []}
          onChangeRows={(next: NamedFindingV14[]) =>
            patchObjective((cur) => ({ ...cur, functionalScreen: next }))
          }
          pinnedIds={pinnedIds}
          onTogglePin={handleTogglePin}
          readOnly={readOnly}
          highlighted={isHighlighted('objective-block-functional-screening')}
        />
      )}

      {openNeurodyn && (
        <ObjectiveNeurodynamicsCard
          region={effectiveRegion}
          rows={obj.neurodynamics ?? []}
          onChangeRows={(next: NamedFindingV14[]) =>
            patchObjective((cur) => ({ ...cur, neurodynamics: next }))
          }
          readOnly={readOnly}
          highlighted={isHighlighted('objective-block-neurodynamics')}
        />
      )}

      {openNeuroScreen && (
        <ObjectiveNeuroScreenCard
          region={effectiveRegion}
          neuroScreen={obj.neuroScreen}
          onChangeNeuroScreen={(next) => patchObjective((cur) => ({ ...cur, neuroScreen: next }))}
          readOnly={readOnly}
          highlighted={isHighlighted('objective-block-neuro-screen')}
        />
      )}

      {openBeighton && (
        <Block
          title="Generalised hypermobility"
          testId="objective-block-beighton"
          highlighted={isHighlighted('objective-block-beighton')}
        >
          <p className="pb-1 text-hint text-[var(--muted)]">
            Beighton score 0–9 (whole-body constitutional trait — separate from focal joint
            mobility)
          </p>
          <FieldRow
            label={
              <span className="inline-flex items-center gap-0.5">
                <span>Beighton score</span>
                <ScaleKeyButton title="Beighton score (0–9)" rows={BEIGHTON_KEY} />
              </span>
            }
          >
            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Beighton score 0–9"
                className="inline-flex overflow-hidden rounded-md border border-[var(--border)] bg-[var(--surface)]"
              >
                {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((score, idx) => {
                  const selected = obj.beighton === score;
                  return (
                    <Button
                      key={score}
                      type="button"
                      disabled={readOnly}
                      aria-pressed={selected}
                      onClick={() =>
                        patchObjective((cur) => {
                          const next = { ...cur };
                          if (cur.beighton === score) delete next.beighton;
                          else next.beighton = score;
                          return next;
                        })
                      }
                      className={`font-num min-h-8 px-2.5 py-1 text-xs font-medium tabular-nums tab:min-h-0 tab:px-2 tab:py-0.5 ${
                        idx > 0 ? 'border-l border-[var(--border)]' : ''
                      } ${
                        selected
                          ? 'bg-[var(--teal-mid)] font-semibold text-white'
                          : 'text-[var(--muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {score}
                    </Button>
                  );
                })}
              </div>
              {isBeightonScore(obj.beighton) && (
                <span
                  data-testid="beighton-score-readout"
                  className="font-num text-xs font-semibold tabular-nums text-[var(--ink)]"
                >
                  {obj.beighton}/9
                </span>
              )}
            </div>
          </FieldRow>
        </Block>
      )}

      {openSwelling && (() => {
        const sw = obj.swellingIncision ?? {};
        const girthRows = sw.girth ?? [];
        const updateSwelling = (patch: Partial<SwellingIncisionV14>) =>
          patchObjective((cur) => {
            const nextSw = cleanSwelling({ ...(cur.swellingIncision ?? {}), ...patch });
            const next = { ...cur };
            if (nextSw) next.swellingIncision = nextSw;
            else delete next.swellingIncision;
            return next;
          });
        const updateGirthAt = (idx: number, patch: Partial<GirthMeasurementV14>) => {
          const next = girthRows.map((row, i) => (i === idx ? { ...row, ...patch } : row));
          updateSwelling({ girth: next });
        };
        const addGirthRow = (preset?: string) => {
          const isFig8 = preset?.toLowerCase().includes('figure-of-8');
          const level = preset ? preset.replace(/\s*\(figure-of-8\)/i, '') : '';
          updateSwelling({
            girth: [
              ...girthRows,
              { level, method: isFig8 ? 'figure-of-8' : 'circumference' },
            ],
          });
        };
        const parseCm = (raw: string): number | undefined => {
          const t = raw.trim();
          if (!t) return undefined;
          const n = Number(t);
          return Number.isFinite(n) && n >= 0 ? Math.round(n * 10) / 10 : undefined;
        };
        return (
          <Block
            title="Swelling / girth & incision"
            testId="objective-block-swelling"
            highlighted={isHighlighted('objective-block-swelling')}
          >
            <FieldRow label="Girth (cm)">
              <div className="space-y-2">
                {girthRows.map((row, idx) => {
                  const diff =
                    typeof row.left === 'number' && typeof row.right === 'number'
                      ? Math.round((row.right - row.left) * 10) / 10
                      : undefined;
                  return (
                    <div
                      key={idx}
                      data-testid="swelling-girth-row"
                      className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--paper)]/50 px-2.5 py-2 text-xs"
                    >
                      <input
                        type="text"
                        aria-label={`Girth level ${idx + 1}`}
                        disabled={readOnly}
                        value={row.level}
                        onChange={(e) => updateGirthAt(idx, { level: e.target.value })}
                        placeholder="Level (e.g. Joint line)"
                        className={`${assessmentInputCls} min-w-[10rem] flex-1 !py-1 text-xs`}
                      />
                      <SegmentedChoice
                        ariaLabel={`Girth method ${idx + 1}`}
                        disabled={readOnly}
                        value={row.method ?? 'circumference'}
                        options={[
                          { key: 'circumference' as const, label: 'Circ.' },
                          { key: 'figure-of-8' as const, label: 'Fig-of-8' },
                        ]}
                        onChange={(method) =>
                          method && updateGirthAt(idx, { method })
                        }
                      />
                      <label className="inline-flex items-center gap-1 text-[var(--muted)]">
                        <span>L</span>
                        <input
                          type="number"
                          step="0.5"
                          min={0}
                          aria-label={`Girth L ${idx + 1}`}
                          disabled={readOnly}
                          value={row.left ?? ''}
                          onChange={(e) => updateGirthAt(idx, { left: parseCm(e.target.value) })}
                          className="font-num w-16 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs tabular-nums text-[var(--ink)] [appearance:textfield]"
                        />
                      </label>
                      <label className="inline-flex items-center gap-1 text-[var(--muted)]">
                        <span>R</span>
                        <input
                          type="number"
                          step="0.5"
                          min={0}
                          aria-label={`Girth R ${idx + 1}`}
                          disabled={readOnly}
                          value={row.right ?? ''}
                          onChange={(e) => updateGirthAt(idx, { right: parseCm(e.target.value) })}
                          className="font-num w-16 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs tabular-nums text-[var(--ink)] [appearance:textfield]"
                        />
                      </label>
                      {diff !== undefined && diff !== 0 && (
                        <span className="font-num text-xs font-semibold tabular-nums text-[var(--amber-strong)]">
                          {diff > 0 ? `+${diff} cm R` : `+${Math.abs(diff)} cm L`}
                        </span>
                      )}
                      {!readOnly && (
                        <Button
                          type="button"
                          aria-label={`Remove girth row ${idx + 1}`}
                          onClick={() =>
                            updateSwelling({ girth: girthRows.filter((_, i) => i !== idx) })
                          }
                          className="text-[var(--muted)] hover:text-[var(--rust)]"
                        >
                          ×
                        </Button>
                      )}
                    </div>
                  );
                })}
                {!readOnly && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {GIRTH_PRESETS.map((preset) => (
                      <Button
                        key={preset}
                        type="button"
                        onClick={() => addGirthRow(preset)}
                        className={revealChipSmCls}
                      >
                        + {preset}
                      </Button>
                    ))}
                    <Button
                      type="button"
                      onClick={() => addGirthRow()}
                      className={revealChipSmCls}
                    >
                      + Custom level
                    </Button>
                  </div>
                )}
              </div>
            </FieldRow>

            <FieldRow label="Effusion (sweep test)">
              <SegmentedChoice
                ariaLabel="Sweep test effusion grade"
                disabled={readOnly}
                value={sw.sweepTest}
                options={SWEEP_GRADES}
                onChange={(sweepTest) => updateSwelling({ sweepTest })}
              />
            </FieldRow>

            <FieldRow label="Incision / scar">
              <div className="space-y-2">
                <div className="flex flex-wrap gap-1.5">
                  {INCISION_STATUSES.map((st) => (
                    <ChipButton
                      key={st}
                      tone={
                        st === 'Erythema / warmth' || st === 'Drainage / dehiscence'
                          ? 'concern'
                          : st === 'Clean & dry' || st === 'Healing well' || st === 'Healed scar'
                            ? 'clear'
                            : undefined
                      }
                      selected={sw.incisionStatus === st}
                      disabled={readOnly}
                      onClick={() =>
                        updateSwelling({
                          incisionStatus: sw.incisionStatus === st ? undefined : st,
                        })
                      }
                    >
                      {st}
                    </ChipButton>
                  ))}
                </div>
                <input
                  type="text"
                  aria-label="Incision or scar note"
                  disabled={readOnly}
                  value={sw.incisionNote ?? ''}
                  onChange={(e) => updateSwelling({ incisionNote: e.target.value })}
                  placeholder="Optional incision / scar note (e.g. staples intact, mild medial warmth)"
                  className={`${assessmentInputCls} max-w-[60ch] text-xs`}
                />
              </div>
            </FieldRow>
          </Block>
        );
      })()}

      {(openAnotherRegion || secondaryRegions.length > 0) && (
        <Block
          title="Examined regions"
          testId="objective-block-another-region"
          highlighted={isHighlighted('objective-block-another-region')}
        >
          <p className="pb-1 text-hint text-[var(--muted)]">
            ROM, Strength &amp; Special tests share one card each — pick the region above them
          </p>
          <div>
            <FieldRow label="Regions">
              <div className="flex flex-wrap items-center gap-1.5">
                {effectiveRegionKey && (
                  <span className="inline-flex min-h-7 items-center rounded-full border border-[var(--border)] bg-[var(--paper)] px-2.5 py-0.5 text-xs font-medium text-[var(--ink)]">
                    {regionLabel(effectiveRegionKey)} · main
                  </span>
                )}
                {secondaryRegions.map((secReg) => (
                  <span
                    key={secReg}
                    className="inline-flex min-h-7 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-0.5 text-xs font-medium text-[var(--ink)]"
                  >
                    <span>{regionLabel(secReg)}</span>
                    <Button
                      type="button"
                      disabled={readOnly}
                      aria-label={`Remove ${regionLabel(secReg)}`}
                      onClick={() => removeSecondaryRegion(secReg)}
                      className="rounded px-0.5 text-xs leading-none text-[var(--muted)] hover:text-[var(--rust)] disabled:opacity-40"
                    >
                      ×
                    </Button>
                  </span>
                ))}
                <ExamAreaSelect
                  ariaLabel="Add another area"
                  placeholder="Add an area…"
                  disabled={readOnly}
                  className={`${assessmentSelectCls} !py-1 !text-xs`}
                  onPick={(pick) => {
                    if (!pick) return;
                    // The area's exam region opens as a tab (once); the area decides which items come first.
                    addSecondaryRegion(pick.region);
                    setActiveRegion(pick.region);
                    setExtraAreas((cur) => (cur.includes(pick.area) ? cur : [...cur, pick.area]));
                    reveal('objective-block-rom');
                  }}
                />
              </div>
            </FieldRow>
          </div>
        </Block>
      )}

      {/* Last Block: More (exam additions strip, Screened toggle, Examination notes, clinical hint) */}
      <Block title="More" testId="objective-block-more">
        <FieldRow label="Add exam">
          <div className="flex flex-wrap items-center gap-1.5">
            {(!moreExams.folded || openJointMob) && (
            <InlinePlusToggle
              open={openJointMob}
              label="Joint mobility"
              count={obj.jointMobility?.length ?? 0}
              onToggle={() => {
                if (!openJointMob) reveal('objective-block-joint-mobility');
                setOpenJointMob((v) => !v);
              }}
              disabled={readOnly}
            />
            )}
            {(!moreExams.folded || openFuncScreen) && (
            <InlinePlusToggle
              open={openFuncScreen}
              label="Functional screening"
              count={obj.functionalScreen?.length ?? 0}
              onToggle={() => {
                if (!openFuncScreen) reveal('objective-block-functional-screening');
                setOpenFuncScreen((v) => !v);
              }}
              disabled={readOnly}
            />
            )}
            {(!moreExams.folded || openNeurodyn) && (
            <InlinePlusToggle
              open={openNeurodyn}
              label="Neurodynamics"
              count={obj.neurodynamics?.length ?? 0}
              onToggle={() => {
                if (!openNeurodyn) reveal('objective-block-neurodynamics');
                setOpenNeurodyn((v) => !v);
              }}
              disabled={readOnly}
            />
            )}
            {(!moreExams.folded || openNeuroScreen) && (
            <InlinePlusToggle
              open={openNeuroScreen}
              label="Neuro screen"
              count={countNeuroScreenLevels(obj.neuroScreen)}
              onToggle={() => {
                if (!openNeuroScreen) reveal('objective-block-neuro-screen');
                setOpenNeuroScreen((v) => !v);
              }}
              disabled={readOnly}
            />
            )}
            {(!moreExams.folded || openBeighton) && (
            <InlinePlusToggle
              open={openBeighton}
              label="Hypermobility (Beighton)"
              count={isBeightonScore(obj.beighton) ? 1 : 0}
              onToggle={() => {
                if (!openBeighton) reveal('objective-block-beighton');
                setOpenBeighton((v) => !v);
              }}
              disabled={readOnly}
            />
            )}
            {(!moreExams.folded || openSwelling || Boolean(payload.pathway && takesLimits(payload.pathway))) && (
            <InlinePlusToggle
              open={openSwelling}
              label="Swelling / girth & incision"
              count={
                (obj.swellingIncision?.girth?.length ?? 0) +
                (obj.swellingIncision?.sweepTest ? 1 : 0) +
                (obj.swellingIncision?.incisionStatus ? 1 : 0)
              }
              onToggle={() => {
                if (!openSwelling) reveal('objective-block-swelling');
                setOpenSwelling((v) => !v);
              }}
              disabled={readOnly}
            />
            )}
            {(!moreExams.folded || openAnotherRegion || secondaryRegions.length > 0) && (
            <InlinePlusToggle
              open={openAnotherRegion || secondaryRegions.length > 0}
              label="Another region"
              count={secondaryRegions.length}
              onToggle={() => {
                if (!openAnotherRegion && secondaryRegions.length === 0) {
                  reveal('objective-block-another-region');
                }
                setOpenAnotherRegion((v) => !v);
              }}
              disabled={readOnly}
            />
            )}
            {moreExams.folded && (
              <>
                <Button type="button" onClick={moreExams.open} className={revealChipSmCls}>+ More exams</Button>
                <span className="text-xs text-[var(--muted)]">joint mobility, functional, neuro, swelling, another region</span>
              </>
            )}
          </div>
        </FieldRow>

        <FieldRow label="Other deficits">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              disabled={readOnly}
              aria-pressed={screened}
              onClick={() =>
                onChange((prev) => {
                  const nextStmt = { ...(prev.statements ?? {}) };
                  if (screened) delete nextStmt.screenedNoOtherDeficits;
                  else nextStmt.screenedNoOtherDeficits = true;
                  if (Object.keys(nextStmt).length === 0) {
                    const copy = { ...prev };
                    delete copy.statements;
                    return copy;
                  }
                  return { ...prev, statements: nextStmt };
                })
              }
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${
                screened
                  ? 'border-[var(--moss)] bg-[var(--moss-light)] font-semibold text-[var(--moss-strong)]'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)]'
              }`}
            >
              {screened ? '✓ ' : ''}Screened — no other deficits
            </Button>
          </div>
        </FieldRow>

        {notesRow}

        {/* Clinical hints from hintItems(p, schools) — readable rows with dismiss (view-only) */}
        {visibleHints.length > 0 && (
          <FieldRow label="Clinical hint">
            <div data-testid="objective-hint-line" className="space-y-1.5">
              {visibleHints.map((item) => (
                <div
                  key={item.key}
                  data-testid={`objective-hint-${item.key}`}
                  className="flex items-baseline justify-between gap-2"
                >
                  <div className="min-w-0 leading-snug">
                    {item.key === 'neuro-screen' && !readOnly ? (
                      <Button
                        type="button"
                        onClick={() => {
                          reveal('objective-block-neuro-screen');
                          setOpenNeuroScreen(true);
                        }}
                        className={linkChip}
                      >
                        {item.label}
                      </Button>
                    ) : item.key === 'beighton' && !readOnly ? (
                      <Button
                        type="button"
                        onClick={() => {
                          reveal('objective-block-beighton');
                          setOpenBeighton(true);
                        }}
                        className={linkChip}
                      >
                        {item.label}
                      </Button>
                    ) : (
                      <span className="text-label font-medium text-[var(--ink)]">{item.label}</span>
                    )}
                    <span className="text-xs text-[var(--muted)]"> — {item.sub}</span>
                  </div>
                  {!readOnly && (
                    <Button
                      type="button"
                      aria-label={`Dismiss ${item.label}`}
                      onClick={() =>
                        setDismissedHints((prev) => {
                          const next = new Set(prev);
                          next.add(item.key);
                          return next;
                        })
                      }
                      className="inline-flex min-h-7 min-w-7 shrink-0 items-center justify-center rounded px-1.5 py-0.5 text-xs text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--ink)]"
                    >
                      ✕
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </FieldRow>
        )}
      </Block>
    </div>
  );
}
