import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/Button';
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
import { retestItems, retestKey, type RetestItem } from '@/domain/assessment/retest';
import { ExamAreaSelect } from './ExamAreaSelect';
import { ObjectiveRetestStrip } from './ObjectiveRetestStrip';
import { cleanAreas, neighbourRegions, regionsForAreas } from '@/domain/assessment/complaintAreas';
import type { ComplaintAreaKey } from '@/domain/assessment/payload';
import { alsoAssessChips } from '@/domain/assessment/regionNeighbours';
import { regionPrefix, splitRegionPrefix } from '@/domain/assessment/regionPrefix';
import { regionLabel } from '@/domain/assessment/regions';
import { findingsSummary } from '@/domain/assessment/sentences/objective';
import { andList, lowerFirst } from '@/domain/assessment/sentences/secondary';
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
  DEFORMITY_BY_REGION,
  EDEMA_GRADES,
  EFFUSION_GRADES,
  extractPostureFindings,
  JOINT_MOBILITY_BY_REGION,
  JOINT_MOBILITY_GRADES,
  MUSCLE_BULK_GRADES,
  MUSCLE_LENGTH_BY_REGION,
  MUSCLE_LENGTH_GRADES,
  OBS_SKIN_CHIPS,
  PALP_OTHER_CHIPS,
  PALP_TEXTURE_CHIPS,
  PIN_CAP,
  SCAR_MOBILITY_GRADES,
  SECONDARY_REGION_OPTIONS,
  TENDER_SITES_BY_REGION,
  TENDERNESS_GRADES,
} from './objectiveCatalogs';
import { ObjectiveRomCard } from './ObjectiveRomCard';
import { ObjectiveStrengthCard } from './ObjectiveStrengthCard';

const SCHOOLS_OFF: Record<SchoolKey, boolean> = {
  fm: false,
  vm: false,
  cst: false,
  nkt: false,
  dns: false,
};

