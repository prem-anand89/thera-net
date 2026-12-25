import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ClinicContext } from '@/app/clinicContext';
import { readFm } from '@/domain/fm/fmPayload';
import { fmCounts } from '@/domain/fm/fmRemaining';
import { Button } from '@/components/Button';
import { normalizeExerciseName } from '@/domain/assessment/exerciseName';
import { limitLine, openLimits, takesLimits } from '@/domain/sports/limits';
import type { ImportedExerciseLine } from '@/domain/assessment/hepImport';
import type {
  AssessmentPayloadV14,
  ExerciseHomeV14,
  ExerciseLineV14,
  InterventionDoseV14,
  Response3,
  TreatmentV14,
} from '@/domain/assessment/payload';
import { formatLoadStatus } from '@/domain/assessment/clinicalPicture';
import { safetyAlerts, type SafetyAlert } from '@/domain/assessment/safetyAlerts';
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
  asksContraindicationCheck,
  categoryResponse,
  DURATION_PRESETS,
  exerciseDoseText,
  exerciseLines,
  GENERAL_REGION,
  regionHasSide,
  MODALITY_SETTINGS,
  settingSelected,
  startsOnGeneral,
  toggleSetting,
} from '@/domain/assessment/treatmentDose';
import {
  JOINT_MOB_TECHNIQUES,
  loadFieldsFor,
  manualFieldsFor,
  regionGroup,
  type LoadField,
} from '@/domain/assessment/treatmentFields';
import { ExerciseCard } from './ExerciseCard';
import { CreateHomeProgramButton } from './CreateHomeProgramButton';
import { HomeProgramNoteLine } from '@/features/hep/HomeProgramNoteLine';
import { ImportExercisesButton } from './ImportExercisesButton';
import { CurrentProgramLoader } from './CurrentProgramLoader';
import type { ProgramBundle } from '@/services/hepService';
import { ClinicExerciseLibraryLoader } from './ClinicExerciseLibraryLoader';
import type { Exercise } from '@/domain/hep';
import { homeExercises, markedExerciseLines } from '@/domain/assessment/homeExercises';
import {
  assessmentInputCls,
  Block,
  ChipButton,
  FieldLabel,
  FieldRow,
  InlinePlusToggle,
  revealChipCls,
  revealChipSmCls,
  ScaleKeyButton,
  SegmentedChoice,
  useRevealFocus,
} from './AssessmentControls';
import { handleNumberEnterNav, useUndoRemove } from './AssessmentRefinements';
import { MAITLAND_SCALE_KEY } from './scaleKeys';

const ROW_LABEL: Readonly<Record<TreatmentCategory, string>> = {
  'Manual therapy': 'Manual',
  Modality: 'Modalities',
  'Therapeutic exercise': 'Exercise',
};

