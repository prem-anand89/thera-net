import { useQuickFold } from './QuickView';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/Button';
import { pillSmAccent, pillSmNeutral } from '@/components/ui';
import {
  activitiesOf,
  ACTIVITY_GROUPS,
  AGGRAVATING_BY_REGION,
  aggravatingOptionsFor,
  bandFromExact,
  CARDIO_SYMPTOM_OPTIONS,
  deriveSinceFromIsoDate,
  EASING_OPTIONS,
  EPISODE_OPTIONS,
  HEAD_FACE_PROBLEMS,
  INTERNAL_LOCATIONS,
  isSurgeryAtComplaintSite,
  MEDICAL_ONSET_QUICK_PICKS,
  NON_MECHANICAL_TRIGGERS,
  OCCUPATION_OPTIONS,
  ONSET_UI_OPTIONS,
  onsetUiKeyOf,
  parsePresentingProblem,
  PSYCHOSOCIAL_ITEMS,
  sideOptionsFor,
  SPORT_LEVEL_OPTIONS,
  SURG_CATS,
  surgCategoryForRegion,
  SURGERY_TO_TEMPLATE,
  surgeryCategoryMatchesRegion,
  surgRegionOf,
  SYMPTOM_OPTIONS,
  SYSTEMIC_GROUPS,
  TEMPLATE_LABELS,
  TREND_OPTIONS,
  withActivities,
  WORSE_TIME_OPTIONS,
  SIDE_OPTIONS,
  type OnsetUiKey,
  type PresentingSuggestion,
} from '@/domain/assessment/catalogs';
import {
  canAddArea,
  cleanAreas,
  COMPLAINT_AREAS,
  MIDLINE_SEGMENTS,
} from '@/domain/assessment/complaintAreas';
import {
  headFaceProblemsFor,
  promoteAreaToPrimary,
  secondaryFromArea,
  tidyRadiation,
  withPrimaryAreas,
  withSecondaryAreas,
} from '@/domain/assessment/complaintSiteEdit';
import type {
  AssessmentPayloadV14,
  ChiefComplaintV14,
  ComplaintAreaKey,
  HeadFaceProblem,
  NonMechanicalTrigger,
  PainProfileV14,
  RegionKey,
  SecondaryComplaintV14,
  Side,
  TrackedSymptomV14,
  SinceUnit,
  TemplateIdV14,
} from '@/domain/assessment/payload';
import { regionLabel } from '@/domain/assessment/regions';
import { chiefComplaintSentence } from '@/domain/assessment/sentences/chiefComplaint';
import { firstAreaMentioned } from '@/domain/assessment/sentences/complaintSite';
import { dmy, sinceExactText, sinceText } from '@/domain/assessment/sentences/secondary';
import { isSurgeryElsewhere, moveSurgeryToHistory } from '@/domain/assessment/surgeryPlacement';
import { clinicToday } from '@/domain/clinicRegion';
import {
  assessmentInputCls,
  assessmentSelectCls,
  Block,
  ChipButton,
  FieldLabel,
  InlinePlusToggle,
  NrsStrip,
  SegmentedChoice,
  FieldRow,
  revealChipCls,
  revealChipSmCls,
} from './AssessmentControls';
import { handleNumberEnterNav, useUndoRemove } from './AssessmentRefinements';
import { isAbdominalComplaint, withAreaSpot } from '@/domain/assessment/areaSpots';
import { ComplaintAreaPicker, RadiatesToRow } from './ComplaintAreaPicker';
import { DurationInput, FIRST_STARTED_UNITS } from './DurationInput';
import { PartialDateLine } from './PartialDateLine';
import { OutcomeMeasuresBlock } from './OutcomeMeasuresBlock';
import { isAclPathwayEnabled } from '@/domain/sports/aclSwitch';
import { CheckupCard, CheckupChoice } from './CheckupCard';

/** Side choices: a midline main area (spine, head, trunk) also offers Central. */
function sideChoices(
  areas: readonly ComplaintAreaKey[],
  region: string | undefined,
  current?: Side
) {
  if (!areas.length) return sideOptionsFor(region, current);
  const midline = MIDLINE_SEGMENTS.has(COMPLAINT_AREAS[areas[0]].segment);
  const base: Side[] = midline
    ? ['Left', 'Right', 'Bilateral', 'Central', 'N/A']
    : [...SIDE_OPTIONS];
  if (current && !base.includes(current)) base.splice(base.length - 1, 0, current);
  return base;
}

function toggleInList<T extends string>(list: readonly T[] | undefined, item: T): T[] {
  const cur = list ?? [];
  return cur.includes(item) ? cur.filter((x) => x !== item) : [...cur, item];
}

function emptyPainProfile(): PainProfileV14 {
  return { nrs: {}, aggravating: [], easing: [] };
}

const SECONDARY_RELATION = [
  { key: 'Compensatory' as const, label: 'Compensatory' },
  { key: 'Referred' as const, label: 'Referred' },
  { key: 'Unrelated' as const, label: 'Unrelated' },
];

const SYS_DURATION_OPTIONS = ['Days', 'Weeks', 'Months', 'Years'] as const;
const SYS_FREQ_OPTIONS = ['Constant', 'Intermittent', 'Occasional'] as const;

/** A chip list plus any chosen values it does not offer (picked in FM Card 1), so every choice can be seen and undone. */
const withChosen = (
  offered: readonly string[],
  chosen: readonly string[] | undefined
): string[] => [...offered, ...(chosen ?? []).filter((m) => !offered.includes(m))];