type GradedObsKey = 'Joint effusion' | 'Muscle bulk' | 'Pitting edema' | 'Posture / alignment';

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
}: {
  payload: AssessmentPayloadV14;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
  /** Latest earlier completed assessment (read-only reference for ROM & strength "last: …"). */
  previous?: AssessmentPayloadV14 | null;
  /** YYYY-MM-DD the previous assessment was saved, for the "From last assessment (dd/mm)" strip. */
  previousDate?: string | null;
}) {
  const primaryRegion = payload.chiefComplaint.anatomicalRegion || '';
  const complaintSide = payload.chiefComplaint.side;
  const obj = payload.objective;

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

  // Which graded chip in Observation / Palpation currently has its grade strip open
  const [openObsGrade, setOpenObsGrade] = useState<GradedObsKey | null>(null);
  const [customPostureDraft, setCustomPostureDraft] = useState('');
  const [openTenderGrade, setOpenTenderGrade] = useState(false);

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
  const obsPalpRecorded = useMemo(() => {
    const items = findingsSummary(obj);
    return items.length ? andList(items.map(lowerFirst)) : '';
  }, [obj]);
  const pinnedIds = payload.pinnedFindingIds ?? [];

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
    ].filter((r): r is { region: RegionKey; kind: 'surgery' | 'injury' } => isRegionKey(r.region));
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

  /* ---- Observation helpers ---- */
  const obsList = obj.observation ?? [];
  const findObs = (finding: string) =>
    obsList.find((o) => o.finding.toLowerCase() === finding.toLowerCase());

  function setObsGrade(finding: string, grade: string | undefined) {
    patchObjective((cur) => {
      const list = (cur.observation ?? []).filter(
        (o) => o.finding.toLowerCase() !== finding.toLowerCase()
      );
      if (grade) list.push({ finding, grade });
      return { ...cur, observation: list };
    });
  }

  function toggleOneTapObs(finding: string) {
    patchObjective((cur) => {
      const existing = cur.observation ?? [];
      const has = existing.some((o) => o.finding.toLowerCase() === finding.toLowerCase());
      const next = has
        ? existing.filter((o) => o.finding.toLowerCase() !== finding.toLowerCase())
        : [...existing, { finding }];
      return { ...cur, observation: next };
    });
  }

  const effusionItem = findObs('Joint effusion');
  const bulkItem = findObs('Muscle bulk');
  const edemaItem = findObs('Pitting edema');
  const scarringItem = findObs('Scarring');
  const headFaceProblems = payload.chiefComplaint.headFaceProblems;
  const postureOptions = effectiveRegion
    ? orderByArea(
        DEFORMITY_BY_REGION[effectiveRegion] ?? [],
        effectiveRegion,
        complaintAreas,
        headFaceProblems,
        extractPostureFindings(obj)
      )
    : [];
  const selectedPostures = extractPostureFindings(obj);
  const postureOptionSet = new Set(postureOptions.map((p) => p.toLowerCase()));
  const customSelectedPostures = selectedPostures.filter(
    (p) => !postureOptionSet.has(p.toLowerCase())
  );

  function addCustomPosture() {
    const trimmed = customPostureDraft.trim();
    if (!trimmed) return;
    setCustomPostureDraft('');
    patchObjective((cur) => {
      const existing = cur.observation ?? [];
      if (existing.some((o) => o.finding.toLowerCase() === trimmed.toLowerCase())) {
        return cur;
      }
      return { ...cur, observation: [...existing, { finding: trimmed }] };
    });
  }

  /* ---- Palpation helpers ---- */
  const palpList = obj.palpation ?? [];
  const findPalp = (finding: string) =>
    palpList.find((p) => p.finding.toLowerCase() === finding.toLowerCase());
  const tendernessItem = findPalp('Tenderness');
  const tenderSites = effectiveRegion ? (TENDER_SITES_BY_REGION[effectiveRegion] ?? []) : [];

  function setTendernessGrade(grade: string | undefined) {
    patchObjective((cur) => {
      const rest = (cur.palpation ?? []).filter((p) => p.finding.toLowerCase() !== 'tenderness');
      if (grade) {
        const prevSites =
          grade === 'Localised'
            ? tendernessItem?.site?.length
              ? tendernessItem.site
              : undefined
            : undefined;
        rest.push({
          finding: 'Tenderness',
          grade,
          ...(prevSites ? { site: prevSites } : {}),
        });
      }
      return { ...cur, palpation: rest };
    });
  }

  function toggleTenderSite(siteName: string) {
    patchObjective((cur) => {
      const existing = (cur.palpation ?? []).find((p) => p.finding.toLowerCase() === 'tenderness');
      if (!existing || existing.grade !== 'Localised') return cur;
      const curSites = existing.site ?? [];
      const nextSites = curSites.includes(siteName)
        ? curSites.filter((s) => s !== siteName)
        : [...curSites, siteName];
      const rest = (cur.palpation ?? []).filter((p) => p.finding.toLowerCase() !== 'tenderness');
      rest.push({
        finding: 'Tenderness',
        grade: 'Localised',
        ...(nextSites.length ? { site: nextSites } : {}),
      });
      return { ...cur, palpation: rest };
    });
  }

  function toggleOneTapPalp(finding: string) {
    patchObjective((cur) => {
      const existing = cur.palpation ?? [];
      const has = existing.some((p) => p.finding.toLowerCase() === finding.toLowerCase());
      const next = has
        ? existing.filter((p) => p.finding.toLowerCase() !== finding.toLowerCase())
        : [...existing, { finding }];
      return { ...cur, palpation: next };
    });
  }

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

  function removeSecondaryRegion(reg: RegionKey) {
    const prefix = regionPrefix(reg);
    setSecondaryRegions((prev) => prev.filter((r) => r !== reg));
    setActiveRegion((cur) => (cur === reg ? effectiveRegionKey : cur));
    patchObjective((cur) => ({
      ...cur,
      rom: cur.rom?.filter((r) => !r.movement.startsWith(prefix)),
      strength: cur.strength?.filter((r) => !r.muscle.startsWith(prefix)),
      specialTests: cur.specialTests?.filter((r) => !r.test.startsWith(prefix)),
    }));
  }

  const screened = Boolean(payload.statements?.screenedNoOtherDeficits);

  return (
    <div onKeyDown={handleNumberEnterNav}>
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
        <FieldRow label="Observation">
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {/* Graded findings — filled pills show ✓ + grade inside the same fixed-height pill */}
              {(
                [
                  ['Joint effusion', effusionItem?.grade],
                  ['Muscle bulk', bulkItem?.grade],
                  ['Pitting edema', edemaItem?.grade],
                  [
                    'Posture / alignment',
                    selectedPostures.length
                      ? selectedPostures.length === 1
                        ? selectedPostures[0]
                        : `${selectedPostures.length}`
                      : undefined,
                  ],
                ] as readonly [GradedObsKey, string | undefined][]
              ).map(([key, badge]) => {
                const active = Boolean(badge);
                const isOpen = openObsGrade === key;
                return (
                  <Button
                    key={key}
                    type="button"
                    disabled={readOnly}
                    aria-expanded={isOpen}
                    aria-label={key}
                    onClick={() => setOpenObsGrade(isOpen ? null : key)}
                    className={`inline-flex min-h-7 max-w-[220px] items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${
                      active
                        ? 'border-[var(--teal)] bg-[var(--teal-mid)] text-white'
                        : isOpen
                          ? 'border-[var(--teal)] bg-[var(--teal-mid)] text-white'
                          : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <span className="truncate">{active ? `✓ ${key} · ${badge}` : key}</span>
                  </Button>
                );
              })}

              {/* One-tap skin / soft tissue findings */}
              {OBS_SKIN_CHIPS.map((chip) => {
                const item = findObs(chip);
                const selected = Boolean(item);
                const label =
                  selected && chip === 'Scarring' && item?.grade
                    ? `✓ ${chip} · ${item.grade}`
                    : selected
                      ? `✓ ${chip}`
                      : chip;
                return (
                  <Button
                    key={chip}
                    type="button"
                    disabled={readOnly}
                    aria-pressed={selected}
                    aria-label={chip}
                    onClick={() => toggleOneTapObs(chip)}
                    className={`inline-flex min-h-7 max-w-[220px] items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${
                      selected
                        ? 'border-[var(--teal)] bg-[var(--teal-mid)] text-white'
                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <span className="truncate">{label}</span>
                  </Button>
                );
              })}
            </div>

            {/* Open grade reveal: stays open after picking a grade; opens inline below without a grey panel */}
            {openObsGrade === 'Joint effusion' && (
              <div className="flex flex-wrap items-center gap-2 border-l-2 border-[var(--teal)]/45 pl-3 py-0.5">
                <span className="text-xs font-semibold text-[var(--muted)]">
                  Joint effusion (sweep / stroke test)
                </span>
                <SegmentedChoice
                  ariaLabel="Joint effusion grade"
                  disabled={readOnly}
                  value={effusionItem?.grade as (typeof EFFUSION_GRADES)[number] | undefined}
                  options={EFFUSION_GRADES.map((g) => ({ key: g, label: g }))}
                  onChange={(g) => setObsGrade('Joint effusion', g)}
                />
              </div>
            )}

            {openObsGrade === 'Muscle bulk' && (
              <div className="flex flex-wrap items-center gap-2 border-l-2 border-[var(--teal)]/45 pl-3 py-0.5">
                <span className="text-xs font-semibold text-[var(--muted)]">
                  Muscle bulk (vs. unaffected side)
                </span>
                <SegmentedChoice
                  ariaLabel="Muscle bulk grade"
                  disabled={readOnly}
                  value={bulkItem?.grade as (typeof MUSCLE_BULK_GRADES)[number] | undefined}
                  options={MUSCLE_BULK_GRADES.map((g) => ({ key: g, label: g }))}
                  onChange={(g) => setObsGrade('Muscle bulk', g)}
                />
              </div>
            )}

            {openObsGrade === 'Pitting edema' && (
              <div className="flex flex-wrap items-center gap-2 border-l-2 border-[var(--teal)]/45 pl-3 py-0.5">
                <span className="text-xs font-semibold text-[var(--muted)]">
                  Pitting edema (local)
                </span>
                <SegmentedChoice
                  ariaLabel="Pitting edema grade"
                  disabled={readOnly}
                  value={edemaItem?.grade as (typeof EDEMA_GRADES)[number] | undefined}
                  options={EDEMA_GRADES.map((g) => ({ key: g, label: g }))}
                  onChange={(g) => setObsGrade('Pitting edema', g)}
                />
              </div>
            )}

            {openObsGrade === 'Posture / alignment' && (
              <div className="flex flex-col gap-2 border-l-2 border-[var(--teal)]/45 pl-3 py-0.5">
                <div className="text-xs font-semibold text-[var(--muted)]">Posture / alignment</div>
                {postureOptions.length > 0 || customSelectedPostures.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {postureOptions.map((chip) => (
                      <ChipButton
                        key={chip}
                        selected={Boolean(findObs(chip))}
                        disabled={readOnly}
                        onClick={() => toggleOneTapObs(chip)}
                      >
                        {chip}
                      </ChipButton>
                    ))}
                    {customSelectedPostures.map((chip) => (
                      <ChipButton
                        key={chip}
                        selected
                        disabled={readOnly}
                        onClick={() => toggleOneTapObs(chip)}
                      >
                        {chip}
                      </ChipButton>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-[var(--muted)]">
                    Select an anatomical region to see region-specific alignment options, or add
                    your own below.
                  </p>
                )}
                {!readOnly && (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      aria-label="Other posture or alignment"
                      placeholder="Other posture / alignment (e.g. Left rib flare)…"
                      value={customPostureDraft}
                      onChange={(e) => setCustomPostureDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addCustomPosture();
                        }
                      }}
                      className={`${assessmentInputCls} max-w-xs !py-1 !text-xs`}
                    />
                    <Button
                      type="button"
                      disabled={!customPostureDraft.trim()}
                      onClick={addCustomPosture}
                      className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-medium text-[var(--ink)] hover:border-[var(--teal)] hover:text-[var(--teal-strong)] disabled:opacity-40"
                    >
                      Add
                    </Button>
                  </div>
                )}
              </div>
            )}

            {/* Scar mobility is the grade on Scarring — shown whenever Scarring is selected */}
            {scarringItem && (
              <div className="flex flex-wrap items-center gap-2 border-l-2 border-[var(--teal)]/45 pl-3 py-0.5">
                <span className="text-xs font-semibold text-[var(--muted)]">Scar mobility</span>
                <SegmentedChoice
                  ariaLabel="Scar mobility"
                  disabled={readOnly}
                  value={scarringItem.grade as (typeof SCAR_MOBILITY_GRADES)[number] | undefined}
                  options={SCAR_MOBILITY_GRADES.map((g) => ({ key: g, label: g }))}
                  onChange={(g) => {
                    patchObjective((cur) => ({
                      ...cur,
                      observation: (cur.observation ?? []).map((o) =>
                        o.finding.toLowerCase() === 'scarring'
                          ? g
                            ? { finding: 'Scarring', grade: g }
                            : { finding: 'Scarring' }
                          : o
                      ),
                    }));
                  }}
                />
              </div>
            )}
          </div>
        </FieldRow>

        <FieldRow label="Palpation">
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {/* Graded: Tenderness */}
              <Button
                type="button"
                disabled={readOnly}
                aria-expanded={openTenderGrade || Boolean(tendernessItem)}
                aria-label="Tenderness"
                onClick={() => setOpenTenderGrade((v) => !v)}
                className={`inline-flex min-h-7 max-w-[220px] items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${
                  tendernessItem
                    ? 'border-[var(--teal)] bg-[var(--teal-mid)] text-white'
                    : openTenderGrade
                      ? 'border-[var(--teal)] bg-[var(--teal-mid)] text-white'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)]'
                }`}
              >
                <span className="truncate">
                  {tendernessItem?.grade ? `✓ Tenderness · ${tendernessItem.grade}` : 'Tenderness'}
                </span>
              </Button>

              {/* One-tap texture chips */}
              {PALP_TEXTURE_CHIPS.map((chip) => {
                const selected = Boolean(findPalp(chip));
                return (
                  <Button
                    key={chip}
                    type="button"
                    disabled={readOnly}
                    aria-pressed={selected}
                    aria-label={chip}
                    onClick={() => toggleOneTapPalp(chip)}
                    className={`inline-flex min-h-7 max-w-[220px] items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${
                      selected
                        ? 'border-[var(--teal)] bg-[var(--teal-mid)] text-white'
                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <span className="truncate">{selected ? `✓ ${chip}` : chip}</span>
                  </Button>
                );
              })}

              {/* One-tap other palpation findings */}
              {PALP_OTHER_CHIPS.map((chip) => {
                const selected = Boolean(findPalp(chip));
                return (
                  <Button
                    key={chip}
                    type="button"
                    disabled={readOnly}
                    aria-pressed={selected}
                    aria-label={chip}
                    onClick={() => toggleOneTapPalp(chip)}
                    className={`inline-flex min-h-7 max-w-[220px] items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${
                      selected
                        ? 'border-[var(--teal)] bg-[var(--teal-mid)] text-white'
                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--teal)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <span className="truncate">{selected ? `✓ ${chip}` : chip}</span>
                  </Button>
                );
              })}
            </div>

            {(openTenderGrade || Boolean(tendernessItem)) && (
              <div className="flex flex-col gap-2 border-l-2 border-[var(--teal)]/45 pl-3 py-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-[var(--muted)]">Tenderness</span>
                  <SegmentedChoice
                    ariaLabel="Tenderness grade"
                    disabled={readOnly}
                    value={tendernessItem?.grade as (typeof TENDERNESS_GRADES)[number] | undefined}
                    options={TENDERNESS_GRADES.map((g) => ({ key: g, label: g }))}
                    onChange={setTendernessGrade}
                  />
                </div>

                {tendernessItem?.grade === 'Localised' && tenderSites.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-hint text-[var(--muted)]">Site:</span>
                    {tenderSites.map((site) => (
                      <ChipButton
                        key={site}
                        selected={Boolean(tendernessItem.site?.includes(site))}
                        disabled={readOnly}
                        onClick={() => toggleTenderSite(site)}
                      >
                        {site}
                      </ChipButton>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* One summary line under Palpation built from findingsSummary(obj); hidden when empty */}
            {obsPalpRecorded && (
              <p
                data-testid="obs-palp-summary"
                className="border-t border-[var(--border)]/55 pt-2 text-xs text-[var(--ink)]"
              >
                <span className="font-semibold text-[var(--muted)]">Recorded: </span>
                {obsPalpRecorded}
              </p>
            )}
          </div>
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
        rows={obj.rom ?? []}
        previousRom={previous?.objective.rom}
        retest={retestFor('rom')}
        onChangeRows={(next: RomRowV14[]) => patchObjective((cur) => ({ ...cur, rom: next }))}
        pinnedIds={pinnedIds}
        onTogglePin={handleTogglePin}
        readOnly={readOnly}
        highlighted={isHighlighted('objective-block-rom')}
      />

      {/* Block 3: Strength / MMT */}
      <ObjectiveStrengthCard
        region={effectiveRegion}
        primaryRegion={effectiveRegionKey}
        activeRegion={resolvedActiveRegion}
        secondaryRegions={secondaryRegions}
        complaintSide={complaintSide}
        rows={obj.strength ?? []}
        previousStrength={previous?.objective.strength}
        retest={retestFor('strength')}
        onChangeRows={(next: StrengthRowV14[]) =>
          patchObjective((cur) => ({ ...cur, strength: next }))
        }
        pinnedIds={pinnedIds}
        onTogglePin={handleTogglePin}
        readOnly={readOnly}
      />

      {/* Block 4: Special tests */}
      <ObjectiveSpecialTestsCard
        region={effectiveRegion}
        primaryRegion={effectiveRegionKey}
        activeRegion={resolvedActiveRegion}
        secondaryRegions={secondaryRegions}
        complaintSide={complaintSide}
        rows={obj.specialTests ?? []}
        retest={retestFor('test')}
        problems={headFaceProblems}
        onChangeRows={(next) => patchObjective((cur) => ({ ...cur, specialTests: next }))}
        readOnly={readOnly}
        complaintAreas={complaintAreas}
      />

      {/* Optional exam Blocks opened from More — always placed BEFORE More */}
      {openJointMob && (
        <ObjectiveSideScaleCard
          heading="Joint mobility"
          hint="Kaltenborn 0–6, local accessory motion"
          addLabel="Add a joint"
          region={effectiveRegion}
          complaintSide={complaintSide}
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

      {openMuscleLen && (
        <ObjectiveSideScaleCard
          heading="Muscle length"
          hint="distinct from Strength / MMT — tests length not contraction"
          addLabel="Add a muscle"
          region={effectiveRegion}
          complaintSide={complaintSide}
          suggestions={
            effectiveRegion
              ? orderByArea(
                  MUSCLE_LENGTH_BY_REGION[effectiveRegion] ?? [],
                  effectiveRegion,
                  complaintAreas,
                  headFaceProblems,
                  (obj.muscleLength ?? []).map((r) => r.name)
                )
              : []
          }
          grades={MUSCLE_LENGTH_GRADES}
          rows={obj.muscleLength ?? []}
          onChangeRows={(next: NamedFindingV14[]) =>
            patchObjective((cur) => ({ ...cur, muscleLength: next }))
          }
          readOnly={readOnly}
          placeholder="Muscle…"
          highlighted={isHighlighted('objective-block-muscle-length')}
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
                        className="text-left text-label font-medium text-[var(--teal-strong)] underline decoration-[var(--teal)]/45 underline-offset-2 hover:text-[var(--teal)]"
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