const CATEGORY_HEADING: Readonly<Record<TreatmentCategory, string>> = {
  'Manual therapy': 'Manual therapy',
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
      `Allergy: ${allergies}${/latex|adhesive|tape|plaster|rubber/i.test(allergies) ? ' — check before taping' : ''}`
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

function formatSafetyAlert(a: SafetyAlert): string {
  if (a.label === 'Pregnancy') return 'Pregnancy';
  if (a.label === 'Blood thinner') {
    return a.text === 'yes' ? 'On blood thinner' : `On blood thinner (${a.text})`;
  }
  if (a.label === 'Implant') {
    return a.text === 'implant or pacemaker' ? 'Implant' : `Implant (${a.text})`;
  }
  return `${a.label}: ${a.text}`;
}

function doseHasDetails(d: InterventionDoseV14): boolean {
  return Boolean(
    d.technique?.trim() ||
    d.grade ||
    d.duration?.trim() ||
    d.parameters?.trim() ||
    d.location?.trim() ||
    d.contraindicationsChecked ||
    (d.exercises && d.exercises.length > 0) ||
    d.exercise?.trim() ||
    d.sets !== undefined ||
    d.reps !== undefined ||
    d.load?.trim() ||
    d.rpe !== undefined ||
    d.assistance
  );
}

/** One-line muted summary shown beside "+ dose" when a filled treatment row is folded. */
function collapsedDoseSummary(d: InterventionDoseV14): string {
  const parts: string[] = [];
  if (d.category === 'Therapeutic exercise') {
    const lines = exerciseLines(d);
    const named = lines
      .map((line) => {
        const name = line.name.trim();
        const doseTxt = exerciseDoseText(line);
        if (name && doseTxt) return `${name} ${doseTxt}`;
        return name || doseTxt;
      })
      .filter(Boolean);
    if (named.length === 1) parts.push(named[0]);
    else if (named.length > 1) parts.push(`${named.length} exercises`);
    if (d.rpe !== undefined) parts.push(`RPE ${d.rpe}`);
    if (d.assistance?.trim()) parts.push(d.assistance.trim());
  } else {
    if (d.technique?.trim()) parts.push(d.technique.trim());
    if (d.grade) parts.push(`Grade ${d.grade}`);
    if (d.parameters?.trim()) parts.push(d.parameters.trim());
    if (d.duration?.trim()) parts.push(d.duration.trim());
    if (d.location?.trim()) parts.push(d.location.trim());
    if (d.contraindicationsChecked) parts.push('contraindications checked');
  }
  return parts.join(' · ');
}

function cleanExerciseHome(home: ExerciseHomeV14): ExerciseHomeV14 {
  const next: ExerciseHomeV14 = {};
  if (home.frequency) next.frequency = home.frequency;
  if (home.cue?.trim()) next.cue = home.cue;
  if (home.progression?.trim()) next.progression = home.progression;
  return next;
}

function cleanExerciseLine(line: ExerciseLineV14): ExerciseLineV14 {
  const next: ExerciseLineV14 = { name: line.name };
  if (line.exerciseId) next.exerciseId = line.exerciseId;
  if (line.home) next.home = cleanExerciseHome(line.home);
  if (line.sets !== undefined && Number.isFinite(line.sets)) next.sets = line.sets;
  if (line.reps !== undefined && Number.isFinite(line.reps)) next.reps = line.reps;
  if (line.hold !== undefined && Number.isFinite(line.hold)) next.hold = line.hold;
  if (line.load?.trim()) next.load = line.load;
  if (line.region?.trim()) {
    next.region = line.region.trim();
    if (line.side && regionHasSide(next.region)) next.side = line.side;
  }
  return next;
}

/** Drops blank fields. Values are kept as typed: this runs on every keystroke, so trimming would eat the space between words. */
/** Load fields whose place is the ACL card once a pathway is on. */
const ON_ACL_CARD: ReadonlySet<LoadField> = new Set<LoadField>(['weightBearing', 'romLimit', 'brace']);

function cleanLoadManagement(
  lm?: TreatmentV14['loadManagement']
): TreatmentV14['loadManagement'] | undefined {
  if (!lm) return undefined;
  const next: NonNullable<TreatmentV14['loadManagement']> = {};
  if (lm.weightBearing?.trim()) next.weightBearing = lm.weightBearing;
  if (lm.brace?.trim()) next.brace = lm.brace;
  if (lm.romLimit?.trim()) next.romLimit = lm.romLimit;
  if (lm.sling?.trim()) next.sling = lm.sling;
  if (lm.motionPermission?.trim()) next.motionPermission = lm.motionPermission;
  if (lm.liftCap?.trim()) next.liftCap = lm.liftCap;
  if (lm.painCeiling?.trim()) next.painCeiling = lm.painCeiling;
  if (lm.volumeCap?.trim()) next.volumeCap = lm.volumeCap;
  if (lm.restrictions?.trim()) next.restrictions = lm.restrictions;
  return Object.keys(next).length > 0 ? next : undefined;
}

function countLoadFields(lm?: TreatmentV14['loadManagement']): number {
  if (!lm) return 0;
  return Object.values(lm).filter((v) => typeof v === 'string' && v.trim().length > 0).length;
}

/** Duration input + tap-to-fill/clear DURATION_PRESETS chips. */
function DurationField({
  id,
  ariaLabel,
  value,
  disabled,
  placeholder,
  className,
  onChange,
}: {
  id: string;
  ariaLabel: string;
  value: string;
  disabled: boolean;
  placeholder: string;
  className?: string;
  onChange: (next: string | undefined) => void;
}) {
  return (
    <div className={className}>
      <FieldLabel htmlFor={id}>Duration</FieldLabel>
      <div className="flex flex-wrap items-center gap-1.5">
        {DURATION_PRESETS.map((preset) => {
          const active = value.trim() === preset;
          return (
            <ChipButton
              key={preset}
              selected={active}
              disabled={disabled}
              onClick={() => onChange(active ? undefined : preset)}
            >
              {preset}
            </ChipButton>
          );
        })}
        <input
          id={id}
          type="text"
          disabled={disabled}
          aria-label={ariaLabel}
          value={value}
          onChange={(e) => onChange(e.target.value || undefined)}
          placeholder={placeholder}
          className={`${assessmentInputCls} !w-28 min-w-[6.5rem] bg-[var(--surface)]`}
        />
      </div>
    </div>
  );
}

/** Shared treatment-type pill list used by each category band's header and by the Exercise band's "+ Add another type". */
function CategoryChipList({
  category,
  label,
  items,
  moreGroups,
  selectedLower,
  isMoreOpen,
  onToggleMore,
  onToggleTreatment,
  moreTestId,
}: {
  category: TreatmentCategory;
  label: string;
  items: readonly string[];
  moreGroups: readonly { group?: string; items: readonly string[] }[];
  selectedLower: ReadonlySet<string>;
  isMoreOpen: boolean;
  onToggleMore: () => void;
  onToggleTreatment: (category: TreatmentCategory, full: string) => void;
  moreTestId: string;
}) {
  const moreCount = moreGroups.reduce((sum, g) => sum + g.items.length, 0);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={label}>
        {items.map((full) => (
          <ChipButton
            key={full}
            selected={selectedLower.has(full.toLowerCase())}
            onClick={() => onToggleTreatment(category, full)}
          >
            {treatmentLabel(full)}
          </ChipButton>
        ))}
        {moreCount > 0 && (
          <ChipButton selected={false} dashed onClick={onToggleMore}>
            {isMoreOpen ? 'Less' : `+ ${moreCount} more`}
          </ChipButton>
        )}
      </div>

      {isMoreOpen && moreGroups.length > 0 && (
        <div
          data-testid={moreTestId}
          className="flex flex-col gap-2.5 border-l-2 border-[var(--border)] py-0.5 pl-3"
        >
          {moreGroups.map((grp, idx) => (
            <div key={grp.group ?? idx} className="flex flex-col gap-1">
              {grp.group && (
                <div className="text-hint font-semibold text-[var(--muted)]">{grp.group}</div>
              )}
              <div className="flex flex-wrap gap-1.5">
                {grp.items.map((full) => (
                  <ChipButton
                    key={full}
                    selected={selectedLower.has(full.toLowerCase())}
                    onClick={() => onToggleTreatment(category, full)}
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
  );
}

export function InterventionSection({
  payload,
  previous,
  usual,
  patientId,
  visitDate,
  onChange,
  readOnly,
}: {
  payload: AssessmentPayloadV14;
  previous?: AssessmentPayloadV14 | null;
  usual?: Record<TreatmentCategory, string[]> | null;
  /** Lets exercise lines read and fill the patient's home program. Absent in tests and previews. */
  patientId?: string;
  visitDate?: string | null;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
}) {
  const clinic = useContext(ClinicContext);
  const notifyRemove = useUndoRemove();
  const fmTreated = fmCounts(readFm(payload)).treated;
  const tx = payload.treatment;
  const doses = useMemo(() => tx.interventionDosage ?? [], [tx.interventionDosage]);
  const selectedLower = useMemo(
    () => new Set(doses.map((d) => d.type.trim().toLowerCase())),
    [doses]
  );
  const hasTreatments = doses.length > 0;
  const [programRefresh, setProgramRefresh] = useState(0);
  const [program, setProgram] = useState<ProgramBundle | null>(null);
  const onProgram = useMemo(() => {
    const ids = new Set<string>();
    const names = new Set<string>();
    for (const i of program?.program.items ?? []) {
      if (i.removedOn != null) continue;
      if (i.sourceExerciseId) ids.add(i.sourceExerciseId);
      names.add(normalizeExerciseName(i.title));
    }
    return { ids, names };
  }, [program]);
  const homeLines = useMemo(() => homeExercises(payload), [payload]);
  const allExerciseLines = useMemo(
    () => doses.filter((d) => d.category === 'Therapeutic exercise').flatMap((d) => exerciseLines(d)),
    [doses],
  );
  const anyForHep = useMemo(() => markedExerciseLines(payload).length > 0, [payload]);

  const [query, setQuery] = useState('');
  const [openMore, setOpenMore] = useState<Set<TreatmentCategory>>(() => new Set());
  const [exerciseAddAnotherOpen, setExerciseAddAnotherOpen] = useState(false);
  const [exerciseAddMoreOpen, setExerciseAddMoreOpen] = useState(false);
  const [openDoseTypes, setOpenDoseTypes] = useState<Set<string>>(() => new Set());
  const [openAssistanceTypes, setOpenAssistanceTypes] = useState<Set<string>>(() => new Set());
  const [collapsedDoseTypes, setCollapsedDoseTypes] = useState<Set<string>>(() => new Set());
  const [openHomeMore, setOpenHomeMore] = useState<Set<string>>(() => new Set());
  const [openMoreModalitySettings, setOpenMoreModalitySettings] = useState<Set<string>>(
    () => new Set()
  );
  const [dismissedStarter, setDismissedStarter] = useState<Set<string>>(() => new Set());
  const [clinicLibrary, setClinicLibrary] = useState<Exercise[]>([]);
  const cachedExerciseNames = useMemo(
    () => clinicLibrary.map((e) => e.title.trim()).filter(Boolean),
    [clinicLibrary]
  );
  const [showAllLoadFields, setShowAllLoadFields] = useState(false);
  const [showNotes, setShowNotes] = useState(() => Boolean(tx.notes?.trim()));
  const { reveal, isHighlighted } = useRevealFocus();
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
  const contraAlertText = useMemo(
    () => safetyAlerts(payload).map(formatSafetyAlert).join(' · '),
    [payload]
  );
  const tapingSelected = selectedLower.has('taping/kt');


  // Exercise name suggestions in priority order: this note's HEP -> previous assessment's HEP -> cached clinic library.
  const exerciseNameSuggestions = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    const add = (raw: string | undefined) => {
      const name = (raw ?? '').trim();
      if (!name) return;
      const key = name.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      out.push(name);
    };
    for (const e of homeExercises(payload)) add(e.name);
    if (previous) for (const e of homeExercises(previous)) add(e.name);
    for (const title of cachedExerciseNames) add(title);
    return out;
  }, [payload, previous, cachedExerciseNames]);

  const dosesByCategory = useMemo(
    () =>
      TREATMENT_CATEGORIES.map((category) => ({
        category,
        items: doses.filter((d) => d.category === category),
      })).filter((g) => g.items.length > 0),
    [doses]
  );

  const loadCount = countLoadFields(tx.loadManagement);
  // On an ACL pathway the weight-bearing, bend and brace limits have one home, the ACL card, with an end date and who set
  // them. They are listed here, and typed here only while an older entry still holds one.
  const pathwayHasLimits = Boolean(payload.pathway && takesLimits(payload.pathway));
  const pathwayLimits = payload.pathway && pathwayHasLimits ? openLimits(payload.pathway) : [];
  const rawPrevLoad = useMemo(() => {
    const load = previous?.treatment?.loadManagement;
    if (!load || !pathwayHasLimits) return load;
    const { weightBearing: _w, romLimit: _r, brace: _b, ...rest } = load;
    void [_w, _r, _b];
    return rest;
  }, [previous, pathwayHasLimits]);
  const prevImpPrecautions = (previous?.impression?.precautions ?? '').trim();
  const prevLoad = useMemo(() => {
    if (!rawPrevLoad && !prevImpPrecautions) return undefined;
    if (prevImpPrecautions && !rawPrevLoad?.restrictions?.trim()) {
      return { ...rawPrevLoad, restrictions: prevImpPrecautions };
    }
    return rawPrevLoad;
  }, [rawPrevLoad, prevImpPrecautions]);
  const prevLoadText = formatLoadStatus(prevLoad);

  const region = payload.chiefComplaint.anatomicalRegion;
  const tplId = payload.template?.id;
  const loadGroup = regionGroup(region || '');
  const defaultLoadFields = useMemo(
    () => new Set<LoadField>(loadFieldsFor(region || '')),
    [region]
  );
  const showLoad = (field: LoadField) =>
    readOnly
      ? Boolean(tx.loadManagement?.[field])
      : Boolean(tx.loadManagement?.[field]) || (!(pathwayHasLimits && ON_ACL_CARD.has(field)) && (showAllLoadFields || defaultLoadFields.has(field)));
  const bracePlaceholder =
    loadGroup === 'lower'
      ? 'e.g. hinged knee brace locked 0–90°'
      : loadGroup === 'upper'
        ? 'e.g. counterforce strap / wrist splint'
        : 'e.g. soft collar / lumbar support';
  const restrictionsPlaceholder =
    loadGroup === 'lower'
      ? 'e.g. no running or jumping for 4 weeks'
      : loadGroup === 'upper'
        ? 'e.g. sling 3 weeks, no lifting > 2 kg'
        : loadGroup === 'spine'
          ? 'e.g. no lifting > 5 kg, avoid sustained flexion'
          : 'e.g. no lifting over 5 kg for 6 weeks';
  const isTendonCtx = !readOnly && tplId === 'postop-achilles';
  const hasTendonData = Boolean(tx.loadManagement?.painCeiling || tx.loadManagement?.volumeCap);

  const neuroOn = Boolean(payload.lenses?.neuro);
  const cardioOn = Boolean(payload.lenses?.cardio);

  const rows = useMemo(
    () => treatmentRows({ usual: usual ?? null, neuro: neuroOn, cardio: cardioOn }),
    [usual, neuroOn, cardioOn]
  );
  const searchResult = useMemo(() => searchTreatments(query), [query]);
  const showSearchResults =
    query.trim().length > 0 && (searchResult.hits.length > 0 || Boolean(searchResult.offerCustom));

  const prevDoses = useMemo(() => previous?.treatment?.interventionDosage ?? [], [previous]);
  const toAddFromPrev = useMemo(() => sameAsLastTime(prevDoses, doses), [prevDoses, doses]);

  function updateTreatment(updater: (cur: TreatmentV14) => TreatmentV14) {
    onChange((prev) => ({
      ...prev,
      treatment: updater(prev.treatment),
    }));
  }

  function setCategoryResponse(category: TreatmentCategory, response: Response3 | undefined) {
    if (readOnly) return;
    updateTreatment((cur) => {
      const nextMap = { ...cur.categoryResponse };
      if (!response) {
        delete nextMap[category];
      } else {
        nextMap[category] = response;
      }
      if (Object.keys(nextMap).length === 0) {
        const rest = { ...cur };
        delete rest.categoryResponse;
        return rest;
      }
      return { ...cur, categoryResponse: nextMap };
    });
  }

  function removeTreatment(type: string) {
    if (readOnly) return;
    const key = type.trim().toLowerCase();
    const removedIdx = doses.findIndex((d) => d.type.trim().toLowerCase() === key);
    if (removedIdx < 0) return;
    const removedDose = doses[removedIdx];
    const wasOpen = openDoseTypes.has(removedDose.type);
    const wasCollapsed = collapsedDoseTypes.has(removedDose.type);
    setOpenDoseTypes((prev) => {
      if (!prev.has(removedDose.type)) return prev;
      const next = new Set(prev);
      next.delete(removedDose.type);
      return next;
    });
    setCollapsedDoseTypes((prev) => {
      if (!prev.has(removedDose.type)) return prev;
      const next = new Set(prev);
      next.delete(removedDose.type);
      return next;
    });
    setDismissedStarter((prev) => {
      if (!prev.has(removedDose.type)) return prev;
      const next = new Set(prev);
      next.delete(removedDose.type);
      return next;
    });
    updateTreatment((cur) => {
      const next = (cur.interventionDosage ?? []).filter(
        (d) => d.type.trim().toLowerCase() !== key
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
      if (wasCollapsed) {
        setCollapsedDoseTypes((prev) => new Set(prev).add(removedDose.type));
      }
    });
  }

  function addTreatmentIfMissing(category: TreatmentCategory, type: string) {
    if (readOnly) return;
    const trimmed = type.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (selectedLower.has(key)) return;
    const initialDose: InterventionDoseV14 = startsOnGeneral(trimmed)
      ? { category, type: trimmed, region: GENERAL_REGION }
      : { category, type: trimmed };
    updateTreatment((cur) => {
      const existing = cur.interventionDosage ?? [];
      if (existing.some((d) => d.type.trim().toLowerCase() === key)) return cur;
      return {
        ...cur,
        interventionDosage: [...existing, initialDose],
      };
    });
    setCollapsedDoseTypes((prev) => {
      if (!prev.has(trimmed)) return prev;
      const next = new Set(prev);
      next.delete(trimmed);
      return next;
    });
    setOpenDoseTypes((prev) => new Set(prev).add(trimmed));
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
            (d) => !addedKeys.has(d.type.trim().toLowerCase())
          );
          return { ...cur, interventionDosage: next.length ? next : undefined };
        });
      },
      'Added'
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

  function setTreatmentText(field: 'notes' | 'adviceGiven', raw: string) {
    updateTreatment((cur) => {
      if (!raw.trim()) {
        if (cur[field] === undefined) return cur;
        const rest = { ...cur };
        delete rest[field];
        return rest;
      }
      return { ...cur, [field]: raw };
    });
  }

  function patchDose(type: string, patch: Partial<InterventionDoseV14>) {
    updateTreatment((cur) => {
      const next = (cur.interventionDosage ?? []).map((d) => {
        if (d.type !== type) return d;
        const merged: InterventionDoseV14 = { ...d, ...patch };
        if (!merged.region?.trim()) {
          delete merged.region;
          delete merged.side;
        } else if (!merged.side || !regionHasSide(merged.region)) {
          delete merged.side;
        }
        if (!merged.grade) delete merged.grade;
        if (!merged.duration?.trim()) delete merged.duration;
        if (!merged.parameters?.trim()) delete merged.parameters;
        if (!merged.location?.trim()) delete merged.location;
        if (!merged.contraindicationsChecked) delete merged.contraindicationsChecked;
        if (merged.exercises && merged.exercises.length === 0) delete merged.exercises;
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

  /** Updates exercise lines on a dose; converts any older single exercise/sets/reps/load in the same patch. */
  function updateExerciseLines(
    type: string,
    updater: (lines: ExerciseLineV14[]) => ExerciseLineV14[]
  ) {
    updateTreatment((cur) => {
      const next = (cur.interventionDosage ?? []).map((d) => {
        if (d.type !== type) return d;
        const base = d.exercises !== undefined ? d.exercises : exerciseLines(d);
        const updated = updater(base).map(cleanExerciseLine);
        const merged: InterventionDoseV14 = { ...d };
        delete merged.exercise;
        delete merged.sets;
        delete merged.reps;
        delete merged.load;
        if (updated.length > 0) {
          merged.exercises = updated;
        } else {
          delete merged.exercises;
        }
        return merged;
      });
      return { ...cur, interventionDosage: next.length ? next : undefined };
    });
  }

  /** Imported exercises go under their treatment (made when missing); duplicates of what is listed are skipped. */
  function applyImported(imported: ImportedExerciseLine[]) {
    if (readOnly || imported.length === 0) return;
    updateTreatment((cur) => {
      const doses = [...(cur.interventionDosage ?? [])];
      for (const { type, line } of imported) {
        const at = doses.findIndex((d) => d.category === 'Therapeutic exercise' && d.type === type);
        if (at < 0) {
          doses.push({ category: 'Therapeutic exercise', type, exercises: [cleanExerciseLine(line)] });
          continue;
        }
        const d = doses[at];
        const base = (d.exercises !== undefined ? d.exercises : exerciseLines(d)).filter((l) => l.name.trim() !== '' || l.exerciseId);
        const next: InterventionDoseV14 = { ...d, exercises: [...base, cleanExerciseLine(line)] };
        delete next.exercise;
        delete next.sets;
        delete next.reps;
        delete next.load;
        doses[at] = next;
      }
      return { ...cur, interventionDosage: doses };
    });
  }

  /** After saving to the program: marked lines (and older Home exercises) get the library id they matched. */
  function linkExercises(linked: Record<string, string>) {
    if (readOnly) return;
    onChange((prev) => ({
      ...prev,
      treatment: {
        ...prev.treatment,
        interventionDosage: prev.treatment.interventionDosage?.map((d) =>
          d.category !== 'Therapeutic exercise' || !d.exercises
            ? d
            : {
                ...d,
                exercises: d.exercises.map((l) => {
                  const id = linked[normalizeExerciseName(l.name)];
                  return id && !l.exerciseId && l.home ? { ...l, exerciseId: id } : l;
                }),
              },
        ),
      },
    }));
    setProgramRefresh((n) => n + 1);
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
    <div onKeyDown={handleNumberEnterNav}>
      {clinic && !readOnly && (
        <ClinicExerciseLibraryLoader clinicId={clinic.id} onLoaded={setClinicLibrary} />
      )}
      {clinic && patientId && (
        <CurrentProgramLoader patientId={patientId} refreshKey={programRefresh} onLoaded={setProgram} />
      )}

      {/* Fascial Manipulation is shown here, derived from the FM tab's treated points — never ticked or written into
          the treatment list automatically (FM plan rev 3.1). */}
      {fmTreated > 0 && (
        <p data-testid="tx-fm-derived" className="pb-2 text-xs text-[var(--muted)]">
          <b className="font-semibold text-[var(--ink)]">Fascial Manipulation (FM)</b> — {fmTreated}{' '}
          point{fmTreated === 1 ? '' : 's'} treated today (from the FM tab)
        </p>
      )}

      {/* 1. Treatment today — top search bar + 3 unified category bands + Limits & precautions */}
      {(!readOnly || alerts.length > 0 || dosesByCategory.length > 0 || loadCount > 0) && (
        <Block title="Treatment today" testId="tx-block-today">
          {/* Risk summary line — amber alert strip kept as a message, not a container */}
          {alerts.length > 0 && (
            <div
              data-testid="intervention-risk-line"
              className="rounded-lg border border-[var(--amber)]/50 bg-[var(--amber-light)] px-3 py-2 text-xs text-[var(--amber-strong)]"
            >
              <span className="font-semibold">⚠ Risks on file: </span>
              {alerts.join(' · ')}
            </div>
          )}

          {!readOnly && (
            <>
              {/* Same as last time (plain row, no box) */}
              {prevDoses.length > 0 && (
                <div
                  data-testid="same-as-last-time"
                  className="flex flex-wrap items-center justify-between gap-2 text-xs"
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
              <div className="flex flex-col gap-1.5">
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
                    className="divide-y divide-[var(--border)]/70 border-l-2 border-[var(--teal)]/40 pl-3"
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
                          className="flex w-full items-center justify-between gap-2 py-2 text-left text-xs transition-colors hover:text-[var(--teal-strong)]"
                        >
                          <span className="font-medium text-[var(--ink)]">{hit.full}</span>
                          <span
                            className={`shrink-0 text-hint ${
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
                        className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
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

            </>
          )}

          {/* Three unified category bands: Manual therapy, Modalities, Therapeutic exercise */}
          <div data-testid={readOnly ? undefined : 'treatment-picker-rows'}>
            <div data-testid="selected-treatments-list" className="space-y-4">
              {rows.map((row) => {
                const category = row.category;
                const label = ROW_LABEL[category];
                const catHeading = CATEGORY_HEADING[category];
                const sourceNote = SOURCE_NOTE[row.source];
                const isMoreOpen = openMore.has(category);
                const moreGroups = moreTreatments(row, { neuro: neuroOn, cardio: cardioOn });
                const items = dosesByCategory.find((g) => g.category === category)?.items ?? [];
                const catResp = categoryResponse(tx, category);
                if (readOnly && items.length === 0) return null;

                return (
                  <div
                    key={category}
                    data-testid={`treatment-row-${category}`}
                    className="flex flex-col gap-2.5 border-t-2 border-[var(--teal)]/40 pt-4 first:border-t-0 first:pt-0"
                  >
                    {/* Row 1: Category title (left) + Better / Same / Worse (right, once an item is added) */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span className="border-l-2 border-[var(--teal)] pl-2 text-xs font-bold uppercase tracking-wider text-[var(--ink)]">
                          {catHeading}
                        </span>
                        {sourceNote && (
                          <span className="text-hint font-normal text-[var(--muted)]">
                            {sourceNote}
                          </span>
                        )}
                      </div>
                      {items.length > 0 && (
                        <SegmentedChoice
                          ariaLabel={`${catHeading} response`}
                          disabled={readOnly}
                          value={catResp}
                          options={RESPONSE_OPTIONS}
                          onChange={(resp) => setCategoryResponse(category, resp)}
                        />
                      )}
                    </div>

                    {/* Row 2: Category pills (editable notes only) */}
                    {!readOnly && (
                      <CategoryChipList
                        category={category}
                        label={label}
                        items={row.items}
                        moreGroups={moreGroups}
                        selectedLower={selectedLower}
                        isMoreOpen={isMoreOpen}
                        onToggleMore={() => toggleMore(category)}
                        onToggleTreatment={toggleTreatment}
                        moreTestId={`treatment-more-${category}`}
                      />
                    )}

                    {/* Taping caution above Manual therapy dose blocks */}
                    {category === "Manual therapy" && tapingSelected && hasAllergy && (
                      <div
                        data-testid="taping-caution"
                        className="rounded-lg border border-[var(--amber)]/50 bg-[var(--amber-light)] px-3 py-2 text-xs text-[var(--amber-strong)]"
                      >
                        ⚠ Allergies on file — check adhesive/latex sensitivity before taping.
                      </div>
                    )}

                    {/* Selected treatments and doses directly inside this band */}
                    {items.length > 0 && (
                      <div
                        data-testid={`selected-category-${category}`}
                        className="divide-y divide-[var(--border)]/55 pl-2.5"
                      >
                        {items.map((dose) => {
                          const hasDetails = doseHasDetails(dose);
                          const isOpen = hasDetails
                            ? !collapsedDoseTypes.has(dose.type)
                            : openDoseTypes.has(dose.type);
                          const collapsedSummary =
                            !isOpen && hasDetails ? collapsedDoseSummary(dose) : "";
                          const isTyped = !findTreatment(dose.type);
                          const canonical = findTreatment(dose.type)?.full ?? dose.type;
                          const isJointMob = canonical === "Joint mobilisation";
                          const manualFields =
                            dose.category === "Manual therapy"
                              ? new Set(manualFieldsFor(canonical))
                              : null;
                          const showManualGrade = Boolean(
                            manualFields &&
                              (manualFields.has("grade") || dose.grade) &&
                              (!isJointMob ||
                                !dose.technique ||
                                dose.technique === "Maitland" ||
                                Boolean(dose.grade))
                          );
                          const showManualDuration = Boolean(
                            manualFields && (manualFields.has("duration") || dose.duration?.trim())
                          );
                          const showManualLocation = Boolean(
                            manualFields && (manualFields.has("location") || dose.location?.trim())
                          );
                          const showManualParameters = Boolean(
                            manualFields &&
                              (manualFields.has("parameters") || dose.parameters?.trim())
                          );
                          const showContraindications =
                            asksContraindicationCheck(dose) ||
                            Boolean(dose.contraindicationsChecked);
                          const modSettings =
                            dose.category === "Modality"
                              ? MODALITY_SETTINGS[dose.type]
                              : undefined;
                          const storedLines =
                            dose.category === "Therapeutic exercise"
                              ? dose.exercises !== undefined
                                ? dose.exercises
                                : exerciseLines(dose)
                              : [];
                          const usingStarter =
                            dose.category === "Therapeutic exercise" &&
                            storedLines.length === 0 &&
                            !readOnly &&
                            !dismissedStarter.has(dose.type);
                          const visibleLines: ExerciseLineV14[] = usingStarter
                            ? [{ name: "" }]
                            : storedLines;
                          const assistOpen =
                            Boolean(dose.assistance) || openAssistanceTypes.has(dose.type);

                          return (
                            <div
                              key={dose.type}
                              data-testid={`dose-slot-${dose.type}`}
                              className="flex flex-col gap-2 py-2.5 first:pt-2 last:pb-1"
                            >
                              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                                <span className="text-sm font-semibold text-[var(--ink)]">
                                  {dose.type}
                                </span>

                                {isTyped && (
                                  <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 text-hint font-medium text-[var(--muted)]">
                                    typed
                                  </span>
                                )}

                                {collapsedSummary && (
                                  <span
                                    data-testid={`dose-summary-${dose.type}`}
                                    className="text-xs text-[var(--muted)]"
                                  >
                                    {collapsedSummary}
                                  </span>
                                )}

                                {!readOnly && (
                                  <div className="ml-auto flex shrink-0 items-center gap-1.5">
                                    <Button
                                      type="button"
                                      aria-expanded={isOpen}
                                      aria-label={
                                        isOpen
                                          ? `Hide details for ${dose.type}`
                                          : `Show details for ${dose.type}`
                                      }
                                      onClick={() => {
                                        if (isOpen) {
                                          setCollapsedDoseTypes((prev) =>
                                            new Set(prev).add(dose.type)
                                          );
                                          setOpenDoseTypes((prev) => {
                                            if (!prev.has(dose.type)) return prev;
                                            const next = new Set(prev);
                                            next.delete(dose.type);
                                            return next;
                                          });
                                        } else {
                                          setCollapsedDoseTypes((prev) => {
                                            if (!prev.has(dose.type)) return prev;
                                            const next = new Set(prev);
                                            next.delete(dose.type);
                                            return next;
                                          });
                                          setOpenDoseTypes((prev) => new Set(prev).add(dose.type));
                                        }
                                      }}
                                      className={`${revealChipCls} min-h-8`}
                                    >
                                      {isOpen ? "Hide ▴" : "Details ▾"}
                                    </Button>
                                    <Button
                                      type="button"
                                      aria-label={`Remove ${dose.type}`}
                                      onClick={() => removeTreatment(dose.type)}
                                      className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-md px-1.5 text-xs text-[var(--muted)] hover:text-[var(--rust)]"
                                    >
                                      ✕
                                    </Button>
                                  </div>
                                )}
                              </div>

                              {isOpen && (
                                <div
                                  data-testid={`dose-panel-${dose.type}`}
                                  className={
                                    dose.category === "Therapeutic exercise"
                                      ? "grid grid-cols-1 gap-2.5 border-t border-[var(--border)]/55 pt-2.5 tab:grid-cols-2"
                                      : "grid grid-cols-1 gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--paper)] p-3 tab:grid-cols-2"
                                  }
                                >
                                  {dose.category === "Manual therapy" && (
                                    <>
                                      {isJointMob && (
                                        <div className="tab:col-span-2">
                                          <FieldLabel>Technique</FieldLabel>
                                          <div
                                            role="group"
                                            aria-label="Joint mobilisation technique"
                                            className="flex flex-wrap items-center gap-1.5"
                                          >
                                            {JOINT_MOB_TECHNIQUES.map((tech) => {
                                              const active = dose.technique === tech;
                                              return (
                                                <ChipButton
                                                  key={tech}
                                                  selected={active}
                                                  disabled={readOnly}
                                                  onClick={() =>
                                                    patchDose(dose.type, {
                                                      technique: active ? undefined : tech,
                                                    })
                                                  }
                                                >
                                                  {tech}
                                                </ChipButton>
                                              );
                                            })}
                                          </div>
                                        </div>
                                      )}

                                      {showManualGrade && (
                                        <div>
                                          <FieldLabel
                                            action={
                                              <ScaleKeyButton
                                                title="Maitland mobilisation grades (I–V)"
                                                rows={MAITLAND_SCALE_KEY}
                                              />
                                            }
                                          >
                                            Grade
                                          </FieldLabel>
                                          <SegmentedChoice
                                            ariaLabel={`${dose.type} grade`}
                                            disabled={readOnly}
                                            value={dose.grade}
                                            options={GRADE_OPTIONS}
                                            onChange={(grade) => patchDose(dose.type, { grade })}
                                          />
                                        </div>
                                      )}

                                      {showManualDuration && (
                                        <DurationField
                                          id={`dose-dur-${dose.type}`}
                                          ariaLabel={`${dose.type} duration`}
                                          value={dose.duration ?? ""}
                                          disabled={readOnly}
                                          placeholder="e.g. 5 min"
                                          className={showManualGrade ? undefined : "tab:col-span-2"}
                                          onChange={(duration) =>
                                            patchDose(dose.type, { duration })
                                          }
                                        />
                                      )}

                                      {showManualParameters && (
                                        <div
                                          className={
                                            showManualLocation ? undefined : "tab:col-span-2"
                                          }
                                        >
                                          <FieldLabel htmlFor={`dose-param-${dose.type}`}>
                                            {canonical === "Dry needling"
                                              ? "Retention / technique"
                                              : canonical === "Taping/KT"
                                                ? "Technique"
                                                : isJointMob
                                                  ? "Technique / glide"
                                                  : "Parameters"}
                                          </FieldLabel>
                                          <input
                                            id={`dose-param-${dose.type}`}
                                            type="text"
                                            disabled={readOnly}
                                            aria-label={`${dose.type} parameters`}
                                            value={dose.parameters ?? ""}
                                            onChange={(e) =>
                                              patchDose(dose.type, {
                                                parameters: e.target.value || undefined,
                                              })
                                            }
                                            placeholder={
                                              canonical === "Dry needling"
                                                ? "Retention e.g. brief / 5 min / 10 min"
                                                : canonical === "Taping/KT"
                                                  ? "Technique e.g. KT, rigid, unloading"
                                                  : isJointMob
                                                    ? "e.g. posterior glide, MWM 3×10, C5-6 SNAG"
                                                    : "e.g. technique / notes"
                                            }
                                            className={`${assessmentInputCls} bg-[var(--surface)]`}
                                          />
                                        </div>
                                      )}

                                      {showManualLocation && (
                                        <div
                                          className={
                                            showManualParameters || showManualGrade
                                              ? undefined
                                              : "tab:col-span-2"
                                          }
                                        >
                                          <FieldLabel htmlFor={`dose-loc-${dose.type}`}>
                                            Target / area
                                          </FieldLabel>
                                          <input
                                            id={`dose-loc-${dose.type}`}
                                            type="text"
                                            disabled={readOnly}
                                            aria-label={`${dose.type} location`}
                                            value={dose.location ?? ""}
                                            onChange={(e) =>
                                              patchDose(dose.type, {
                                                location: e.target.value || undefined,
                                              })
                                            }
                                            placeholder={
                                              canonical === "Dry needling"
                                                ? "e.g. upper trapezius, extensor carpi radialis"
                                                : canonical === "Manipulation"
                                                  ? "e.g. T4–T5, radiohumeral"
                                                  : "e.g. lateral epicondyle"
                                            }
                                            className={`${assessmentInputCls} bg-[var(--surface)]`}
                                          />
                                        </div>
                                      )}
                                    </>
                                  )}

                                  {dose.category === "Modality" && (() => {
                                    const primaryGroup = modSettings?.groups[0];
                                    const extraGroups = modSettings?.groups.slice(1) ?? [];
                                    const hasExtraSetting = extraGroups.some((grp) =>
                                      grp.options.some((opt) =>
                                        settingSelected(dose.parameters, opt)
                                      )
                                    );
                                    const extraOpen =
                                      hasExtraSetting || openMoreModalitySettings.has(dose.type);
                                    const visibleGroups = primaryGroup
                                      ? extraOpen
                                        ? [primaryGroup, ...extraGroups]
                                        : [primaryGroup]
                                      : [];
                                    return (
                                      <>
                                        <DurationField
                                          id={`dose-dur-${dose.type}`}
                                          ariaLabel={`${dose.type} duration`}
                                          value={dose.duration ?? ""}
                                          disabled={readOnly}
                                          placeholder="e.g. 10 min"
                                          onChange={(duration) =>
                                            patchDose(dose.type, { duration })
                                          }
                                        />

                                        <div>
                                          <FieldLabel htmlFor={`dose-loc-${dose.type}`}>
                                            Target / area
                                          </FieldLabel>
                                          <input
                                            id={`dose-loc-${dose.type}`}
                                            type="text"
                                            disabled={readOnly}
                                            aria-label={`${dose.type} location`}
                                            value={dose.location ?? ""}
                                            onChange={(e) =>
                                              patchDose(dose.type, {
                                                location: e.target.value || undefined,
                                              })
                                            }
                                            placeholder="e.g. lateral epicondyle"
                                            className={`${assessmentInputCls} bg-[var(--surface)]`}
                                          />
                                        </div>

                                        <div className="flex flex-col gap-2 tab:col-span-2">
                                          <FieldLabel htmlFor={`dose-param-${dose.type}`}>
                                            Settings (optional)
                                          </FieldLabel>
                                          {visibleGroups.length > 0 && (
                                            <div
                                              data-testid={`modality-settings-${dose.type}`}
                                              className="flex flex-col gap-1.5"
                                            >
                                              {visibleGroups.map((grp) => (
                                                <div
                                                  key={grp.label}
                                                  className="flex flex-wrap items-center gap-1.5"
                                                >
                                                  <span className="text-xs font-medium text-[var(--muted)]">
                                                    {grp.label}
                                                  </span>
                                                  {grp.options.map((opt) => (
                                                    <ChipButton
                                                      key={opt}
                                                      selected={settingSelected(
                                                        dose.parameters,
                                                        opt
                                                      )}
                                                      disabled={readOnly}
                                                      onClick={() => {
                                                        const next = toggleSetting(
                                                          dose.parameters,
                                                          grp,
                                                          opt
                                                        );
                                                        patchDose(dose.type, {
                                                          parameters: next || undefined,
                                                        });
                                                      }}
                                                    >
                                                      {opt}
                                                    </ChipButton>
                                                  ))}
                                                </div>
                                              ))}
                                              {extraGroups.length > 0 && !extraOpen && !readOnly && (
                                                <div>
                                                  <Button
                                                    type="button"
                                                    onClick={() =>
                                                      setOpenMoreModalitySettings((prev) =>
                                                        new Set(prev).add(dose.type)
                                                      )
                                                    }
                                                    className="text-xs font-medium text-[var(--muted)] transition-colors hover:text-[var(--teal-strong)]"
                                                  >
                                                    + more settings
                                                  </Button>
                                                </div>
                                              )}
                                            </div>
                                          )}
                                          <input
                                            id={`dose-param-${dose.type}`}
                                            type="text"
                                            disabled={readOnly}
                                            aria-label={`${dose.type} parameters`}
                                            value={dose.parameters ?? ""}
                                            onChange={(e) =>
                                              patchDose(dose.type, {
                                                parameters: e.target.value || undefined,
                                              })
                                            }
                                            placeholder={
                                              modSettings?.typedHint ??
                                              "e.g. intensity, mode or programme"
                                            }
                                            className={`${assessmentInputCls} bg-[var(--surface)]`}
                                          />
                                        </div>
                                      </>
                                    );
                                  })()}

                                  {dose.category === "Therapeutic exercise" && (
                                    <>
                                      <div className="flex flex-col gap-2.5 tab:col-span-2">
                                        <div className="flex flex-col gap-2.5">
                                          {visibleLines.map((line, idx) => {
                                            const patchLine = (patch: Partial<ExerciseLineV14>) => {
                                              if (usingStarter) {
                                                setDismissedStarter((prev) => {
                                                  if (!prev.has(dose.type)) return prev;
                                                  const next = new Set(prev);
                                                  next.delete(dose.type);
                                                  return next;
                                                });
                                                updateExerciseLines(dose.type, () => [
                                                  { name: "", ...patch },
                                                ]);
                                              } else {
                                                updateExerciseLines(dose.type, (lines) =>
                                                  lines.map((l, i) =>
                                                    i === idx ? { ...l, ...patch } : l
                                                  )
                                                );
                                              }
                                            };

                                            const removeLine = () => {
                                              if (usingStarter) {
                                                setDismissedStarter((prev) =>
                                                  new Set(prev).add(dose.type)
                                                );
                                                return;
                                              }
                                              const removed = storedLines[idx];
                                              const willBeEmpty = storedLines.length <= 1;
                                              if (willBeEmpty) {
                                                setDismissedStarter((prev) =>
                                                  new Set(prev).add(dose.type)
                                                );
                                              }
                                              updateExerciseLines(dose.type, (lines) =>
                                                lines.filter((_, i) => i !== idx)
                                              );
                                              if (removed) {
                                                notifyRemove(
                                                  removed.name.trim() || `Exercise ${idx + 1}`,
                                                  () => {
                                                    setDismissedStarter((prev) => {
                                                      if (!prev.has(dose.type)) return prev;
                                                      const next = new Set(prev);
                                                      next.delete(dose.type);
                                                      return next;
                                                    });
                                                    updateExerciseLines(dose.type, (lines) => {
                                                      const copy = [...lines];
                                                      copy.splice(
                                                        Math.min(idx, copy.length),
                                                        0,
                                                        removed
                                                      );
                                                      return copy;
                                                    });
                                                  }
                                                );
                                              }
                                            };

                                            return (
                                              <ExerciseCard
                                                key={idx}
                                                doseType={dose.type}
                                                idx={idx}
                                                line={line}
                                                readOnly={readOnly}
                                                onProgram={onProgram}
                                                exerciseNameSuggestions={exerciseNameSuggestions}
                                                clinicLibrary={clinicLibrary}
                                                homeMoreOpen={openHomeMore.has(`${dose.type}:${idx}`)}
                                                onOpenHomeMore={() =>
                                                  setOpenHomeMore((prev) =>
                                                    new Set(prev).add(`${dose.type}:${idx}`)
                                                  )
                                                }
                                                onPatch={patchLine}
                                                onRemove={removeLine}
                                              />
                                            );
                                          })}
                                        </div>

                                        {!readOnly && (
                                          <div>
                                            <Button
                                              type="button"
                                              onClick={() => {
                                                setDismissedStarter((prev) => {
                                                  if (!prev.has(dose.type)) return prev;
                                                  const next = new Set(prev);
                                                  next.delete(dose.type);
                                                  return next;
                                                });
                                                if (usingStarter) {
                                                  updateExerciseLines(dose.type, () => [
                                                    { name: "" },
                                                    { name: "" },
                                                  ]);
                                                } else {
                                                  updateExerciseLines(dose.type, (lines) => [
                                                    ...lines,
                                                    { name: "" },
                                                  ]);
                                                }
                                              }}
                                              className="w-full min-h-9 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-label font-medium text-[var(--muted)] transition-colors hover:border-[var(--teal)] hover:text-[var(--teal-strong)]"
                                            >
                                              + Exercise
                                            </Button>
                                          </div>
                                        )}
                                      </div>

                                      <div className="tab:col-span-2">
                                        <FieldLabel>RPE / intensity</FieldLabel>
                                        <div
                                          role="group"
                                          aria-label={`${dose.type} RPE`}
                                          className="flex flex-wrap items-center gap-1.5"
                                        >
                                          {RPE_OPTIONS.map((opt) => {
                                            const val = Number(opt.key);
                                            const active = dose.rpe === val;
                                            return (
                                              <ChipButton
                                                key={opt.key}
                                                selected={active}
                                                disabled={readOnly}
                                                onClick={() =>
                                                  patchDose(dose.type, {
                                                    rpe: active ? undefined : val,
                                                  })
                                                }
                                              >
                                                {opt.label}
                                              </ChipButton>
                                            );
                                          })}
                                        </div>
                                      </div>

                                      <div className="tab:col-span-2">
                                        {assistOpen ? (
                                          <>
                                            <FieldLabel
                                              action={
                                                !readOnly && !dose.assistance ? (
                                                  <InlinePlusToggle
                                                    open
                                                    label="Assistance"
                                                    onToggle={() =>
                                                      setOpenAssistanceTypes((prev) => {
                                                        const next = new Set(prev);
                                                        next.delete(dose.type);
                                                        return next;
                                                      })
                                                    }
                                                  />
                                                ) : undefined
                                              }
                                            >
                                              Assistance
                                            </FieldLabel>
                                            <div
                                              role="group"
                                              aria-label={`${dose.type} assistance`}
                                              className="flex flex-wrap items-center gap-1.5"
                                            >
                                              {ASSISTANCE_OPTIONS.map((opt) => {
                                                const active = dose.assistance === opt.key;
                                                return (
                                                  <ChipButton
                                                    key={opt.key}
                                                    selected={active}
                                                    disabled={readOnly}
                                                    onClick={() =>
                                                      patchDose(dose.type, {
                                                        assistance: active ? undefined : opt.key,
                                                      })
                                                    }
                                                  >
                                                    {opt.label}
                                                  </ChipButton>
                                                );
                                              })}
                                            </div>
                                          </>
                                        ) : (
                                          !readOnly && (
                                            <InlinePlusToggle
                                              open={false}
                                              label="Assistance"
                                              onToggle={() =>
                                                setOpenAssistanceTypes((prev) =>
                                                  new Set(prev).add(dose.type)
                                                )
                                              }
                                            />
                                          )
                                        )}
                                      </div>
                                    </>
                                  )}

                                  {showContraindications && (
                                    <div
                                      data-testid={`dose-contra-${dose.type}`}
                                      className="flex flex-wrap items-center gap-x-2.5 gap-y-1 tab:col-span-2"
                                    >
                                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--ink)]">
                                        <input
                                          type="checkbox"
                                          disabled={readOnly}
                                          checked={Boolean(dose.contraindicationsChecked)}
                                          onChange={(e) =>
                                            patchDose(dose.type, {
                                              contraindicationsChecked:
                                                e.target.checked || undefined,
                                            })
                                          }
                                          className="h-4 w-4 rounded border-[var(--border)] accent-[var(--teal)]"
                                        />
                                        Contraindications checked
                                      </label>
                                      {contraAlertText && (
                                        <span
                                          data-testid={`dose-contra-alerts-${dose.type}`}
                                          className="text-hint text-[var(--muted)]"
                                        >
                                          {contraAlertText}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Therapeutic exercise band footer: "+ Add another type" above divider, HEP footer below */}
                    {category === "Therapeutic exercise" && (
                      <>
                        {!readOnly && items.length > 0 && (
                          <div className="flex flex-col gap-2 pl-2.5">
                            <div className="flex justify-end">
                              <Button
                                type="button"
                                data-testid="exercise-add-another-btn"
                                onClick={() => setExerciseAddAnotherOpen((v) => !v)}
                                className={revealChipCls}
                              >
                                {exerciseAddAnotherOpen ? "Close types" : "+ Add another type"}
                              </Button>
                            </div>
                            {exerciseAddAnotherOpen && (
                              <div
                                data-testid="exercise-add-another-picker"
                                className="rounded-xl border border-[var(--border)] bg-[var(--paper)] p-2.5"
                              >
                                <CategoryChipList
                                  category="Therapeutic exercise"
                                  label="Add another exercise type"
                                  items={row.items}
                                  moreGroups={moreGroups}
                                  selectedLower={selectedLower}
                                  isMoreOpen={exerciseAddMoreOpen}
                                  onToggleMore={() => setExerciseAddMoreOpen((v) => !v)}
                                  onToggleTreatment={(cat, full) => {
                                    const wasSelected = selectedLower.has(full.toLowerCase());
                                    toggleTreatment(cat, full);
                                    if (!wasSelected) {
                                      setExerciseAddAnotherOpen(false);
                                      setExerciseAddMoreOpen(false);
                                    }
                                  }}
                                  moreTestId="treatment-more-Therapeutic exercise-bottom"
                                />
                              </div>
                            )}
                          </div>
                        )}

                        {(anyForHep || patientId) && (
                          <div
                            data-testid="hep-footer"
                            className="flex flex-col gap-2 border-t border-[var(--border)]/70 pt-2.5 pl-2.5"
                          >
                            {anyForHep && (
                              <div data-testid="home-advice">
                                <FieldLabel htmlFor="hep-adherence-barrier">
                                  What may get in the way at home
                                </FieldLabel>
                                <input
                                  id="hep-adherence-barrier"
                                  type="text"
                                  disabled={readOnly}
                                  value={payload.hep.adherenceBarrier ?? ""}
                                  onChange={(e) => {
                                    const v = e.target.value;
                                    onChange((prev) => {
                                      const hep = { ...prev.hep };
                                      if (v.trim()) hep.adherenceBarrier = v;
                                      else delete hep.adherenceBarrier;
                                      return { ...prev, hep };
                                    });
                                  }}
                                  placeholder="e.g. no time in the morning, no space"
                                  className={`${assessmentInputCls} bg-[var(--surface)]`}
                                />
                              </div>
                            )}

                            {patientId && (
                              <div
                                className="flex flex-col gap-2"
                                data-testid="home-program-tools"
                              >
                                {clinic && (
                                  <HomeProgramNoteLine
                                    patientId={patientId}
                                    startDate={visitDate ?? null}
                                  />
                                )}
                                <div className="flex flex-wrap items-center gap-2">
                                  {homeLines.length > 0 && (
                                    <CreateHomeProgramButton
                                      patientId={patientId}
                                      lines={homeLines}
                                      startDate={visitDate ?? null}
                                      canLink={!readOnly}
                                      label="Review and save to HEP"
                                      accent
                                      onLink={linkExercises}
                                    />
                                  )}
                                  {!readOnly && (
                                    <ImportExercisesButton
                                      patientId={patientId}
                                      existing={allExerciseLines}
                                      onImport={applyImported}
                                    />
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}

              {/* Fourth band: Limits & precautions (always visible on editable notes; only filled values when read-only) */}
              {(!readOnly || loadCount > 0) && (
                <div
                  data-testid="limits-band"
                  className="flex flex-col gap-2.5 border-t-2 border-[var(--teal)]/40 pt-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="border-l-2 border-[var(--teal)] pl-2 text-xs font-bold uppercase tracking-wider text-[var(--ink)]">
                      Limits & precautions
                    </span>
                    {!readOnly && (
                      <Button
                        type="button"
                        onClick={() => setShowAllLoadFields((v) => !v)}
                        className={revealChipSmCls}
                      >
                        {showAllLoadFields ? "Fewer load fields" : "+ All load fields"}
                      </Button>
                    )}
                  </div>

                  <div data-testid="load-management-panel" className="space-y-2.5 pl-2.5">
                    {!readOnly && pathwayHasLimits && (
                      <div data-testid="pathway-limits" className="rounded-lg bg-[var(--paper)] px-3 py-2 text-sm text-[var(--ink)]">
                        {pathwayLimits.length > 0 && (
                          <ul className="mb-1 space-y-0.5">{pathwayLimits.map((l) => <li key={l.id}>{limitLine(l)}</li>)}</ul>
                        )}
                        <p className="text-caption text-[var(--muted)]">Weight-bearing, knee bend and brace limits are set on the ACL card, under Limits now.</p>
                      </div>
                    )}
                    {!readOnly && prevLoadText && loadCount === 0 && prevLoad && (
                      <div
                        data-testid="load-management-last"
                        className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-[var(--border)] bg-[var(--paper)]/70 px-3 py-2 text-xs text-[var(--muted)]"
                      >
                        <span>
                          <strong className="font-semibold text-[var(--ink)]">last:</strong>{" "}
                          {prevLoadText}
                        </span>
                        <Button
                          type="button"
                          onClick={() => patchLoad({ ...prevLoad })}
                          className="rounded-full border border-[var(--teal)] bg-[var(--surface)] px-2.5 py-0.5 text-xs font-semibold text-[var(--teal)] hover:bg-[var(--teal-mist)]"
                        >
                          Keep
                        </Button>
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 tab:grid-cols-2">
                      {showLoad("weightBearing") && (
                        <div>
                          <FieldLabel>Weight-bearing status</FieldLabel>
                          <div
                            className="flex flex-wrap gap-1.5"
                            role="group"
                            aria-label="Weight-bearing status"
                          >
                            {WB_OPTIONS.map((wb) => (
                              <ChipButton
                                key={wb}
                                selected={tx.loadManagement?.weightBearing === wb}
                                disabled={readOnly}
                                onClick={() =>
                                  patchLoad({
                                    weightBearing:
                                      tx.loadManagement?.weightBearing === wb ? undefined : wb,
                                  })
                                }
                              >
                                {wb}
                              </ChipButton>
                            ))}
                          </div>
                        </div>
                      )}

                      {showLoad("motionPermission") && (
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
                      )}

                      {showLoad("sling") && (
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
                      )}

                      {showLoad("romLimit") && (
                        <div>
                          <FieldLabel htmlFor="lm-rom-limit">ROM limit</FieldLabel>
                          <input
                            id="lm-rom-limit"
                            type="text"
                            disabled={readOnly}
                            value={tx.loadManagement?.romLimit ?? ""}
                            onChange={(e) => patchLoad({ romLimit: e.target.value || undefined })}
                            placeholder="e.g. 0–110° pain-free"
                            className={assessmentInputCls}
                          />
                        </div>
                      )}

                      {showLoad("brace") && (
                        <div>
                          <FieldLabel htmlFor="lm-brace">Brace</FieldLabel>
                          <input
                            id="lm-brace"
                            type="text"
                            disabled={readOnly}
                            value={tx.loadManagement?.brace ?? ""}
                            onChange={(e) => patchLoad({ brace: e.target.value || undefined })}
                            placeholder={bracePlaceholder}
                            className={assessmentInputCls}
                          />
                        </div>
                      )}

                      {Boolean(tx.loadManagement?.liftCap) && (
                        <div>
                          <FieldLabel htmlFor="lm-lift-cap">Lifting / weight cap</FieldLabel>
                          <input
                            id="lm-lift-cap"
                            type="text"
                            disabled={readOnly}
                            value={tx.loadManagement?.liftCap ?? ""}
                            onChange={(e) => patchLoad({ liftCap: e.target.value || undefined })}
                            placeholder="e.g. no lifting > 5 kg"
                            className={assessmentInputCls}
                          />
                        </div>
                      )}

                      {(isTendonCtx || hasTendonData || (!readOnly && showAllLoadFields)) && (
                        <>
                          {(!readOnly || Boolean(tx.loadManagement?.painCeiling)) && (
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
                          )}

                          {(!readOnly || Boolean(tx.loadManagement?.volumeCap)) && (
                            <div>
                              <FieldLabel htmlFor="lm-volume-cap">Load / volume cap</FieldLabel>
                              <input
                                id="lm-volume-cap"
                                type="text"
                                disabled={readOnly}
                                value={tx.loadManagement?.volumeCap ?? ""}
                                onChange={(e) =>
                                  patchLoad({ volumeCap: e.target.value || undefined })
                                }
                                placeholder="e.g. Heavy slow 3×/wk; avoid plyos if next-day AM pain ↑"
                                className={assessmentInputCls}
                              />
                            </div>
                          )}
                        </>
                      )}

                      {showLoad("restrictions") && (
                        <div className="tab:col-span-2">
                          <FieldLabel htmlFor="lm-restrictions">
                            Restrictions & precautions
                          </FieldLabel>
                          <input
                            id="lm-restrictions"
                            type="text"
                            disabled={readOnly}
                            value={tx.loadManagement?.restrictions ?? ""}
                            onChange={(e) =>
                              patchLoad({ restrictions: e.target.value || undefined })
                            }
                            placeholder={restrictionsPlaceholder}
                            className={assessmentInputCls}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* "Or write today's treatment" — open directly under bands until a treatment is added */}
          {inlineWriteNotesOpen && (
            <FieldRow label="Or write today's treatment" htmlFor="tx-notes">
              <textarea
                ref={notesRef}
                id="tx-notes"
                rows={2}
                value={tx.notes ?? ""}
                onChange={(e) => setTreatmentText('notes', e.target.value)}
                placeholder="e.g. Mobilised R knee, IFC to lumbar spine 15 min, taught quad sets"
                className={`${assessmentInputCls} max-w-[75ch] field-sizing-content min-h-[3.25rem] max-h-36 resize-none overflow-y-auto`}
              />
            </FieldRow>
          )}
        </Block>
      )}
      {/* 3. Response & load */}
      <Block title="Response & load" testId="tx-block-response-load">
        <div>
          <FieldRow label="Visit response">
            <SegmentedChoice
              ariaLabel="Visit response"
              disabled={readOnly}
              value={sessionResp}
              options={RESPONSE_OPTIONS}
              onChange={setSessionResponse}
            />
          </FieldRow>
        </div>
      </Block>

      {/* 4. Advice given: its own box, so it is never mixed with what was done or how it went */}
      {(!readOnly || Boolean(tx.adviceGiven?.trim())) && (
        <Block title="Advice given" testId="tx-block-advice">
          <textarea
            id="tx-advice"
            aria-label="Advice given"
            rows={2}
            disabled={readOnly}
            value={tx.adviceGiven ?? ''}
            onChange={(e) => setTreatmentText('adviceGiven', e.target.value)}
            placeholder="e.g. Hot pack 10 min twice a day; avoid sitting over 30 min"
            className={`${assessmentInputCls} max-w-[75ch] field-sizing-content min-h-[3.25rem] max-h-36 resize-none overflow-y-auto`}
          />
        </Block>
      )}

      {/* 5. Notes — hidden while "Or write today's treatment" is showing */}
      {!inlineWriteNotesOpen && (!readOnly || bottomNotesOpen) && (
        <Block title="Notes" testId="tx-block-notes">
          {bottomNotesOpen ? (
            <FieldRow
              label="Treatment notes"
              htmlFor="tx-notes"
              testId="tx-notes-panel"
              highlighted={isHighlighted('tx-notes-panel')}
              action={
                !readOnly ? (
                  <InlinePlusToggle
                    open
                    label="Notes"
                    count={tx.notes?.trim() ? 1 : 0}
                    onToggle={() => setShowNotes(false)}
                  />
                ) : undefined
              }
            >
              <textarea
                ref={notesRef}
                id="tx-notes"
                rows={2}
                disabled={readOnly}
                value={tx.notes ?? ''}
                onChange={(e) => setTreatmentText('notes', e.target.value)}
                placeholder="e.g. Tolerated well; stairs less painful after taping"
                className={`${assessmentInputCls} max-w-[75ch] field-sizing-content min-h-[3.25rem] max-h-36 resize-none overflow-y-auto`}
              />
            </FieldRow>
          ) : (
            <FieldRow label="Treatment notes">
              <InlinePlusToggle
                open={false}
                label="Notes"
                count={tx.notes?.trim() ? 1 : 0}
                onToggle={() => {
                  setShowNotes(true);
                  reveal('tx-notes-panel', { focusFirst: true });
                }}
              />
            </FieldRow>
          )}
        </Block>
      )}
    </div>
  );
}