export function ChiefComplaintSection({
  payload,
  onChange,
  readOnly,
  previous,
  intakeCondition,
  today,
  athlete,
}: {
  payload: AssessmentPayloadV14;
  onChange: (updater: (prev: AssessmentPayloadV14) => AssessmentPayloadV14) => void;
  readOnly: boolean;
  /** Latest earlier completed assessment (read-only reference for NRS "last: …"). */
  previous?: AssessmentPayloadV14 | null;
  /** The patient's condition from intake; offered as a one-tap suggestion while Presenting problem is empty. */
  intakeCondition?: string | null;
  /** Clinic date (YYYY-MM-DD) used to stamp `firstEpisodeAsOf` when First started is edited. */
  today?: string;
  /** The athlete profile in one line; while it is there, sport and level are not asked again. */
  athlete?: string;
}) {
  const asOfDate = today ?? clinicToday({});
  const notifyRemove = useUndoRemove();
  const cc = payload.chiefComplaint;
  const prevNrs = previous?.chiefComplaint.painProfile?.nrs;
  const cardioOn = Boolean(payload.lenses?.cardio);
  const internalOn = Boolean(payload.lenses?.internal);
  const carried = !readOnly ? payload.chiefComplaintCarried : undefined;

  // Local UI disclosure states — never stored in payload (untouched means absent).
  const [editingCarried, setEditingCarried] = useState(false);
  const [surgElsewhere, setSurgElsewhere] = useState(false);
  const [dismissedTemplates, setDismissedTemplates] = useState<Set<TemplateIdV14>>(() => new Set());
  const [showFirstStarted, setShowFirstStarted] = useState(false);
  const [injuryDateOpen, setInjuryDateOpen] = useState(false);
  const [surgeryDateOpen, setSurgeryDateOpen] = useState(false);
  const [openSecDateIds, setOpenSecDateIds] = useState<Set<string>>(() => new Set());
  const [openSecFirstIds, setOpenSecFirstIds] = useState<Set<string>>(() => new Set());
  const [openSecWorstIds, setOpenSecWorstIds] = useState<Set<string>>(() => new Set());
  const [showBestWorst, setShowBestWorst] = useState(false);
  const [showAggOther, setShowAggOther] = useState(false);
  const [showNonMech, setShowNonMech] = useState(false);
  const [showTracked, setShowTracked] = useState(false);
  const [customTrackedText, setCustomTrackedText] = useState('');
  const [showEasing, setShowEasing] = useState(false);
  const [showPainMore, setShowPainMore] = useState(false);
  const [sysOpenManual, setSysOpenManual] = useState(false);
  const [showSysDetail, setShowSysDetail] = useState(false);
  const [showSecondary, setShowSecondary] = useState(false);
  const [openSecMoreIds, setOpenSecMoreIds] = useState<Set<string>>(() => new Set());
  const [collapsedSecIds, setCollapsedSecIds] = useState<Set<string>>(() => new Set());
  const [showPsych, setShowPsych] = useState(false);
  const [showWork, setShowWork] = useState(false);
  const [showSubjNotes, setShowSubjNotes] = useState(false);
  const presentingRef = useRef<HTMLTextAreaElement>(null);

  const showFullForm = !carried || editingCarried;

  // Auto-grow the Presenting problem textarea with its content (minimum 2 rows).
  useEffect(() => {
    const el = presentingRef.current;
    if (!el || !showFullForm) return;
    el.style.height = 'auto';
    if (el.scrollHeight > 0) {
      el.style.height = `${el.scrollHeight}px`;
    }
  }, [cc.presentingProblem, showFullForm]);

  function updateCC(patch: Partial<ChiefComplaintV14>) {
    onChange((prev) => ({
      ...prev,
      chiefComplaint: { ...prev.chiefComplaint, ...patch },
    }));
  }

  function updatePain(updater: (pp: PainProfileV14) => PainProfileV14) {
    onChange((prev) => ({
      ...prev,
      chiefComplaint: {
        ...prev.chiefComplaint,
        painProfile: updater(prev.chiefComplaint.painProfile ?? emptyPainProfile()),
      },
    }));
  }

  // ---- Presenting problem suggestions (one-tap chips; nothing stored until tapped) ----
  const suggestions = useMemo(() => {
    const parsed = parsePresentingProblem(cc.presentingProblem ?? '');
    return parsed.filter((s) => {
      // The region is offered as an area instead (areaSuggestion below).
      if (s.kind === 'region') return false;
      if (s.kind === 'side') return cc.side !== s.val;
      if (s.kind === 'onset') return cc.onset !== s.val;
      if (s.kind === 'since') {
        if (s.val === 'Years') return cc.since !== 'Years';
        const [nStr, u] = s.val.split('|');
        return !(cc.sinceExact?.n === Number(nStr) && cc.sinceExact?.unit === u);
      }
      return true;
    });
  }, [cc.presentingProblem, cc.side, cc.onset, cc.since, cc.sinceExact]);

  // ---- Complaint areas (complaint-areas plan rev 2) ----
  const areas = cleanAreas(cc.complaintAreas);
  const primarySymptoms = cc.primaryComplaint ?? [];
  const radiating = primarySymptoms.includes('Radiating pain');
  /** Destinations count toward the 3-segment cap only while Radiating pain is selected. */
  const capDests = radiating ? cleanAreas(cc.radiatesTo) : [];
  const hasSite = areas.length > 0 || Boolean(cc.anatomicalRegion);

  /** The area the typed text names, offered while it can join the complaint. */
  const mentioned = firstAreaMentioned(cc.presentingProblem ?? '');
  const areaSuggestion =
    mentioned && !areas.includes(mentioned) && canAddArea(areas, capDests, mentioned).ok
      ? mentioned
      : undefined;

  function setPrimaryAreas(next: ComplaintAreaKey[]) {
    onChange((prev) => {
      const curCC = prev.chiefComplaint;
      const nextCC = withPrimaryAreas(curCC, next);
      const nextRegion = nextCC.anatomicalRegion ?? '';
      // Keep surgery category in sync while After surgery is open (unless "Surgery elsewhere?")
      if (curCC.onset === 'Post-Surgical' && !surgElsewhere && nextRegion) {
        const autoCat = surgCategoryForRegion(nextRegion);
        if (
          autoCat &&
          (!curCC.postSurgical?.category ||
            !surgeryCategoryMatchesRegion(curCC.postSurgical.category, nextRegion))
        ) {
          nextCC.postSurgical = { ...curCC.postSurgical, category: autoCat, procedure: undefined };
        }
      }
      return { ...prev, chiefComplaint: nextCC };
    });
  }

  function addAreaAsSecondary(area: ComplaintAreaKey) {
    onChange((prev) => ({
      ...prev,
      chiefComplaint: {
        ...prev.chiefComplaint,
        secondaryComplaints: [
          ...(prev.chiefComplaint.secondaryComplaints ?? []),
          secondaryFromArea(crypto.randomUUID(), area),
        ],
      },
    }));
    setShowSecondary(true);
  }

  function makeAreaPrimary(area: ComplaintAreaKey) {
    const before = payload.chiefComplaint;
    onChange((prev) => ({
      ...prev,
      chiefComplaint: promoteAreaToPrimary(prev.chiefComplaint, area, crypto.randomUUID()),
    }));
    if (areas.length || cc.anatomicalRegion) setShowSecondary(true);
    notifyRemove(
      'the previous primary complaint to secondary',
      () => onChange((prev) => ({ ...prev, chiefComplaint: before })),
      'Moved'
    );
  }

  function applySuggestion(s: PresentingSuggestion) {
    if (readOnly) return;
    if (s.kind === 'side') {
      updateCC({ side: s.val as Side });
    } else if (s.kind === 'onset') {
      handleOnsetUiSelect(onsetUiKeyOf(s.val, undefined));
    } else if (s.kind === 'since') {
      if (s.val === 'Years') {
        updateCC({ since: 'Years', sinceExact: undefined, sinceDerivedFrom: undefined });
      } else {
        const [nStr, unit] = s.val.split('|') as [string, SinceUnit];
        const n = Number(nStr);
        if (n > 0) {
          updateCC({
            since: bandFromExact(n, unit),
            sinceExact: { n, unit },
            sinceDerivedFrom: undefined,
          });
        }
      }
    }
  }

  function applyAreaSuggestion() {
    if (readOnly || !areaSuggestion) return;
    setPrimaryAreas([...areas, areaSuggestion]);
  }

  function applyAllSuggestions() {
    applyAreaSuggestion();
    for (const s of suggestions) applySuggestion(s);
  }

  // ---- Head / Face ----
  const showHeadFace = areas.length
    ? areas.includes('head') || areas.includes('face')
    : cc.anatomicalRegion === 'Head / Face';
  const headFaceChoices = areas.length
    ? headFaceProblemsFor(areas, HEAD_FACE_PROBLEMS)
    : HEAD_FACE_PROBLEMS;

  const headFaceLabel =
    areas.includes('head') === areas.includes('face')
      ? 'Head / face problem'
      : areas.includes('head')
        ? 'Head problem'
        : 'Face problem';

  function toggleHeadFaceProblem(problem: HeadFaceProblem) {
    onChange((prev) => {
      const curCC = prev.chiefComplaint;
      const cur = curCC.headFaceProblems ?? [];
      const adding = !cur.includes(problem);
      const nextProblems = adding ? [...cur, problem] : cur.filter((x) => x !== problem);
      let nextSys = curCC.systemicSymptoms;
      // Spec 3.1: Dizziness / vertigo and systemic "Dizziness / motion intolerance" stay in step (one fact)
      if (problem === 'Dizziness / vertigo') {
        const sys = curCC.systemicSymptoms ?? [];
        const label = 'Dizziness / motion intolerance';
        nextSys = adding
          ? sys.includes(label)
            ? sys
            : [...sys, label]
          : sys.filter((x) => x !== label);
      }
      return {
        ...prev,
        chiefComplaint: {
          ...curCC,
          headFaceProblems: nextProblems.length ? nextProblems : undefined,
          ...(nextSys !== undefined
            ? { systemicSymptoms: nextSys.length ? nextSys : undefined }
            : {}),
        },
      };
    });
  }

  // ---- Onset, Injury, Post-Surgical & derived Since ----
  const postOpAtSite = isSurgeryAtComplaintSite(cc);

  function handleOnsetUiSelect(nextKey: OnsetUiKey | undefined) {
    const nextOnset: ChiefComplaintV14['onset'] =
      nextKey === 'Sudden:Injury' || nextKey === 'Sudden:Medical' ? 'Sudden' : nextKey;
    const nextCause: ChiefComplaintV14['suddenCause'] =
      nextKey === 'Sudden:Medical' ? 'Medical' : undefined;
    onChange((prev) => {
      const curCC = prev.chiefComplaint;
      const nextCC: ChiefComplaintV14 = { ...curCC, onset: nextOnset };
      if (nextCause) nextCC.suddenCause = nextCause;
      else delete nextCC.suddenCause;

      if (curCC.sinceDerivedFrom && nextOnset !== curCC.onset) {
        delete nextCC.since;
        delete nextCC.sinceExact;
        delete nextCC.sinceDerivedFrom;
      }

      if (nextOnset === 'Post-Surgical') {
        const autoCat = !surgElsewhere ? surgCategoryForRegion(curCC.anatomicalRegion) : '';
        if (autoCat && !curCC.postSurgical?.category) {
          nextCC.postSurgical = { ...curCC.postSurgical, category: autoCat };
        }
        // After surgery at the complaint site, Episode is not asked (cleared if previously set)
        if (
          !curCC.postSurgical?.category ||
          surgeryCategoryMatchesRegion(curCC.postSurgical.category, curCC.anatomicalRegion)
        ) {
          delete nextCC.episodePattern;
        }
      }
      return { ...prev, chiefComplaint: nextCC };
    });
  }

  function handleSurgeryCategory(catKey: string) {
    const catReg = surgRegionOf(catKey);
    onChange((prev) => {
      const curCC = prev.chiefComplaint;
      const nextRegion = curCC.anatomicalRegion || catReg;
      const nextCC: ChiefComplaintV14 = {
        ...curCC,
        anatomicalRegion: nextRegion,
        postSurgical: {
          ...curCC.postSurgical,
          category: catKey,
          procedure: undefined,
          surgeryType: undefined,
          startedProblem: undefined,
        },
      };
      if (catReg && surgeryCategoryMatchesRegion(catKey, nextRegion)) {
        delete nextCC.episodePattern;
      }
      return { ...prev, chiefComplaint: nextCC, template: undefined };
    });
  }

  /** "Did the surgery start this problem?" answered No: it goes to History and the onset is asked again (with Undo). */
  function handleSurgeryUnrelated() {
    const before = payload;
    onChange(moveSurgeryToHistory);
    setSurgElsewhere(false);
    setSurgeryDateOpen(false);
    notifyRemove(
      'Surgery to History',
      () =>
        onChange((prev) => ({
          ...prev,
          chiefComplaint: {
            ...prev.chiefComplaint,
            onset: before.chiefComplaint.onset,
            postSurgical: before.chiefComplaint.postSurgical,
            since: before.chiefComplaint.since,
            sinceExact: before.chiefComplaint.sinceExact,
            sinceDerivedFrom: before.chiefComplaint.sinceDerivedFrom,
          },
          history: { ...prev.history, surgeries: before.history.surgeries },
          template: before.template,
        })),
      'Moved'
    );
  }

  function handleProcedureSelect(proc: string) {
    const templateId = SURGERY_TO_TEMPLATE[proc];
    onChange((prev) => {
      const curCC = prev.chiefComplaint;
      const isSame = curCC.postSurgical?.procedure === proc;
      const nextProc = isSame ? undefined : proc;
      const nextPost = {
        ...curCC.postSurgical,
        procedure: nextProc,
        ...(nextProc !== 'Other…' ? { surgeryType: undefined } : {}),
      };
      let nextTemplate = prev.template;
      let nextRegion = curCC.anatomicalRegion;
      if (!nextProc) {
        if (prev.template?.source === 'auto') nextTemplate = undefined;
      } else if (templateId && !dismissedTemplates.has(templateId)) {
        nextTemplate = { id: templateId, version: 'mvp-1', source: 'auto' };
        if (!nextRegion) nextRegion = TEMPLATE_LABELS[templateId].region;
      } else if (prev.template?.source === 'auto') {
        nextTemplate = undefined;
      }
      return {
        ...prev,
        chiefComplaint: { ...curCC, anatomicalRegion: nextRegion, postSurgical: nextPost },
        template: nextTemplate,
      };
    });
  }

  function handleDateDerive(field: 'injuryDate' | 'surgeryDate', iso: string) {
    const derived = iso ? deriveSinceFromIsoDate(iso, asOfDate) : null;
    onChange((prev) => {
      const curCC = prev.chiefComplaint;
      const nextCC: ChiefComplaintV14 = { ...curCC };
      if (field === 'injuryDate') {
        nextCC.injuryDate = iso || undefined;
      } else {
        nextCC.postSurgical = { ...curCC.postSurgical, surgeryDate: iso || undefined };
      }
      const allowDerive = field === 'injuryDate' || isSurgeryAtComplaintSite(nextCC);
      if (derived && allowDerive) {
        nextCC.since = derived.since;
        nextCC.sinceExact = derived.sinceExact;
        nextCC.sinceDerivedFrom = field;
      } else if (curCC.sinceDerivedFrom === field) {
        delete nextCC.since;
        delete nextCC.sinceExact;
        delete nextCC.sinceDerivedFrom;
      }
      return { ...prev, chiefComplaint: nextCC };
    });
  }

  // ---- Limited activities (up to 3) ----
  const limited = cc.limitedActivities ?? [];
  const primaryLimited = limited[0] ?? '';
  const extraLimited = limited.slice(1);

  function setLimitedAt(idx: number, val: string) {
    const arr = [...(cc.limitedActivities ?? [''])];
    while (arr.length <= idx) arr.push('');
    arr[idx] = val;
    const trimmed = arr
      .map((x) => x)
      .filter((x, i) => i < arr.length - 1 || x.trim() !== '' || i > 0);
    const hasAny = trimmed.some((x) => x.trim() !== '');
    updateCC({ limitedActivities: hasAny ? trimmed : undefined });
  }

  function addLimitedSlot() {
    const cur = cc.limitedActivities?.length ? [...cc.limitedActivities] : [''];
    if (cur.length >= 3) return;
    cur.push('');
    updateCC({ limitedActivities: cur });
  }

  function removeLimitedSlot(idx: number) {
    const cur = [...(cc.limitedActivities ?? [])];
    if (idx < 0 || idx >= cur.length) return;
    const removed = cur[idx];
    cur.splice(idx, 1);
    const hasAny = cur.some((x) => x.trim() !== '');
    updateCC({ limitedActivities: hasAny ? cur : undefined });
    notifyRemove(removed?.trim() || 'limited activity', () => {
      onChange((prev) => {
        const list = [...(prev.chiefComplaint.limitedActivities ?? [''])];
        list.splice(Math.min(idx, list.length), 0, removed ?? '');
        return {
          ...prev,
          chiefComplaint: { ...prev.chiefComplaint, limitedActivities: list },
        };
      });
    });
  }

  // ---- Pain visibility ----
  const courseFold = useQuickFold(Boolean(cc.episodePattern || cc.trend));
  const outcomesFold = useQuickFold(Boolean(payload.outcomes?.length));
  const moreFold = useQuickFold(false);
  const sportFold = useQuickFold(!athlete || activitiesOf(cc).length > 0 || Boolean(cc.sportLevel));
  const hasPain = primarySymptoms.includes('Pain') || radiating;
  const pain = cc.painProfile;
  const bestWorstOpen =
    showBestWorst || pain?.nrs.best !== undefined || pain?.nrs.worst !== undefined;
  const aggOtherOpen = showAggOther || Boolean(pain?.aggravatingOther?.trim());
  const nonMechCount = pain?.aggravatingNonMechanical?.length ?? 0;
  const nonMechOpen =
    showNonMech ||
    nonMechCount > 0 ||
    internalOn ||
    isAbdominalComplaint(cc) ||
    Boolean(cc.headFaceProblems?.includes('Headache'));
  const easingCount = pain?.easing?.length ?? 0;
  const easingOpen = showEasing || easingCount > 0;
  const painMoreOpen =
    showPainMore ||
    Boolean(pain?.pattern) ||
    Boolean(pain?.worseTimeOfDay?.length) ||
    pain?.sleepDisturbed !== undefined;

  // ---- First started visibility ----
  const showPrimaryFirstStarted =
    cc.episodePattern !== 'First' &&
    (cc.episodePattern === 'Recurrent' ||
      cc.episodePattern === 'Chronic' ||
      showFirstStarted ||
      Boolean(cc.firstEpisode));

  // ---- Systemic visibility ----
  const sysSymptoms = cc.systemicSymptoms ?? [];
  // The abdomen (or the lower abdomen, listed under Pelvis) has no exam set; its complaint is asked about through Systemic symptoms.
  const sysAutoOpen = Boolean(
    sysSymptoms.length ||
    cc.internalLocation?.length ||
    cc.systemicNotes?.trim() ||
    internalOn ||
    isAbdominalComplaint(cc)
  );
  const sysOpen = sysAutoOpen || sysOpenManual;
  const sysDetailOpen = showSysDetail || Boolean(cc.systemicDetail?.length);

  // ---- Secondary, Psychosocial, Work, Notes visibility ----
  const secondaryList = cc.secondaryComplaints ?? [];
  const secondaryOpen = showSecondary || secondaryList.length > 0;
  const psychOpen =
    showPsych ||
    Boolean(cc.psychosocial?.length) ||
    Boolean(payload.statements?.noPsychosocialConcerns);
  const workOpen =
    showWork ||
    Boolean(cc.occupation) ||
    activitiesOf(cc).length > 0 ||
    Boolean(cc.sportLevel) ||
    Boolean(cc.specificDemands);
  const subjNotesOpen = showSubjNotes || Boolean(payload.notes?.subjective?.trim());

  // ---- Surgery category visibility ----
  const surgCat = cc.postSurgical?.category ?? '';
  const showSurgCategoryRow =
    !cc.anatomicalRegion ||
    surgElsewhere ||
    !surgCat ||
    !surgeryCategoryMatchesRegion(surgCat, cc.anatomicalRegion);
  const activeSurgCatObj = SURG_CATS.find((c) => c.key === surgCat);

  const derivedReadout =
    cc.sinceDerivedFrom === 'surgeryDate' && cc.postSurgical?.surgeryDate
      ? deriveSinceFromIsoDate(cc.postSurgical.surgeryDate, asOfDate)?.readout
      : cc.sinceDerivedFrom === 'injuryDate' && cc.injuryDate
        ? deriveSinceFromIsoDate(cc.injuryDate, asOfDate)?.readout
        : null;

  // Check-up: the complaint fields stay in the note but fold away behind one line (sports spec section 3).
  if (payload.checkup) return <CheckupCard payload={payload} onChange={onChange} readOnly={readOnly} />;

  return (
    <div onKeyDown={handleNumberEnterNav}>
      {!readOnly && isAclPathwayEnabled() && <CheckupChoice onChange={onChange} />}
      {/* Re-assessment carry-forward summary (plain area, not a box, followed by a rule) */}
      {carried && (
        <div
          data-testid="cc-carried-summary"
          className={`space-y-3 pt-2 ${showFullForm ? 'border-b border-[var(--border)] pb-4' : 'pb-1'}`}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 flex-1 space-y-1">
              <p
                data-testid="cc-carried-sentence"
                className="text-sm leading-snug text-[var(--ink)]"
              >
                {chiefComplaintSentence(payload, 'fold') || 'Previous complaint carried forward.'}
              </p>
              <p data-testid="cc-carried-date" className="text-xs text-[var(--muted)]">
                {carried.confirmed
                  ? `Unchanged since ${dmy(carried.from)}`
                  : `From the last assessment, ${dmy(carried.from)}`}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {!carried.confirmed && (
                <Button
                  type="button"
                  onClick={() =>
                    onChange((prev) => ({
                      ...prev,
                      chiefComplaintCarried: prev.chiefComplaintCarried
                        ? { ...prev.chiefComplaintCarried, confirmed: true }
                        : undefined,
                    }))
                  }
                  className="min-h-8 rounded-full bg-[var(--teal)] px-3 py-1 text-xs font-semibold text-white transition-colors hover:bg-[var(--teal-strong)]"
                >
                  Still the same
                </Button>
              )}
              <Button
                type="button"
                onClick={() => setEditingCarried((v) => !v)}
                className="min-h-8 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--teal)]"
              >
                {editingCarried ? 'Done' : 'Edit'}
              </Button>
            </div>
          </div>

          {/* Today — Pain now + Course (Trend) are asked fresh every visit; hidden while Edit shows the full form */}
          {!editingCarried && (
            <div className="space-y-2.5 border-t border-[var(--border)]/60 pt-3">
              <div className="text-hint font-semibold uppercase tracking-[0.09em] text-[var(--muted)]">
                Today
              </div>
              {hasPain && (
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-label font-medium text-[var(--ink)]">Pain now</span>
                  <NrsStrip
                    label="Pain now"
                    disabled={readOnly}
                    value={pain?.nrs.current}
                    onChange={(current) =>
                      updatePain((pp) => ({ ...pp, nrs: { ...pp.nrs, current } }))
                    }
                  />
                  {prevNrs?.current !== undefined && (
                    <span
                      data-testid="cc-carried-nrs-last"
                      className="font-num text-xs text-[var(--muted)] tabular-nums"
                    >
                      last: {prevNrs.current}/10
                    </span>
                  )}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-label font-medium text-[var(--ink)]">Course</span>
                <SegmentedChoice
                  ariaLabel="Course"
                  disabled={readOnly}
                  value={cc.trend}
                  options={TREND_OPTIONS}
                  onChange={(trend) => updateCC({ trend })}
                />
              </div>
              {(cc.trackedSymptoms?.length ?? 0) > 0 && (
                <div className="space-y-1.5 pt-1" data-testid="cc-carried-tracked">
                  <span className="text-label font-medium text-[var(--ink)]">Tracked symptoms</span>
                  {(cc.trackedSymptoms ?? []).map((ts) => {
                    const prevVal = previous?.chiefComplaint.trackedSymptoms?.find(
                      (p) => p.id === ts.id || p.label.toLowerCase() === ts.label.toLowerCase()
                    )?.value;
                    return (
                      <div key={ts.id} className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-medium text-[var(--ink)]">{ts.label}</span>
                        <input
                          type="number"
                          min={0}
                          max={ts.measure === '0-10' ? 10 : undefined}
                          aria-label={`${ts.label} today`}
                          disabled={readOnly}
                          value={ts.value ?? ''}
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            const n = raw === '' ? undefined : Number(raw);
                            const val =
                              n !== undefined && Number.isFinite(n) && n >= 0
                                ? ts.measure === '0-10'
                                  ? Math.min(10, Math.round(n))
                                  : Math.round(n)
                                : undefined;
                            updateCC({
                              trackedSymptoms: (cc.trackedSymptoms ?? []).map((x) =>
                                x.id === ts.id ? { ...x, value: val } : x
                              ),
                            });
                          }}
                          className="font-num w-16 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs tabular-nums"
                        />
                        <span className="text-[var(--muted)]">
                          {ts.measure === 'per-week' ? '/wk' : '(0–10)'}
                        </span>
                        {prevVal !== undefined && (
                          <span className="font-num text-[var(--muted)] tabular-nums">
                            last: {prevVal}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Function & outcomes stays visible while carried complaint is folded */}
      {!showFullForm && (
        <OutcomeMeasuresBlock payload={payload} onChange={onChange} readOnly={readOnly} />
      )}

      {showFullForm && (
        <div>
          {/* 1. Problem & region */}
          <Block title="Problem & region" testId="cc-block-problem">
            {/* Row 1: Presenting problem | Most limited activity today (side by side >= 1000px) */}
            <div className="grid grid-cols-1 gap-4 desktop:grid-cols-[1.65fr_1fr]">
              <div>
                <FieldLabel htmlFor="cc-presenting-problem">Presenting problem</FieldLabel>
                <textarea
                  ref={presentingRef}
                  id="cc-presenting-problem"
                  rows={1}
                  disabled={readOnly}
                  value={cc.presentingProblem ?? ''}
                  onChange={(e) => updateCC({ presentingProblem: e.target.value || undefined })}
                  onKeyDown={(e) => {
                    if (
                      e.key === 'Enter' &&
                      !e.shiftKey &&
                      (suggestions.length > 0 || areaSuggestion)
                    ) {
                      e.preventDefault();
                      applyAllSuggestions();
                    }
                  }}
                  placeholder="e.g. Right knee pain on stairs for 3 months after a fall"
                  className={`${assessmentInputCls} max-w-[75ch] min-h-[2.375rem] resize-none overflow-hidden leading-snug`}
                />
                {!readOnly && !cc.presentingProblem?.trim() && intakeCondition?.trim() && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted)]">
                    <Button
                      type="button"
                      data-testid="cc-intake-chip"
                      onClick={() => updateCC({ presentingProblem: intakeCondition.trim() })}
                      className="rounded-full border border-dashed border-[var(--teal)] bg-[var(--surface)] px-2.5 py-0.5 text-xs font-semibold text-[var(--teal)] hover:bg-[var(--teal-light)]"
                    >
                      Use intake: &ldquo;{intakeCondition.trim()}&rdquo;
                    </Button>
                  </div>
                )}
                {!readOnly && (suggestions.length > 0 || areaSuggestion) && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted)]">
                    <span>Use:</span>
                    {areaSuggestion && (
                      <Button
                        type="button"
                        onClick={applyAreaSuggestion}
                        className="rounded-full border border-dashed border-[var(--teal)] bg-[var(--surface)] px-2.5 py-0.5 text-xs font-semibold text-[var(--teal)] hover:bg-[var(--teal-light)]"
                      >
                        {COMPLAINT_AREAS[areaSuggestion].label}
                      </Button>
                    )}
                    {suggestions.map((s) => (
                      <Button
                        key={`${s.kind}-${s.val}`}
                        type="button"
                        onClick={() => applySuggestion(s)}
                        className="rounded-full border border-dashed border-[var(--teal)] bg-[var(--surface)] px-2.5 py-0.5 text-xs font-semibold text-[var(--teal)] hover:bg-[var(--teal-light)]"
                      >
                        {s.label}
                      </Button>
                    ))}
                    {suggestions.length + (areaSuggestion ? 1 : 0) > 1 && (
                      <Button
                        type="button"
                        onClick={applyAllSuggestions}
                        className="rounded-full border border-[var(--teal)] bg-[var(--teal-light)] px-2.5 py-0.5 text-xs font-semibold text-[var(--teal-strong)] hover:bg-[var(--teal)] hover:text-white"
                      >
                        ✓ Use all
                      </Button>
                    )}
                    <span className="text-hint">or press Enter</span>
                  </div>
                )}
              </div>

              <div>
                {/* Same label height and box height as Presenting problem so the two line up side by side
                    (owner, 2026-11-27); "+ another" sits under the box instead of in the label row. */}
                <FieldLabel
                  htmlFor="cc-limited-0"
                  action={
                    !readOnly && limited.length < 3 ? (
                      <Button type="button" onClick={addLimitedSlot} className={revealChipSmCls}>
                        + Another activity
                      </Button>
                    ) : undefined
                  }
                >
                  Most limited activity today
                </FieldLabel>
                <textarea
                  id="cc-limited-0"
                  rows={1}
                  disabled={readOnly}
                  value={primaryLimited}
                  onChange={(e) => setLimitedAt(0, e.target.value.replace(/\n/g, ' '))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.preventDefault();
                  }}
                  placeholder="e.g. Running 5 km"
                  className={`${assessmentInputCls} min-h-[2.375rem] resize-none leading-snug`}
                />
                {extraLimited.map((val, idx) => (
                  <div key={idx + 1} className="mt-1.5 flex items-center gap-1.5">
                    <input
                      type="text"
                      disabled={readOnly}
                      value={val}
                      onChange={(e) => setLimitedAt(idx + 1, e.target.value)}
                      placeholder="Another limited activity"
                      className={assessmentInputCls}
                    />
                    {!readOnly && (
                      <Button
                        type="button"
                        aria-label="Remove activity"
                        onClick={() => removeLimitedSlot(idx + 1)}
                        className="rounded-md px-2 py-1 text-xs text-[var(--muted)] hover:bg-[var(--paper)] hover:text-[var(--rust)]"
                      >
                        ✕
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Side, region and location, in one picker (the secondary complaints use the same one) */}
            <FieldRow label="Complaint area" testId="cc-areas-col">
              {!areas.length && cc.anatomicalRegion && (
                <p data-testid="cc-legacy-region" className="mb-2 text-xs text-[var(--muted)]">
                  Recorded region: {regionLabel(cc.anatomicalRegion)}.
                  {!readOnly && ' Pick the areas to replace it.'}
                </p>
              )}
              <ComplaintAreaPicker
                label="Complaint areas"
                sideLabel="Side"
                side={cc.side}
                sides={sideChoices(areas, cc.anatomicalRegion, cc.side)}
                onSideChange={(side) =>
                  onChange((prev) => ({
                    ...prev,
                    chiefComplaint: tidyRadiation({ ...prev.chiefComplaint, side }),
                  }))
                }
                areas={areas}
                areaSpots={cc.areaSpots}
                onSpotChange={(area, spot) =>
                  onChange((prev) => ({ ...prev, chiefComplaint: withAreaSpot(prev.chiefComplaint, area, spot) }))
                }
                radiatesTo={capDests}
                disabled={readOnly}
                onAreasChange={setPrimaryAreas}
                offChainActions={[
                  { label: 'Add as secondary complaint', onClick: addAreaAsSecondary },
                  { label: 'Make it the primary', onClick: makeAreaPrimary },
                ]}
              />
            </FieldRow>
          </Block>

          {/* 2. Symptoms & onset */}
          <Block title="Symptoms & onset" testId="cc-block-symptoms">
            {/* Head / face condition: a condition, not a place, so it is asked here and not beside the location */}
            {showHeadFace && headFaceChoices.length > 0 && (
              <FieldRow label={headFaceLabel} testId="cc-headface-col">
                <div className="flex flex-wrap gap-1.5">
                  {headFaceChoices.map((prob) => (
                    <ChipButton
                      key={prob}
                      selected={Boolean(cc.headFaceProblems?.includes(prob))}
                      disabled={readOnly}
                      onClick={() => toggleHeadFaceProblem(prob)}
                    >
                      {prob}
                    </ChipButton>
                  ))}
                </div>
                {cc.headFaceProblems?.includes('Facial pain / TN') && (
                  <p className="mt-2 text-xs text-[var(--muted)]">
                    Facial pain / TN: no TMJ provocation tests are suggested (a trigger zone can set off an attack).
                    Consider a medical or neurology referral if it is not already diagnosed.
                  </p>
                )}
              </FieldRow>
            )}

            {/* Primary symptoms */}
            <FieldRow label="Primary symptoms" testId="cc-symptoms-col">
              <div className="flex flex-wrap gap-1.5">
                {SYMPTOM_OPTIONS.map((opt) => (
                  <ChipButton
                    key={opt.key}
                    selected={primarySymptoms.includes(opt.key)}
                    disabled={readOnly}
                    onClick={() => {
                      const next = toggleInList(cc.primaryComplaint, opt.key);
                      updateCC({ primaryComplaint: next.length ? next : undefined });
                    }}
                  >
                    {opt.label}
                  </ChipButton>
                ))}
                {cardioOn &&
                  CARDIO_SYMPTOM_OPTIONS.map((opt) => (
                    <ChipButton
                      key={opt.key}
                      selected={primarySymptoms.includes(opt.key)}
                      disabled={readOnly}
                      onClick={() => {
                        const next = toggleInList(cc.primaryComplaint, opt.key);
                        updateCC({ primaryComplaint: next.length ? next : undefined });
                      }}
                    >
                      {opt.label}
                    </ChipButton>
                  ))}
              </div>
              {radiating && areas.length > 0 && (
                <div className="mt-2.5">
                  <RadiatesToRow
                    label="Radiates to"
                    site={cc}
                    disabled={readOnly}
                    onChange={(patch) =>
                      onChange((prev) => ({
                        ...prev,
                        chiefComplaint: tidyRadiation({ ...prev.chiefComplaint, ...patch }),
                      }))
                    }
                  />
                </div>
              )}
            </FieldRow>

            {/* Onset + inline reveal */}
            <FieldRow label="Onset">
              <SegmentedChoice
                ariaLabel="Onset"
                disabled={readOnly}
                value={onsetUiKeyOf(cc.onset, cc.suddenCause)}
                options={ONSET_UI_OPTIONS}
                onChange={handleOnsetUiSelect}
              />

              {/* Sudden / Injury or Illness / medical inline reveal */}
              {cc.onset === 'Sudden' && (
                <div className="mt-2.5 grid grid-cols-1 gap-3 border-l-2 border-[var(--teal)]/40 pl-3 tab:grid-cols-[1.5fr_1fr]">
                  <div>
                    <FieldLabel htmlFor="cc-moi">
                      {cc.suddenCause === 'Medical' ? 'Diagnosis / event' : 'How it happened'}
                    </FieldLabel>
                    <input
                      id="cc-moi"
                      type="text"
                      disabled={readOnly}
                      value={cc.mechanism ?? ''}
                      onChange={(e) => updateCC({ mechanism: e.target.value || undefined })}
                      placeholder={
                        cc.suddenCause === 'Medical'
                          ? "e.g. Bell's palsy"
                          : 'e.g. twisted knee landing from jump'
                      }
                      className={assessmentInputCls}
                    />
                    {cc.suddenCause === 'Medical' && !readOnly && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {MEDICAL_ONSET_QUICK_PICKS.map((pick) => (
                          <ChipButton
                            key={pick}
                            selected={cc.mechanism === pick}
                            onClick={() =>
                              updateCC({ mechanism: cc.mechanism === pick ? undefined : pick })
                            }
                          >
                            {pick}
                          </ChipButton>
                        ))}
                      </div>
                    )}
                  </div>
                  <div>
                    <FieldLabel htmlFor="cc-injury-date">
                      {cc.suddenCause === 'Medical' ? 'Date' : 'Date of injury'}
                    </FieldLabel>
                    <Button
                      id="cc-injury-date"
                      type="button"
                      disabled={readOnly}
                      aria-expanded={injuryDateOpen}
                      onClick={() => setInjuryDateOpen((v) => !v)}
                      className={`font-num min-h-9 w-full rounded-lg border px-2.5 py-1.5 text-left text-xs font-medium tabular-nums transition-colors disabled:opacity-60 ${
                        injuryDateOpen
                          ? 'border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]'
                          : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]'
                      }`}
                    >
                      {cc.injuryDate ? dmy(cc.injuryDate) : 'Date…'}
                    </Button>
                  </div>
                  {injuryDateOpen && !readOnly && (
                    <div className="tab:col-span-2">
                      <PartialDateLine
                        value={cc.injuryDate}
                        today={asOfDate}
                        ariaLabel={cc.suddenCause === 'Medical' ? 'Date' : 'Date of injury'}
                        onChange={(next) => handleDateDerive('injuryDate', next ?? '')}
                        onClose={() => setInjuryDateOpen(false)}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Post-Surgical inline reveal */}
              {cc.onset === 'Post-Surgical' && (
                <div className="mt-2.5 space-y-2.5 border-l-2 border-[var(--teal)]/40 pl-3">
                  {showSurgCategoryRow && (
                    <div>
                      <FieldLabel>Surgery category</FieldLabel>
                      <div className="flex flex-wrap gap-1.5">
                        {SURG_CATS.map((c) => (
                          <ChipButton
                            key={c.key}
                            selected={surgCat === c.key}
                            disabled={readOnly}
                            onClick={() => handleSurgeryCategory(c.key)}
                          >
                            {c.label}
                          </ChipButton>
                        ))}
                      </div>
                    </div>
                  )}

                  {activeSurgCatObj && (
                    <div>
                      <FieldLabel
                        action={
                          !readOnly && !showSurgCategoryRow ? (
                            <Button
                              type="button"
                              onClick={() => setSurgElsewhere(true)}
                              className={pillSmNeutral}
                            >
                              Surgery elsewhere?
                            </Button>
                          ) : undefined
                        }
                      >
                        Specific procedure
                      </FieldLabel>
                      <div className="flex flex-wrap gap-1.5">
                        {activeSurgCatObj.procs.map((proc) => (
                          <ChipButton
                            key={proc}
                            selected={cc.postSurgical?.procedure === proc}
                            disabled={readOnly}
                            onClick={() => handleProcedureSelect(proc)}
                          >
                            {proc}
                          </ChipButton>
                        ))}
                      </div>

                      {cc.postSurgical?.procedure === 'Other…' && (
                        <input
                          type="text"
                          disabled={readOnly}
                          value={cc.postSurgical.surgeryType ?? ''}
                          onChange={(e) =>
                            updateCC({
                              postSurgical: {
                                ...cc.postSurgical,
                                surgeryType: e.target.value || undefined,
                              },
                            })
                          }
                          placeholder="Specify surgical procedure"
                          className={`${assessmentInputCls} mt-2`}
                        />
                      )}

                      {payload.template && (
                        <div className="mt-1.5 flex items-center gap-2 text-xs text-[var(--muted)]">
                          <span>{TEMPLATE_LABELS[payload.template.id].name} set in use</span>
                          {!readOnly && (
                            <Button
                              type="button"
                              onClick={() => {
                                const removedId = payload.template?.id;
                                if (removedId) {
                                  setDismissedTemplates((prev) => new Set(prev).add(removedId));
                                }
                                onChange((prev) => ({ ...prev, template: undefined }));
                              }}
                              className={pillSmNeutral}
                            >
                              Remove
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <div className="max-w-xs">
                      <FieldLabel htmlFor="cc-surgery-date">Date of surgery</FieldLabel>
                      <Button
                        id="cc-surgery-date"
                        type="button"
                        disabled={readOnly}
                        aria-expanded={surgeryDateOpen}
                        onClick={() => setSurgeryDateOpen((v) => !v)}
                        className={`font-num min-h-9 w-full rounded-lg border px-2.5 py-1.5 text-left text-xs font-medium tabular-nums transition-colors disabled:opacity-60 ${
                          surgeryDateOpen
                            ? 'border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]'
                            : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]'
                        }`}
                      >
                        {cc.postSurgical?.surgeryDate ? dmy(cc.postSurgical.surgeryDate) : 'Date…'}
                      </Button>
                    </div>
                    {surgeryDateOpen && !readOnly && (
                      <PartialDateLine
                        value={cc.postSurgical?.surgeryDate}
                        today={asOfDate}
                        ariaLabel="Date of surgery"
                        onChange={(next) => handleDateDerive('surgeryDate', next ?? '')}
                        onClose={() => setSurgeryDateOpen(false)}
                      />
                    )}
                  </div>

                  {!readOnly &&
                    isSurgeryElsewhere(cc) &&
                    !cc.postSurgical?.startedProblem && (
                      <div
                        role="status"
                        data-testid="surgery-started-prompt"
                        className="flex flex-wrap items-center gap-2 rounded-md bg-[var(--slate-light)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
                      >
                        <span>Did the surgery start this problem?</span>
                        <Button
                          type="button"
                          onClick={() =>
                            updateCC({ postSurgical: { ...cc.postSurgical, startedProblem: true } })
                          }
                          className={pillSmAccent}
                        >
                          Yes
                        </Button>
                        <Button type="button" onClick={handleSurgeryUnrelated} className={pillSmNeutral}>
                          No, move it to History
                        </Button>
                      </div>
                    )}
                </div>
              )}
            </FieldRow>

            {/* Since (number + unit + optional range, and First started on the same line) */}
            <FieldRow label="Since">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                {derivedReadout ? (
                  <p className="font-num py-1 text-sm text-[var(--ink)] tabular-nums">
                    {derivedReadout}{' '}
                    <span className="text-xs text-[var(--muted)]">
                      — from the date of{' '}
                      {cc.sinceDerivedFrom === 'surgeryDate'
                        ? 'surgery'
                        : cc.suddenCause === 'Medical'
                          ? 'onset'
                          : 'injury'}
                    </span>
                  </p>
                ) : (
                  <DurationInput
                    label="Since"
                    value={cc.sinceExact}
                    legacyBand={cc.since}
                    readOnly={readOnly}
                    onChange={(d) =>
                      // Clearing the number clears the band too, or the cleared duration would still print.
                      updateCC(
                        d
                          ? { sinceExact: d, since: bandFromExact(d.n, d.unit), sinceDerivedFrom: undefined }
                          : { sinceExact: undefined, since: undefined }
                      )
                    }
                  />
                )}
                {showPrimaryFirstStarted ? (
                  <span className="inline-flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted)]">
                    <span>First started</span>
                    <DurationInput
                      label="First started"
                      value={cc.firstEpisode}
                      units={FIRST_STARTED_UNITS}
                      defaultUnit="years"
                      readOnly={readOnly}
                      onChange={(d) =>
                        updateCC(
                          d
                            ? { firstEpisode: d, firstEpisodeAsOf: asOfDate }
                            : { firstEpisode: undefined, firstEpisodeAsOf: undefined }
                        )
                      }
                    />
                    <span>ago</span>
                    {cc.firstEpisode && cc.firstEpisodeAsOf && (
                      <span className="text-hint text-[var(--muted)]">
                        (recorded {dmy(cc.firstEpisodeAsOf)})
                      </span>
                    )}
                  </span>
                ) : (
                  !readOnly &&
                  cc.episodePattern !== 'First' && (
                    <Button
                      type="button"
                      onClick={() => setShowFirstStarted(true)}
                      className="text-xs font-medium text-[var(--muted)] hover:text-[var(--teal)]"
                    >
                      + first started
                    </Button>
                  )
                )}
                {courseFold.folded && (
                  <Button
                    type="button"
                    onClick={courseFold.open}
                    className="text-xs font-medium text-[var(--muted)] hover:text-[var(--teal)]"
                  >
                    + course
                  </Button>
                )}
              </div>
            </FieldRow>

            {/* Course (Episode + Trend) */}
            {!courseFold.folded && (
            <FieldRow label="Course">
              <div className="flex flex-col gap-2.5 tab:flex-row tab:flex-wrap tab:items-center tab:gap-x-5 tab:gap-y-2">
                {!postOpAtSite && (
                  <div className="flex flex-col items-start gap-1 tab:flex-row tab:items-center tab:gap-2">
                    <span className="text-xs text-[var(--muted)]">Episode</span>
                    <SegmentedChoice
                      ariaLabel="Episode"
                      disabled={readOnly}
                      value={cc.episodePattern}
                      options={EPISODE_OPTIONS}
                      onChange={(episodePattern) => updateCC({ episodePattern })}
                    />
                  </div>
                )}
                <div className="flex flex-col items-start gap-1 tab:flex-row tab:items-center tab:gap-2">
                  <span className="text-xs text-[var(--muted)]">Trend</span>
                  <SegmentedChoice
                    ariaLabel="Trend"
                    disabled={readOnly}
                    value={cc.trend}
                    options={TREND_OPTIONS}
                    onChange={(trend) => updateCC({ trend })}
                  />
                </div>
              </div>
            </FieldRow>
            )}

            {/* Systemic & associated symptoms (one line until needed or tapped) */}
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-label font-medium text-[var(--ink)]">
                  Systemic &amp; associated symptoms
                </span>
                {!readOnly && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {!sysAutoOpen && (
                      <InlinePlusToggle
                        open={sysOpen}
                        label="Add symptoms"
                        openLabel="− Hide"
                        onToggle={() => setSysOpenManual((v) => !v)}
                      />
                    )}
                    <ChipButton
                      tone="clear"
                      selected={Boolean(cc.systemicNoneReported)}
                      disabled={readOnly}
                      onClick={() =>
                        updateCC({
                          systemicNoneReported: cc.systemicNoneReported ? undefined : true,
                          ...(cc.systemicNoneReported
                            ? {}
                            : {
                                systemicSymptoms: undefined,
                                systemicDetail: undefined,
                                systemicNotes: undefined,
                              }),
                        })
                      }
                    >
                      None reported
                    </ChipButton>
                  </div>
                )}
              </div>

              {sysOpen && (
                <div className="mt-3 space-y-3 border-l-2 border-[var(--border)] pl-3">
                  {/* Where (internal location): shown when no MSK region, for an abdominal complaint, or when internal lens is on */}
                  {(!cc.anatomicalRegion || internalOn || isAbdominalComplaint(cc)) && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium text-[var(--muted)]">Where:</span>
                      {INTERNAL_LOCATIONS.map((loc) => (
                        <ChipButton
                          key={loc}
                          selected={Boolean(cc.internalLocation?.includes(loc))}
                          disabled={readOnly}
                          onClick={() => {
                            const next = toggleInList(cc.internalLocation, loc);
                            updateCC({ internalLocation: next.length ? next : undefined });
                          }}
                        >
                          {loc}
                        </ChipButton>
                      ))}
                    </div>
                  )}

                  {/* 5 Symptom groups — 2-column grid from tablet up */}
                  <div className="grid grid-cols-1 gap-3 tab:grid-cols-2">
                    {SYSTEMIC_GROUPS.map((grp) => (
                      <div key={grp.id}>
                        <div className="mb-1 text-hint font-semibold uppercase tracking-wide text-[var(--muted)]">
                          {grp.label}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {grp.items.map((item) => (
                            <ChipButton
                              key={item.label}
                              tone={item.redFlag ? 'caution' : 'neutral'}
                              selected={sysSymptoms.includes(item.label)}
                              warningMark={item.redFlag}
                              disabled={readOnly}
                              onClick={() => {
                                const next = toggleInList(cc.systemicSymptoms, item.label);
                                const nextDetail = (cc.systemicDetail ?? []).filter((d) =>
                                  next.includes(d.symptom)
                                );
                                updateCC({
                                  systemicSymptoms: next.length ? next : undefined,
                                  systemicNoneReported: next.length
                                    ? undefined
                                    : cc.systemicNoneReported,
                                  systemicDetail: nextDetail.length ? nextDetail : undefined,
                                });
                              }}
                            >
                              {item.label}
                            </ChipButton>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>

                  <p className="text-hint text-[var(--muted)]">
                    ⚠ Also a medical red-flag symptom — shown in Safety for review; nothing is
                    marked automatically.
                  </p>

                  {/* Lead / relation when both MSK region & systemic symptoms exist */}
                  {hasSite && sysSymptoms.length > 0 && (
                    <div className="flex flex-wrap items-center gap-4">
                      {internalOn && (
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-medium text-[var(--muted)]">
                            Leads note:
                          </span>
                          <SegmentedChoice
                            ariaLabel="Primary lead"
                            disabled={readOnly}
                            allowDeselect={false}
                            value={cc.lead ?? 'msk'}
                            options={[
                              { key: 'msk', label: 'MSK complaint' },
                              { key: 'internal', label: 'Internal symptoms' },
                            ]}
                            onChange={(lead) => updateCC({ lead })}
                          />
                        </div>
                      )}
                      {(cc.lead ?? 'msk') === 'msk' && (
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-medium text-[var(--muted)]">Relation:</span>
                          <SegmentedChoice
                            ariaLabel="Systemic symptom relation"
                            disabled={readOnly}
                            value={cc.systemicRelation}
                            options={[
                              { key: 'linked', label: 'May be linked' },
                              { key: 'separate', label: 'Separate' },
                            ]}
                            onChange={(systemicRelation) => updateCC({ systemicRelation })}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* + Duration & frequency per selected systemic symptom */}
                  {sysSymptoms.length > 0 && (
                    <div>
                      {!readOnly && (
                        <InlinePlusToggle
                          open={sysDetailOpen}
                          label="Duration & frequency"
                          onToggle={() => setShowSysDetail((v) => !v)}
                        />
                      )}
                      {sysDetailOpen && (
                        <div className="mt-2 space-y-2">
                          {sysSymptoms.map((sym) => {
                            const entry = (cc.systemicDetail ?? []).find((d) => d.symptom === sym);
                            const patchEntry = (
                              patch: Partial<
                                NonNullable<ChiefComplaintV14['systemicDetail']>[number]
                              >
                            ) => {
                              const rest = (cc.systemicDetail ?? []).filter(
                                (d) => d.symptom !== sym
                              );
                              const next = { symptom: sym, ...entry, ...patch };
                              const hasData = Boolean(
                                next.duration || next.frequency || next.note?.trim()
                              );
                              const merged = hasData ? [...rest, next] : rest;
                              updateCC({ systemicDetail: merged.length ? merged : undefined });
                            };
                            return (
                              <div
                                key={sym}
                                className="flex flex-wrap items-center gap-2 border-b border-[var(--border)]/60 py-1.5 last:border-b-0"
                              >
                                <span className="min-w-[160px] text-xs font-semibold text-[var(--ink)]">
                                  {sym}
                                </span>
                                <select
                                  aria-label={`${sym} duration`}
                                  disabled={readOnly}
                                  value={entry?.duration ?? ''}
                                  onChange={(e) =>
                                    patchEntry({
                                      duration: (e.target.value || undefined) as
                                        (typeof SYS_DURATION_OPTIONS)[number] | undefined,
                                    })
                                  }
                                  className={assessmentSelectCls}
                                >
                                  <option value="">Duration…</option>
                                  {SYS_DURATION_OPTIONS.map((d) => (
                                    <option key={d} value={d}>
                                      {d}
                                    </option>
                                  ))}
                                </select>
                                <select
                                  aria-label={`${sym} frequency`}
                                  disabled={readOnly}
                                  value={entry?.frequency ?? ''}
                                  onChange={(e) =>
                                    patchEntry({
                                      frequency: (e.target.value || undefined) as
                                        (typeof SYS_FREQ_OPTIONS)[number] | undefined,
                                    })
                                  }
                                  className={assessmentSelectCls}
                                >
                                  <option value="">Frequency…</option>
                                  {SYS_FREQ_OPTIONS.map((f) => (
                                    <option key={f} value={f}>
                                      {f}
                                    </option>
                                  ))}
                                </select>
                                <input
                                  type="text"
                                  disabled={readOnly}
                                  value={entry?.note ?? ''}
                                  onChange={(e) =>
                                    patchEntry({ note: e.target.value || undefined })
                                  }
                                  placeholder="Note (optional)"
                                  className={`${assessmentInputCls} max-w-[200px]`}
                                />
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  <input
                    type="text"
                    disabled={readOnly}
                    value={cc.systemicNotes ?? ''}
                    onChange={(e) => updateCC({ systemicNotes: e.target.value || undefined })}
                    placeholder="e.g. IBS for 5 years, recurrent UTIs"
                    className={assessmentInputCls}
                  />
                </div>
              )}
            </div>
          </Block>

          {/* 3. Pain — shown only when Pain is selected; no tinted inset band */}
          {hasPain && (
            <Block title="Pain" testId="cc-block-pain">
              {/* NRS 0–10 + Best & Worst toggle */}
              <FieldRow
                label="Pain now (0–10)"
                action={
                  !readOnly ? (
                    <Button
                      type="button"
                      aria-expanded={bestWorstOpen}
                      onClick={() => setShowBestWorst((v) => !v)}
                      className={revealChipSmCls}
                    >
                      {bestWorstOpen ? '− Best & worst' : '+ Best & worst'}
                    </Button>
                  ) : undefined
                }
              >
                <div className="flex flex-wrap items-center gap-2.5">
                  <NrsStrip
                    label="Current pain NRS"
                    disabled={readOnly}
                    value={pain?.nrs.current}
                    onChange={(current) =>
                      updatePain((pp) => ({ ...pp, nrs: { ...pp.nrs, current } }))
                    }
                  />
                  {prevNrs?.current !== undefined && (
                    <span
                      data-testid="nrs-last-current"
                      className="font-num text-xs text-[var(--muted)] tabular-nums"
                    >
                      last: {prevNrs.current}/10
                    </span>
                  )}
                  {!bestWorstOpen && (prevNrs?.best !== undefined || prevNrs?.worst !== undefined) && (
                    <span data-testid="nrs-last-range" className="font-num text-xs text-[var(--muted)] tabular-nums">
                      last{' '}
                      {[
                        prevNrs.best !== undefined ? `best: ${prevNrs.best}/10` : '',
                        prevNrs.worst !== undefined ? `worst: ${prevNrs.worst}/10` : '',
                      ].filter(Boolean).join(', ')}
                    </span>
                  )}
                </div>

                {bestWorstOpen && (
                  <div className="grid grid-cols-1 gap-3 pt-1 tab:grid-cols-2">
                    <div>
                      <FieldLabel>Best (last 24h)</FieldLabel>
                      <div className="flex flex-wrap items-center gap-2">
                        <NrsStrip
                          label="Best pain NRS"
                          disabled={readOnly}
                          value={pain?.nrs.best}
                          onChange={(best) =>
                            updatePain((pp) => ({ ...pp, nrs: { ...pp.nrs, best } }))
                          }
                        />
                        {prevNrs?.best !== undefined && (
                          <span
                            data-testid="nrs-last-best"
                            className="font-num text-xs text-[var(--muted)] tabular-nums"
                          >
                            last: {prevNrs.best}/10
                          </span>
                        )}
                      </div>
                    </div>
                    <div>
                      <FieldLabel>Worst (last 24h)</FieldLabel>
                      <div className="flex flex-wrap items-center gap-2">
                        <NrsStrip
                          label="Worst pain NRS"
                          disabled={readOnly}
                          value={pain?.nrs.worst}
                          onChange={(worst) =>
                            updatePain((pp) => ({ ...pp, nrs: { ...pp.nrs, worst } }))
                          }
                        />
                        {prevNrs?.worst !== undefined && (
                          <span
                            data-testid="nrs-last-worst"
                            className="font-num text-xs text-[var(--muted)] tabular-nums"
                          >
                            last: {prevNrs.worst}/10
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </FieldRow>

              {/* Aggravating factors */}
              <FieldRow label="Aggravating factors">
                {cc.anatomicalRegion ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {/* The region's movements, then any chosen elsewhere (FM Card 1: from the exam or typed) so they can be taken off here. */}
                    {withChosen(
                      aggravatingOptionsFor(cc.anatomicalRegion, cc.headFaceProblems),
                      pain?.aggravating
                    ).map(
                      (mov) => (
                        <ChipButton
                          key={mov}
                          tone="concern"
                          selected={Boolean(pain?.aggravating.includes(mov))}
                          disabled={readOnly}
                          onClick={() =>
                            updatePain((pp) => ({
                              ...pp,
                              aggravating: toggleInList(pp.aggravating, mov),
                            }))
                          }
                        >
                          {mov}
                        </ChipButton>
                      )
                    )}
                    {!readOnly && (
                      <InlinePlusToggle
                        open={aggOtherOpen}
                        label="Other"
                        onToggle={() => setShowAggOther((v) => !v)}
                      />
                    )}
                  </div>
                ) : areas.length ? (
                  // An area with no exam set (abdomen): no movement list, typed factors only.
                  !readOnly && (
                    <InlinePlusToggle
                      open={aggOtherOpen}
                      label="Other"
                      onToggle={() => setShowAggOther((v) => !v)}
                    />
                  )
                ) : (
                  <p className="text-xs text-[var(--muted)]">
                    Select a complaint area above to see area-specific factors.
                  </p>
                )}
                {aggOtherOpen && (
                  <input
                    type="text"
                    disabled={readOnly}
                    value={pain?.aggravatingOther ?? ''}
                    onChange={(e) =>
                      updatePain((pp) => ({
                        ...pp,
                        aggravatingOther: e.target.value || undefined,
                      }))
                    }
                    placeholder="Other factors (e.g. prolonged sitting)"
                    className={`${assessmentInputCls} mt-2`}
                  />
                )}
                <div className="mt-2">
                  {!readOnly ? (
                    <InlinePlusToggle
                      open={nonMechOpen}
                      label="Non-mechanical triggers"
                      count={nonMechCount}
                      onToggle={() => setShowNonMech((v) => !v)}
                    />
                  ) : (
                    nonMechCount > 0 && <FieldLabel>Non-mechanical triggers</FieldLabel>
                  )}
                  {nonMechOpen && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {withChosen(NON_MECHANICAL_TRIGGERS, pain?.aggravatingNonMechanical).map(
                        (tr) => (
                          <ChipButton
                            key={tr}
                            tone="concern"
                            selected={Boolean(
                              pain?.aggravatingNonMechanical?.includes(
                                tr as NonMechanicalTrigger
                              )
                            )}
                            disabled={readOnly}
                            onClick={() =>
                              updatePain((pp) => {
                                const next = toggleInList(
                                  pp.aggravatingNonMechanical,
                                  tr as NonMechanicalTrigger
                                );
                                return {
                                  ...pp,
                                  aggravatingNonMechanical: next.length ? next : undefined,
                                };
                              })
                            }
                          >
                            {tr}
                          </ChipButton>
                        )
                      )}
                    </div>
                  )}
                </div>
              </FieldRow>

              {/* Easing factors behind "+ Easing" (open by default when items exist) */}
              <div>
                {!readOnly ? (
                  <InlinePlusToggle
                    open={easingOpen}
                    label="Easing"
                    count={easingCount}
                    onToggle={() => setShowEasing((v) => !v)}
                  />
                ) : (
                  easingOpen && <FieldLabel>Easing</FieldLabel>
                )}
                {easingOpen && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {EASING_OPTIONS.map((ease) => (
                      <ChipButton
                        key={ease}
                        tone="clear"
                        selected={Boolean(pain?.easing.includes(ease))}
                        disabled={readOnly}
                        onClick={() =>
                          updatePain((pp) => ({ ...pp, easing: toggleInList(pp.easing, ease) }))
                        }
                      >
                        {ease}
                      </ChipButton>
                    ))}
                  </div>
                )}
              </div>

              {/* Optional Pattern / 24h / Sleep */}
              <div>
                {!readOnly && (
                  <InlinePlusToggle
                    open={painMoreOpen}
                    label="Pattern & sleep"
                    onToggle={() => setShowPainMore((v) => !v)}
                  />
                )}
                {painMoreOpen && (
                  <div className="mt-2.5 space-y-3 border-l-2 border-[var(--border)] pl-3">
                    <div className="flex flex-col gap-3 tab:flex-row tab:flex-wrap tab:gap-4">
                      <div>
                        <FieldLabel>Pattern</FieldLabel>
                        <SegmentedChoice
                          ariaLabel="Pain pattern"
                          disabled={readOnly}
                          value={pain?.pattern}
                          options={[
                            { key: 'Constant', label: 'Constant' },
                            { key: 'Intermittent', label: 'Intermittent' },
                          ]}
                          onChange={(pattern) => updatePain((pp) => ({ ...pp, pattern }))}
                        />
                      </div>
                      <div>
                        <FieldLabel>Worse time of day</FieldLabel>
                        <div className="flex flex-wrap gap-1.5">
                          {WORSE_TIME_OPTIONS.map((t) => (
                            <ChipButton
                              key={t}
                              selected={Boolean(pain?.worseTimeOfDay?.includes(t))}
                              disabled={readOnly}
                              onClick={() =>
                                updatePain((pp) => {
                                  const next = toggleInList(pp.worseTimeOfDay, t);
                                  return { ...pp, worseTimeOfDay: next.length ? next : undefined };
                                })
                              }
                            >
                              {t}
                            </ChipButton>
                          ))}
                        </div>
                      </div>
                      <div>
                        <FieldLabel>Sleep disturbed?</FieldLabel>
                        <SegmentedChoice
                          ariaLabel="Sleep disturbed"
                          disabled={readOnly}
                          value={
                            pain?.sleepDisturbed === true
                              ? 'Yes'
                              : pain?.sleepDisturbed === false
                                ? 'No'
                                : undefined
                          }
                          options={[
                            { key: 'Yes', label: 'Yes' },
                            { key: 'No', label: 'No' },
                          ]}
                          onChange={(v) =>
                            updatePain((pp) => ({
                              ...pp,
                              sleepDisturbed: v === 'Yes' ? true : v === 'No' ? false : undefined,
                            }))
                          }
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </Block>
          )}

          {/* Function & outcomes (right after Pain block) */}
          {!outcomesFold.folded && <OutcomeMeasuresBlock payload={payload} onChange={onChange} readOnly={readOnly} />}

          {/* 4. More: Track symptoms, Secondary complaint, Psychosocial, Work & sport, Subjective notes */}
          <Block title="More" testId="cc-block-more">
            <div className="flex flex-wrap gap-2">
              {(!moreFold.folded || showTracked || (cc.trackedSymptoms?.length ?? 0) > 0) && (
              <InlinePlusToggle
                open={showTracked || (cc.trackedSymptoms?.length ?? 0) > 0}
                label="Track symptoms"
                count={cc.trackedSymptoms?.length ?? 0}
                disabled={readOnly}
                onToggle={() => setShowTracked((v) => !v)}
              />
              )}
              <InlinePlusToggle
                open={secondaryOpen}
                label="Secondary complaint"
                disabled={readOnly}
                onToggle={() => {
                  if (!secondaryOpen && secondaryList.length === 0) {
                    updateCC({
                      secondaryComplaints: [{ id: crypto.randomUUID() }],
                    });
                  }
                  setShowSecondary((v) => !v);
                }}
              />
              {(!moreFold.folded || psychOpen) && (
              <InlinePlusToggle
                open={psychOpen}
                label="Psychosocial"
                disabled={readOnly}
                onToggle={() => setShowPsych((v) => !v)}
              />
              )}
              {(!moreFold.folded || workOpen) && (
              <InlinePlusToggle
                open={workOpen}
                label="Work & sport"
                disabled={readOnly}
                onToggle={() => setShowWork((v) => !v)}
              />
              )}
              {(!moreFold.folded || subjNotesOpen) && (
              <InlinePlusToggle
                open={subjNotesOpen}
                label="Subjective notes"
                disabled={readOnly}
                onToggle={() => setShowSubjNotes((v) => !v)}
              />
              )}
              {outcomesFold.folded && (
                <Button type="button" onClick={outcomesFold.open} className={revealChipSmCls}>+ Questionnaire</Button>
              )}
              {moreFold.folded && (
                <>
                  <Button type="button" onClick={moreFold.open} className={revealChipSmCls}>+ More</Button>
                  <span className="self-center text-xs text-[var(--muted)]">work and sport, psychosocial, tracked symptoms, notes</span>
                </>
              )}
            </div>

            {/* Tracked symptoms between visits (1–3) */}
            {(showTracked || (cc.trackedSymptoms?.length ?? 0) > 0) && (() => {
              const tracked = cc.trackedSymptoms ?? [];
              const seen = new Set(tracked.map((t) => t.label.trim().toLowerCase()));
              const triggerSuggestions = [
                ...(pain?.aggravatingNonMechanical ?? []),
                ...(cc.systemicSymptoms ?? []),
              ].filter((s) => {
                const k = s.trim().toLowerCase();
                if (!k || seen.has(k)) return false;
                seen.add(k);
                return true;
              });
              const addTracked = (label: string) => {
                const clean = label.trim();
                if (!clean || tracked.length >= 3) return;
                if (tracked.some((t) => t.label.trim().toLowerCase() === clean.toLowerCase())) return;
                const next: TrackedSymptomV14[] = [
                  ...tracked,
                  { id: crypto.randomUUID(), label: clean, measure: '0-10' },
                ];
                updateCC({ trackedSymptoms: next });
              };
              return (
                <div
                  data-testid="cc-tracked-symptoms"
                  className="space-y-2.5 border-t border-[var(--border)]/60 pt-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
                      Tracked symptoms (up to 3 · followed every session)
                    </span>
                  </div>

                  {tracked.length > 0 && (
                    <div className="space-y-2">
                      {tracked.map((ts) => {
                        const prevVal = previous?.chiefComplaint.trackedSymptoms?.find(
                          (p) => p.id === ts.id || p.label.toLowerCase() === ts.label.toLowerCase()
                        )?.value;
                        return (
                          <div
                            key={ts.id}
                            data-testid="cc-tracked-symptom-row"
                            className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--paper)]/50 px-2.5 py-2 text-xs"
                          >
                            <span className="min-w-0 flex-1 font-medium text-[var(--ink)]">
                              {ts.label}
                            </span>
                            <SegmentedChoice
                              ariaLabel={`${ts.label} measure`}
                              disabled={readOnly}
                              value={ts.measure}
                              options={[
                                { key: '0-10' as const, label: '0–10' },
                                { key: 'per-week' as const, label: 'per week' },
                              ]}
                              onChange={(measure) => {
                                if (!measure) return;
                                updateCC({
                                  trackedSymptoms: tracked.map((x) =>
                                    x.id === ts.id
                                      ? {
                                          ...x,
                                          measure,
                                          ...(measure === '0-10' &&
                                          typeof x.value === 'number' &&
                                          x.value > 10
                                            ? { value: 10 }
                                            : {}),
                                        }
                                      : x
                                  ),
                                });
                              }}
                            />
                            <input
                              type="number"
                              min={0}
                              max={ts.measure === '0-10' ? 10 : undefined}
                              aria-label={`${ts.label} score`}
                              placeholder={ts.measure === '0-10' ? '0–10' : 'count'}
                              disabled={readOnly}
                              value={ts.value ?? ''}
                              onChange={(e) => {
                                const raw = e.target.value.trim();
                                const n = raw === '' ? undefined : Number(raw);
                                const val =
                                  n !== undefined && Number.isFinite(n) && n >= 0
                                    ? ts.measure === '0-10'
                                      ? Math.min(10, Math.round(n))
                                      : Math.round(n)
                                    : undefined;
                                updateCC({
                                  trackedSymptoms: tracked.map((x) =>
                                    x.id === ts.id ? { ...x, value: val } : x
                                  ),
                                });
                              }}
                              className="font-num w-16 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs tabular-nums"
                            />
                            {prevVal !== undefined && (
                              <span
                                data-testid="cc-tracked-last"
                                className="font-num text-[var(--muted)] tabular-nums"
                              >
                                last: {prevVal}
                              </span>
                            )}
                            {!readOnly && (
                              <Button
                                type="button"
                                aria-label={`Remove ${ts.label}`}
                                onClick={() => {
                                  const next = tracked.filter((x) => x.id !== ts.id);
                                  updateCC({ trackedSymptoms: next.length ? next : undefined });
                                }}
                                className="text-[var(--muted)] hover:text-[var(--rust)]"
                              >
                                ×
                              </Button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {!readOnly && tracked.length < 3 && (
                    <div className="space-y-2">
                      {triggerSuggestions.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs text-[var(--muted)]">From triggers:</span>
                          {triggerSuggestions.slice(0, 6).map((label) => (
                            <Button
                              key={label}
                              type="button"
                              onClick={() => addTracked(label)}
                              className={revealChipSmCls}
                            >
                              + {label}
                            </Button>
                          ))}
                        </div>
                      )}
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          aria-label="Add tracked symptom"
                          value={customTrackedText}
                          onChange={(e) => setCustomTrackedText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && customTrackedText.trim()) {
                              e.preventDefault();
                              addTracked(customTrackedText);
                              setCustomTrackedText('');
                            }
                          }}
                          placeholder="e.g. Bloating after meals, Headache days"
                          className={`${assessmentInputCls} max-w-xs`}
                        />
                        <Button
                          type="button"
                          disabled={!customTrackedText.trim()}
                          onClick={() => {
                            addTracked(customTrackedText);
                            setCustomTrackedText('');
                          }}
                          className="min-h-8 rounded-full bg-[var(--teal)] px-3 text-xs font-semibold text-white disabled:opacity-40"
                        >
                          Add
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Secondary complaints */}
            {secondaryOpen && (
              <div className="space-y-3 border-t border-[var(--border)]/60 pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
                    Secondary complaints
                  </span>
                  {!readOnly && (
                    <Button
                      type="button"
                      onClick={() =>
                        updateCC({
                          secondaryComplaints: [...secondaryList, { id: crypto.randomUUID() }],
                        })
                      }
                      className={revealChipCls}
                    >
                      + Add another
                    </Button>
                  )}
                </div>

                {secondaryList.map((row, idx) => {
                  const moreOpen =
                    openSecMoreIds.has(row.id) ||
                    Boolean(
                      row.onset ||
                      row.severity ||
                      row.relation ||
                      row.aggravating?.length ||
                      row.aggravatingOther ||
                      row.easing?.length ||
                      row.trend ||
                      row.nrs?.current !== undefined ||
                      row.nrs?.worst !== undefined ||
                      row.suddenCause ||
                      row.mechanism ||
                      row.injuryDate
                    );
                  const rowAreas = cleanAreas(row.complaintAreas);
                  const patchRow = (patch: Partial<SecondaryComplaintV14>) => {
                    const next = secondaryList.map((r) =>
                      r.id === row.id ? { ...r, ...patch } : r
                    );
                    updateCC({ secondaryComplaints: next });
                  };
                  const replaceRow = (nextRow: SecondaryComplaintV14) => {
                    onChange((prev) => ({
                      ...prev,
                      chiefComplaint: {
                        ...prev.chiefComplaint,
                        secondaryComplaints: (prev.chiefComplaint.secondaryComplaints ?? []).map(
                          (r) => (r.id === row.id ? nextRow : r)
                        ),
                      },
                    }));
                  };
                  const removeRow = () => {
                    const removed = row;
                    const removedIdx = idx;
                    const next = secondaryList.filter((r) => r.id !== row.id);
                    updateCC({ secondaryComplaints: next.length ? next : undefined });
                    if (!next.length) setShowSecondary(false);
                    const label =
                      removed.description?.trim() ||
                      rowAreas.map((a) => COMPLAINT_AREAS[a].label).join(', ') ||
                      removed.region ||
                      `Secondary complaint ${removedIdx + 1}`;
                    notifyRemove(label, () => {
                      setShowSecondary(true);
                      onChange((prev) => {
                        const list = [...(prev.chiefComplaint.secondaryComplaints ?? [])];
                        if (list.some((r) => r.id === removed.id)) return prev;
                        list.splice(Math.min(removedIdx, list.length), 0, removed);
                        return {
                          ...prev,
                          chiefComplaint: { ...prev.chiefComplaint, secondaryComplaints: list },
                        };
                      });
                    });
                  };
                  const secAgg = withChosen(
                    row.region && row.region in AGGRAVATING_BY_REGION
                      ? AGGRAVATING_BY_REGION[row.region as RegionKey]
                      : [],
                    row.aggravating
                  );

                  const isCollapsed = collapsedSecIds.has(row.id);
                  const areaSummary = rowAreas.length
                    ? rowAreas.map((a) => COMPLAINT_AREAS[a].label).join(', ')
                    : row.region
                      ? regionLabel(row.region)
                      : '';
                  const cardTitle =
                    row.description?.trim() ||
                    areaSummary ||
                    'Secondary complaint';
                  const metaParts = [
                    row.description?.trim() && areaSummary ? areaSummary : null,
                    row.side ? row.side : null,
                    (row.sinceExact
                      ? sinceExactText(row.sinceExact.n, row.sinceExact.unit, row.sinceExact.to, row.sinceExact.approx)
                      : sinceText(row.since)) || null,
                    row.symptoms?.length ? row.symptoms.join(', ') : null,
                  ].filter(Boolean) as string[];
                  const toggleCollapsed = () =>
                    setCollapsedSecIds((prev) => {
                      const next = new Set(prev);
                      if (next.has(row.id)) next.delete(row.id);
                      else next.add(row.id);
                      return next;
                    });

                  return (
                    <div
                      key={row.id}
                      data-testid={`secondary-complaint-card-${idx + 1}`}
                      className="border-t border-[var(--border)] first:border-t-0"
                    >
                      <div className="flex items-center justify-between gap-2 rounded-lg border-l-4 border-l-[var(--teal)] bg-[var(--paper)] px-3 py-2">
                        <button
                          type="button"
                          aria-expanded={!isCollapsed}
                          onClick={toggleCollapsed}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        >
                          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[var(--teal-light)] font-num text-hint font-bold text-[var(--teal-strong)]">
                            {idx + 1}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-xs font-semibold text-[var(--ink)]">
                              {cardTitle}
                            </span>
                            {isCollapsed && metaParts.length > 0 && (
                              <span className="block truncate text-hint text-[var(--muted)]">
                                {metaParts.join(' · ')}
                              </span>
                            )}
                          </span>
                        </button>
                        <div className="flex shrink-0 items-center gap-2.5">
                          <Button
                            type="button"
                            onClick={toggleCollapsed}
                            className="rounded-full border border-[var(--border)] px-2.5 py-0.5 text-xs font-medium text-[var(--teal)] hover:bg-[var(--surface)]"
                          >
                            {isCollapsed ? 'Edit' : 'Collapse'}
                          </Button>
                          {!readOnly && (
                            <Button
                              type="button"
                              onClick={removeRow}
                              className="text-xs text-[var(--muted)] hover:text-[var(--rust)]"
                            >
                              Remove
                            </Button>
                          )}
                        </div>
                      </div>

                      {!isCollapsed && (
                        <div className="space-y-2.5 pt-2.5 pb-4">
                          <input
                            type="text"
                            disabled={readOnly}
                            value={row.description ?? ''}
                            onChange={(e) => patchRow({ description: e.target.value || undefined })}
                            placeholder="Short description (optional)"
                            className={assessmentInputCls}
                          />

                      <div>
                        <FieldLabel>Area</FieldLabel>
                        {!rowAreas.length && row.region && (
                          <p className="mb-1.5 text-xs text-[var(--muted)]">
                            Recorded region: {regionLabel(row.region)}.
                          </p>
                        )}
                        <ComplaintAreaPicker
                          label={`Secondary complaint ${idx + 1} areas`}
                          sideLabel={`Secondary complaint ${idx + 1} side`}
                          side={row.side}
                          sides={sideChoices(rowAreas, row.region, row.side)}
                          onSideChange={(side) => replaceRow(tidyRadiation({ ...row, side }))}
                          areas={rowAreas}
                          areaSpots={row.areaSpots}
                          onSpotChange={(area, spot) => replaceRow(withAreaSpot(row, area, spot))}
                          radiatesTo={
                            row.symptoms?.includes('Radiating pain')
                              ? cleanAreas(row.radiatesTo)
                              : []
                          }
                          disabled={readOnly}
                          onAreasChange={(next) => replaceRow(withSecondaryAreas(row, next))}
                          offChainActions={[
                            {
                              label: 'Add as another secondary complaint',
                              onClick: addAreaAsSecondary,
                            },
                          ]}
                        />
                      </div>

                      <div className="flex flex-col gap-3 tab:flex-row tab:flex-wrap tab:gap-4">
                        <div>
                          <FieldLabel>Since</FieldLabel>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                            <DurationInput
                              label={`Secondary complaint ${idx + 1} since`}
                              value={row.sinceExact}
                              legacyBand={row.since}
                              readOnly={readOnly}
                              onChange={(d) =>
                                patchRow(
                                  d
                                    ? { sinceExact: d, since: bandFromExact(d.n, d.unit) }
                                    : { sinceExact: undefined, since: undefined }
                                )
                              }
                            />
                            {openSecFirstIds.has(row.id) || Boolean(row.firstEpisode) ? (
                              <span className="inline-flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted)]">
                                <span>First started</span>
                                <DurationInput
                                  label={`Secondary complaint ${idx + 1} first started`}
                                  value={row.firstEpisode}
                                  units={FIRST_STARTED_UNITS}
                                  defaultUnit="years"
                                  readOnly={readOnly}
                                  onChange={(d) =>
                                    patchRow(
                                      d
                                        ? { firstEpisode: d, firstEpisodeAsOf: asOfDate }
                                        : { firstEpisode: undefined, firstEpisodeAsOf: undefined }
                                    )
                                  }
                                />
                                <span>ago</span>
                                {row.firstEpisode && row.firstEpisodeAsOf && (
                                  <span className="text-hint text-[var(--muted)]">
                                    (recorded {dmy(row.firstEpisodeAsOf)})
                                  </span>
                                )}
                              </span>
                            ) : (
                              !readOnly && (
                                <Button
                                  type="button"
                                  onClick={() =>
                                    setOpenSecFirstIds((prev) => new Set(prev).add(row.id))
                                  }
                                  className="text-xs font-medium text-[var(--muted)] hover:text-[var(--teal)]"
                                >
                                  + first started
                                </Button>
                              )
                            )}
                          </div>
                        </div>
                      </div>

                      <div>
                        <FieldLabel>Symptoms</FieldLabel>
                        <div className="flex flex-wrap gap-1">
                          {SYMPTOM_OPTIONS.map((opt) => (
                            <ChipButton
                              key={opt.key}
                              selected={Boolean(row.symptoms?.includes(opt.key))}
                              disabled={readOnly}
                              onClick={() => {
                                const next = toggleInList(row.symptoms, opt.key);
                                patchRow({ symptoms: next.length ? next : undefined });
                              }}
                            >
                              {opt.label}
                            </ChipButton>
                          ))}
                        </div>
                        {row.symptoms?.includes('Radiating pain') && rowAreas.length > 0 && (
                          <div className="mt-2">
                            <RadiatesToRow
                              label={`Secondary complaint ${idx + 1} radiates to`}
                              site={row}
                              disabled={readOnly}
                              onChange={(patch) => replaceRow(tidyRadiation({ ...row, ...patch }))}
                            />
                          </div>
                        )}
                      </div>

                      <div>
                        {!readOnly && (
                          <InlinePlusToggle
                            open={moreOpen}
                            label="More about this complaint"
                            onToggle={() =>
                              setOpenSecMoreIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(row.id)) next.delete(row.id);
                                else next.add(row.id);
                                return next;
                              })
                            }
                          />
                        )}

                        {moreOpen && (
                          <div className="mt-2.5 space-y-2.5 border-t border-[var(--border)]/60 pt-2.5">
                            <div className="flex flex-col gap-3 tab:flex-row tab:flex-wrap tab:gap-4">
                              <div>
                                <FieldLabel>Onset</FieldLabel>
                                <SegmentedChoice
                                  ariaLabel={`Secondary complaint ${idx + 1} onset`}
                                  disabled={readOnly}
                                  value={onsetUiKeyOf(row.onset, row.suddenCause)}
                                  options={ONSET_UI_OPTIONS}
                                  onChange={(k) => {
                                    const onset =
                                      k === 'Sudden:Injury' || k === 'Sudden:Medical'
                                        ? 'Sudden'
                                        : k;
                                    const suddenCause =
                                      k === 'Sudden:Medical' ? 'Medical' : undefined;
                                    patchRow({ onset, suddenCause });
                                  }}
                                />
                                {row.onset === 'Sudden' && row.suddenCause === 'Medical' && (
                                  <div className="mt-2 grid grid-cols-1 gap-2 border-l-2 border-[var(--teal)]/40 pl-2.5 tab:grid-cols-[1.4fr_1fr]">
                                    <input
                                      type="text"
                                      aria-label={`Secondary complaint ${idx + 1} diagnosis or event`}
                                      disabled={readOnly}
                                      value={row.mechanism ?? ''}
                                      onChange={(e) =>
                                        patchRow({ mechanism: e.target.value || undefined })
                                      }
                                      placeholder="Diagnosis / event"
                                      className={`${assessmentInputCls} text-xs`}
                                    />
                                    <Button
                                      type="button"
                                      aria-label={`Secondary complaint ${idx + 1} onset date`}
                                      aria-expanded={openSecDateIds.has(row.id)}
                                      disabled={readOnly}
                                      onClick={() =>
                                        setOpenSecDateIds((prev) => {
                                          const next = new Set(prev);
                                          if (next.has(row.id)) next.delete(row.id);
                                          else next.add(row.id);
                                          return next;
                                        })
                                      }
                                      className={`font-num min-h-8 rounded-lg border px-2.5 py-1 text-left text-xs font-medium tabular-nums transition-colors disabled:opacity-60 ${
                                        openSecDateIds.has(row.id)
                                          ? 'border-[var(--teal)] bg-[var(--teal-light)] text-[var(--teal-strong)]'
                                          : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--teal)]'
                                      }`}
                                    >
                                      {row.injuryDate ? dmy(row.injuryDate) : 'Date…'}
                                    </Button>
                                    {openSecDateIds.has(row.id) && !readOnly && (
                                      <div className="tab:col-span-2">
                                        <PartialDateLine
                                          value={row.injuryDate}
                                          today={asOfDate}
                                          ariaLabel={`Secondary complaint ${idx + 1} onset date`}
                                          onChange={(next) => patchRow({ injuryDate: next })}
                                          onClose={() =>
                                            setOpenSecDateIds((prev) => {
                                              const next = new Set(prev);
                                              next.delete(row.id);
                                              return next;
                                            })
                                          }
                                        />
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                              <div>
                                <FieldLabel>Pain (0–10)</FieldLabel>
                                <div className="space-y-1.5">
                                  <NrsStrip
                                    label={`Secondary complaint ${idx + 1} pain now`}
                                    value={row.nrs?.current}
                                    disabled={readOnly}
                                    onChange={(current) => {
                                      const nextNrs = { ...(row.nrs ?? {}), current };
                                      if (current === undefined) delete nextNrs.current;
                                      patchRow({
                                        nrs: Object.keys(nextNrs).length ? nextNrs : undefined,
                                      });
                                    }}
                                  />
                                  {(() => {
                                    const was = previous?.chiefComplaint.secondaryComplaints?.find((x) => x.id === row.id);
                                    const text = [
                                      was?.nrs?.current !== undefined ? `${was.nrs.current}/10` : '',
                                      was?.nrs?.worst !== undefined ? `worst ${was.nrs.worst}/10` : '',
                                      was?.severity && !was.nrs ? was.severity : '',
                                    ].filter(Boolean).join(', ');
                                    return text ? (
                                      <span data-testid="sec-nrs-last" className="font-num block text-xs text-[var(--muted)] tabular-nums">
                                        last: {text}
                                      </span>
                                    ) : null;
                                  })()}
                                  {openSecWorstIds.has(row.id) || row.nrs?.worst !== undefined ? (
                                    <div className="space-y-1">
                                      <span className="block text-hint font-medium text-[var(--muted)]">
                                        Worst
                                      </span>
                                      <NrsStrip
                                        label={`Secondary complaint ${idx + 1} pain worst`}
                                        value={row.nrs?.worst}
                                        disabled={readOnly}
                                        onChange={(worst) => {
                                          const nextNrs = { ...(row.nrs ?? {}), worst };
                                          if (worst === undefined) delete nextNrs.worst;
                                          patchRow({
                                            nrs: Object.keys(nextNrs).length ? nextNrs : undefined,
                                          });
                                        }}
                                      />
                                    </div>
                                  ) : (
                                    !readOnly && (
                                      <InlinePlusToggle
                                        open={false}
                                        label="Worst"
                                        onToggle={() =>
                                          setOpenSecWorstIds((prev) => new Set(prev).add(row.id))
                                        }
                                      />
                                    )
                                  )}
                                  {row.severity && !row.nrs && (
                                    <p className="text-hint text-[var(--muted)]">
                                      Recorded severity: {row.severity}
                                    </p>
                                  )}
                                </div>
                              </div>
                              <div>
                                <FieldLabel>Relation to primary</FieldLabel>
                                <SegmentedChoice
                                  ariaLabel={`Secondary complaint ${idx + 1} relation`}
                                  disabled={readOnly}
                                  value={row.relation}
                                  options={SECONDARY_RELATION}
                                  onChange={(relation) => patchRow({ relation })}
                                />
                              </div>
                            </div>

                            {secAgg.length > 0 && (
                              <div>
                                <FieldLabel>Aggravating</FieldLabel>
                                <div className="flex flex-wrap gap-1">
                                  {secAgg.map((m) => (
                                    <ChipButton
                                      key={m}
                                      selected={Boolean(row.aggravating?.includes(m))}
                                      disabled={readOnly}
                                      onClick={() => {
                                        const next = toggleInList(row.aggravating, m);
                                        patchRow({ aggravating: next.length ? next : undefined });
                                      }}
                                    >
                                      {m}
                                    </ChipButton>
                                  ))}
                                </div>
                              </div>
                            )}

                            <div className="flex flex-col gap-3 tab:flex-row tab:flex-wrap tab:gap-4">
                              <div>
                                <FieldLabel>Easing</FieldLabel>
                                <div className="flex flex-wrap gap-1">
                                  {EASING_OPTIONS.map((e) => (
                                    <ChipButton
                                      key={e}
                                      selected={Boolean(row.easing?.includes(e))}
                                      disabled={readOnly}
                                      onClick={() => {
                                        const next = toggleInList(row.easing, e);
                                        patchRow({ easing: next.length ? next : undefined });
                                      }}
                                    >
                                      {e}
                                    </ChipButton>
                                  ))}
                                </div>
                              </div>
                              <div>
                                <FieldLabel>Trend</FieldLabel>
                                <SegmentedChoice
                                  ariaLabel={`Secondary complaint ${idx + 1} trend`}
                                  disabled={readOnly}
                                  value={row.trend}
                                  options={TREND_OPTIONS}
                                  onChange={(trend) => patchRow({ trend })}
                                />
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                      </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Psychosocial (yellow flags) */}
            {psychOpen && (
              <div className="space-y-2.5 border-t border-[var(--border)]/60 pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
                    Psychosocial (yellow flags)
                  </span>
                  <ChipButton
                    selected={Boolean(payload.statements?.noPsychosocialConcerns)}
                    disabled={readOnly}
                    onClick={() =>
                      onChange((prev) => {
                        const nextOn = !prev.statements?.noPsychosocialConcerns;
                        return {
                          ...prev,
                          chiefComplaint: {
                            ...prev.chiefComplaint,
                            ...(nextOn ? { psychosocial: undefined } : {}),
                          },
                          statements: {
                            ...prev.statements,
                            noPsychosocialConcerns: nextOn ? true : undefined,
                          },
                        };
                      })
                    }
                  >
                    ✓ No psychosocial concerns
                  </ChipButton>
                </div>

                <div className="divide-y divide-[var(--border)]/60">
                  {PSYCHOSOCIAL_ITEMS.map((label) => {
                    const cur = (cc.psychosocial ?? []).find((x) => x.label === label);
                    return (
                      <div
                        key={label}
                        className="flex flex-wrap items-center justify-between gap-2 py-2"
                      >
                        <span className="text-xs font-medium text-[var(--ink)]">{label}</span>
                        <SegmentedChoice
                          ariaLabel={label}
                          disabled={readOnly}
                          value={cur?.level}
                          options={[
                            { key: 'Some concern', label: 'Some concern' },
                            { key: 'Significant', label: 'Significant' },
                          ]}
                          onChange={(level) => {
                            onChange((prev) => {
                              const rest = (prev.chiefComplaint.psychosocial ?? []).filter(
                                (x) => x.label !== label
                              );
                              const next = level ? [...rest, { label, level }] : rest;
                              return {
                                ...prev,
                                chiefComplaint: {
                                  ...prev.chiefComplaint,
                                  psychosocial: next.length ? next : undefined,
                                },
                                statements: next.length
                                  ? { ...prev.statements, noPsychosocialConcerns: undefined }
                                  : prev.statements,
                              };
                            });
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Work & sport */}
            {workOpen && (
              <div className="space-y-3 border-t border-[var(--border)]/60 pt-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
                  Work &amp; sport
                </div>
                <div>
                  <FieldLabel>Occupation</FieldLabel>
                  <div className="flex flex-wrap gap-1.5">
                    {OCCUPATION_OPTIONS.map((o) => (
                      <ChipButton
                        key={o.key}
                        selected={cc.occupation === o.key}
                        disabled={readOnly}
                        onClick={() =>
                          updateCC({ occupation: cc.occupation === o.key ? undefined : o.key })
                        }
                      >
                        {o.label}
                      </ChipButton>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 tab:grid-cols-2">
                  <div>
                    <FieldLabel htmlFor={sportFold.folded ? undefined : 'cc-activity'}>Activity / sport</FieldLabel>
                    {sportFold.folded && !readOnly ? (
                      <p data-testid="cc-sport-from-profile" className="flex flex-wrap items-center gap-2 text-sm text-[var(--ink)]">
                        {athlete}
                        <Button type="button" onClick={sportFold.open} className={revealChipSmCls}>+ Other activity</Button>
                      </p>
                    ) : (() => {
                      const chosen = activitiesOf(cc);
                      const hasSport = chosen.some((a) => a !== 'None / not active');
                      return (
                        <div className="space-y-2">
                          {chosen.length > 0 && (
                            <div
                              data-testid="cc-activities-chips"
                              className="flex flex-wrap gap-1.5"
                            >
                              {chosen.map((act) => (
                                <span
                                  key={act}
                                  className="inline-flex items-center gap-1 rounded-full border border-[var(--teal)] bg-[var(--teal-mist)] px-2.5 py-0.5 text-xs font-medium text-[var(--teal-strong)]"
                                >
                                  <span>{act}</span>
                                  {!readOnly && (
                                    <Button
                                      type="button"
                                      aria-label={`Remove ${act}`}
                                      onClick={() => {
                                        const next = chosen.filter((x) => x !== act);
                                        updateCC({
                                          ...withActivities(next),
                                          ...(next.some((a) => a !== 'None / not active')
                                            ? {}
                                            : { sportLevel: undefined }),
                                        });
                                      }}
                                      className="text-[var(--teal-strong)] hover:text-[var(--rust)]"
                                    >
                                      ×
                                    </Button>
                                  )}
                                </span>
                              ))}
                            </div>
                          )}
                          {!readOnly && (
                            <select
                              id="cc-activity"
                              disabled={readOnly}
                              value=""
                              onChange={(e) => {
                                const val = e.target.value;
                                if (!val) return;
                                if (val === 'None / not active') {
                                  updateCC({
                                    ...withActivities(['None / not active']),
                                    sportLevel: undefined,
                                  });
                                } else {
                                  const next = [
                                    ...chosen.filter((x) => x !== 'None / not active' && x !== val),
                                    val,
                                  ];
                                  updateCC(withActivities(next));
                                }
                              }}
                              className={`${assessmentSelectCls} w-full`}
                            >
                              <option value="">
                                {chosen.length > 0 ? '+ Add another activity…' : 'Select…'}
                              </option>
                              <option value="None / not active">None / not active</option>
                              {ACTIVITY_GROUPS.map((g) => (
                                <optgroup key={g.label} label={g.label}>
                                  {g.options
                                    .filter((opt) => !chosen.includes(opt))
                                    .map((opt) => (
                                      <option key={opt} value={opt}>
                                        {opt}
                                      </option>
                                    ))}
                                </optgroup>
                              ))}
                              {!chosen.includes('Other') && <option value="Other">Other</option>}
                            </select>
                          )}
                          {(hasSport || Boolean(cc.sportLevel)) && (
                            <div className="pt-0.5">
                              <FieldLabel>Sport level</FieldLabel>
                              <SegmentedChoice
                                ariaLabel="Sport level"
                                disabled={readOnly}
                                value={cc.sportLevel}
                                options={SPORT_LEVEL_OPTIONS}
                                onChange={(sportLevel) => updateCC({ sportLevel })}
                              />
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                  <div>
                    <FieldLabel htmlFor="cc-demands">Specific demands</FieldLabel>
                    <input
                      id="cc-demands"
                      type="text"
                      disabled={readOnly}
                      value={cc.specificDemands ?? ''}
                      onChange={(e) => updateCC({ specificDemands: e.target.value || undefined })}
                      placeholder="e.g. prolonged sitting, heavy lifting"
                      className={assessmentInputCls}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Subjective notes */}
            {subjNotesOpen && (
              <div className="border-t border-[var(--border)]/60 pt-3">
                <FieldLabel htmlFor="cc-subjective-notes">Subjective notes</FieldLabel>
                <textarea
                  id="cc-subjective-notes"
                  rows={2}
                  disabled={readOnly}
                  value={payload.notes?.subjective ?? ''}
                  onChange={(e) =>
                    onChange((prev) => ({
                      ...prev,
                      notes: { ...prev.notes, subjective: e.target.value || undefined },
                    }))
                  }
                  placeholder="Anything the chips did not capture (dictation works here)"
                  className={`${assessmentInputCls} max-w-[75ch]`}
                />
              </div>
            )}
          </Block>
        </div>
      )}
    </div>
  );
}
