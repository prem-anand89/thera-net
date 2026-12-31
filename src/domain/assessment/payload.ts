/**
 * Core Assessment payload v1.4 — the types, written from the prototype's
 * PAYLOAD_SPEC_V1_4.md (Clinical-Note repo; tag `prototype-final`).
 *
 * The v1.3 shape and `PAYLOAD_VERSION = '1.3'` in `../coreAssessment.ts` stay
 * as they are: the legacy editor writes `version: PAYLOAD_VERSION`, so bumping
 * it now would make that editor save v1.3-shaped notes labelled 1.4. The bump
 * happens in the P3 flip. Until then the new editor is the only writer of
 * 1.4 and `upcastToV14()` is the only way in.
 *
 * Rules (spec section 0): store inputs, never derived values; an untouched
 * field is absent, never "normal"; red flags are never carried forward.
 */
import type { SurgeryEntry, TraumaEntry } from '../coreAssessment';

export const PAYLOAD_VERSION_V14 = '1.4' as const;

export const REGION_KEYS = [
  'Head / Face',
  'Cervical Spine',
  'Thoracic Spine',
  'Lumbar Spine',
  'Shoulder',
  'Elbow',
  'Wrist / Hand',
  'Hip',
  'Knee',
  'Ankle / Foot',
] as const;
export type RegionKey = (typeof REGION_KEYS)[number];

/** Complaint areas (owner, 2026-12-02): the exact site of a complaint, each tied to one Stecco segment and
 *  deriving its exam region. Definitions and rules: `complaintAreas.ts`. Body order, head to foot. */
export const COMPLAINT_AREA_KEYS = [
  'head', 'face', 'neck',
  'chest', 'upperBack', 'abdomen', 'lowBack', 'pelvis', 'sij',
  'scapula', 'shoulder', 'upperArm', 'elbow', 'forearm', 'wrist', 'hand',
  'hip', 'groin', 'buttock', 'thigh', 'knee', 'lowerLeg', 'ankle', 'foot', 'heel',
] as const;
export type ComplaintAreaKey = (typeof COMPLAINT_AREA_KEYS)[number];

/** A side of the body part: front, back, inner, outer. The letters are the FM chart's own (an, re, me, la). */
export type AreaFace = 'An' | 'Re' | 'Me' | 'La';
/** Where exactly inside one complaint area: `areaSpots.ts` has the choices and the wording. */
export interface AreaSpot {
  faces?: AreaFace[];
  spots?: string[];
  other?: string;
}

/** Where a complaint is (shared by the chief complaint and every secondary complaint). All optional: a note
 *  without `complaintAreas` is an older note and keeps its region-only behaviour and wording. */
export interface ComplaintSiteV14 {
  /** Index 0 is the main area (★). A connected run of neighbouring segments, at most 3 distinct segments. */
  complaintAreas?: ComplaintAreaKey[];
  /** Where exactly the patient feels it inside a chosen area. */
  areaSpots?: Partial<Record<ComplaintAreaKey, AreaSpot>>;
  /** Radiating pain: where it is felt (never opens an exam). Counts toward the 3 segments. */
  radiatesTo?: ComplaintAreaKey[];
  /** Side of the radiating limb when the complaint itself is Central / unset (e.g. central low back → right foot). */
  radiationSide?: 'Left' | 'Right' | 'Bilateral';
}

/** `Central` is offered for the spine only (owner, 2026-11-27): central vs one-sided back / neck pain. */
export type Side = 'Left' | 'Right' | 'Bilateral' | 'Central' | 'N/A';
export type HeadFaceProblem =
  'Headache' | 'Jaw (TMJ)' | 'Facial palsy' | 'Facial pain / TN' | 'Dizziness / vertigo';
export type SinceBand =
  '<1 week' | '1-4 weeks' | '1-3 months' | '3-6 months' | '6+ months' | 'Years';
export type SinceUnit = 'days' | 'weeks' | 'months' | 'years';
export type SuddenCause = 'Injury' | 'Medical';
export type Response3 = 'Better' | 'Same' | 'Worse';

export type NonMechanicalTrigger =
  | 'After meals'
  | 'Deep breathing'
  | 'Lying flat'
  | 'Around menstruation'
  | 'Stress'
  | 'Poor sleep'
  | 'Skipped meals / dehydration'
  | 'Weather / cold / AC'
  /** Legacy value kept readable/printable for older notes. */
  | 'Stress or long screen time';

export interface PainProfileV14 {
  nrs: { current?: number; best?: number; worst?: number };
  aggravating: string[];
  aggravatingOther?: string;
  easing: string[];
  pattern?: 'Constant' | 'Intermittent';
  worseTimeOfDay?: ('AM' | 'PM' | 'Night')[];
  sleepDisturbed?: boolean;
  aggravatingNonMechanical?: NonMechanicalTrigger[];
}

export interface SecondaryComplaintV14 extends ComplaintSiteV14 {
  id: string;
  description?: string;
  region?: string;
  side?: Side;
  since?: SinceBand;
  sinceExact?: { n: number; unit: SinceUnit; to?: number; approx?: true };
  firstEpisode?: { n: number; unit: SinceUnit; to?: number };
  /** Clinic date (YYYY-MM-DD) when `firstEpisode` was recorded; preserved on carry-forward. */
  firstEpisodeAsOf?: string;
  pattern?: 'Constant' | 'Intermittent';
  symptoms?: string[];
  onset?: string;
  suddenCause?: SuddenCause;
  mechanism?: string;
  injuryDate?: string;
  /** Numeric pain score (0–10) for this secondary complaint (C11). Replaces `severity` for new entries. */
  nrs?: { current?: number; worst?: number };
  /** Legacy Mild / Moderate / Severe rating kept readable/printable for older notes. */
  severity?: 'Mild' | 'Moderate' | 'Severe';
  aggravating?: string[];
  aggravatingOther?: string;
  relation?: 'Compensatory' | 'Referred' | 'Unrelated';
  easing?: string[];
  trend?: 'Improving' | 'Stable' | 'Worsening';
}

export interface TrackedSymptomV14 {
  id: string;
  label: string;
  measure: '0-10' | 'per-week';
  value?: number;
}

export interface ChiefComplaintV14 extends ComplaintSiteV14 {
  presentingProblem?: string;
  anatomicalRegion: RegionKey | '';
  headFaceProblems?: HeadFaceProblem[];
  side?: Side;
  primaryComplaint?: string[];
  onset?: 'Insidious' | 'Sudden' | 'Post-Surgical' | 'Flare-up';
  /** Distinguishes Injury (default when absent) from Illness / medical when `onset === 'Sudden'` (C3). */
  suddenCause?: SuddenCause;
  mechanism?: string;
  injuryDate?: string;
  postSurgical?: {
    category?: string;
    procedure?: string;
    surgeryType?: string;
    surgeryDate?: string;
    /** The surgery is elsewhere but did start this problem (answered Yes; e.g. shoulder stiffness after a mastectomy). */
    startedProblem?: true;
  };
  since?: SinceBand;
  sinceExact?: { n: number; unit: SinceUnit; to?: number; approx?: true };
  firstEpisode?: { n: number; unit: SinceUnit; to?: number };
  /** Clinic date (YYYY-MM-DD) when `firstEpisode` was recorded; preserved on carry-forward. */
  firstEpisodeAsOf?: string;
  sinceDerivedFrom?: 'surgeryDate' | 'injuryDate';
  episodePattern?: 'First' | 'Recurrent' | 'Chronic';
  trend?: 'Improving' | 'Stable' | 'Worsening';
  painProfile?: PainProfileV14;
  limitedActivities?: string[];
  systemicSymptoms?: string[];
  systemicNoneReported?: boolean;
  systemicDetail?: {
    symptom: string;
    duration?: 'Days' | 'Weeks' | 'Months' | 'Years';
    frequency?: 'Constant' | 'Intermittent' | 'Occasional';
    note?: string;
  }[];
  systemicNotes?: string;
  /** 1–3 patient symptoms tracked between visits (C10); carried to re-assessments without values. */
  trackedSymptoms?: TrackedSymptomV14[];
  internalLocation?: ('Chest' | 'Upper abdomen' | 'Lower abdomen / pelvis' | 'Head & neck')[];
  systemicRelation?: 'linked' | 'separate';
  lead?: 'msk' | 'internal';
  secondaryComplaints?: SecondaryComplaintV14[];
  psychosocial?: { label: string; level: 'Some concern' | 'Significant' }[];
  occupation?: string;
  /** Legacy single activity; kept in sync as the first item of `activities` on save (C5). */
  activity?: string;
  /** Multi-select sports / physical activities (C5). Read via `activitiesOf(cc)`. */
  activities?: string[];
  /** Optional sport intensity level (C5); distinct from History's `activityLevel`. */
  sportLevel?: 'Recreational' | 'Competitive';
  specificDemands?: string;
  neuro?: { affectedSide?: string; howStarted?: string; symptoms?: string[] };
}

/** What is still left after a past surgery or injury (shown when Residual issues or Still symptomatic is chosen). */
export const RESIDUAL_TAGS = ['Stiffness', 'Weakness', 'Instability', 'Occasional pain'] as const;
export type ResidualTag = (typeof RESIDUAL_TAGS)[number];

export type ConditionStatus = 'Current' | 'Past' | 'Active' | 'In remission';

export interface ConditionDetail {
  status?: ConditionStatus;
  /** Partial date: `2018`, `2018-03`. */
  since?: string;
  note?: string;
  /** "Under treatment": who / what, free text. */
  treatment?: string;
  /** Treatment-relevant cautions the therapist ticked (e.g. "Lymphoedema risk"). Highlighted, never blocking. */
  cautions?: string[];
}

export interface MedicationEntry {
  name: string;
  status?: 'Current' | 'Past';
  /** "Since 2018", "Mar – Jun 2023", "Sep 2026". */
  period?: string;
  /** Injections: where. */
  site?: string;
  reason?: string;
}

export interface HistoryV14 {
  /** Partial ISO dates (`YYYY`, `YYYY-MM`, `YYYY-MM-DD`). Rows keep any v1.3 fields on upcast. */
  surgeries?: (Partial<SurgeryEntry> & {
    date?: string;
    region?: string;
    /** The area picked (same 25 as the complaint); `region` is derived from it. Older rows have only `region`. */
    area?: ComplaintAreaKey;
    side?: string;
    detail?: string;
    recovery?: 'Full' | 'Partial' | 'Ongoing' | 'Unknown';
    residual?: ResidualTag[];
    adherentScar?: boolean;
  })[];
  traumas?: (Partial<TraumaEntry> & {
    date?: string;
    region?: string;
    area?: ComplaintAreaKey;
    side?: string;
    detail?: string;
    recovery?: 'Full' | 'Partial' | 'Ongoing' | 'Unknown';
    residual?: ResidualTag[];
    adherentScar?: boolean;
  })[];
  previousPainHistory?: Record<string, unknown>[];
  medicalConditions?: string[];
  /** Per-condition details, keyed by the condition's name in `medicalConditions`. Absent = current, no date. */
  conditionDetails?: Record<string, ConditionDetail>;
  /** Legacy single line; read through `medicationsOf`, replaced by `medicationList` on the first edit. */
  medications?: string;
  medicationList?: MedicationEntry[];
  /** Quick chips: "Chemo / radiotherapy", "Dialysis", "Physio elsewhere", "Other". */
  treatmentElsewhere?: string[];
  allergies?: string;
  family?: { relation: string; condition: string }[];
  smoking?: string;
  alcohol?: string;
  [more: string]: unknown;
}

export interface ScreeningV14 {
  /** Absent when screening was skipped (a skipped Safety prints nothing). */
  redFlags?: Record<string, 'Yes' | 'No'>;
  redFlagBulkNegative?: boolean;
  /** 'all': red flags are asked for every region in the note (main and extra areas, secondary complaints, niggles). Absent on
   *  notes completed before 2026-12-30: those read by the main region only, so they and their prints stay as they were. */
  redFlagScope?: 'all';
  /** Yes answers brought from an earlier assessment and not confirmed yet: the date (YYYY-MM-DD) each was recorded. */
  unconfirmed?: { bloodThinner?: string; implants?: string };
  disposition?: {
    action?:
      | 'Emergency escalation'
      | 'Urgent referral'
      | 'Routine referral'
      | 'GP / specialist contact'
      | 'Monitor with safety-netting'
      | 'Other';
    rationale?: string;
    advice?: string;
  };
  bloodThinner?: { yes: boolean; details?: string };
  implants?: { yes: boolean; details?: string };
  pregnancy?: 'Yes' | 'No' | 'N/A';
}

export interface RomRowV14 {
  /** Region the row was examined under (set when the row is added). Absent on older rows: read as the primary region. */
  region?: RegionKey;
  movement: string;
  side?: 'R' | 'L' | 'Value';
  active?: number;
  passive?: number;
  full?: boolean;
  endFeel?: string;
  painful?: boolean;
  painNote?: string;
  /** What the therapist thinks limits the movement. FM doesn't read it. */
  limitedBy?: string[];
  /** Hand behind back only: the level reached ("T7"), in place of degrees. */
  level?: string;
  unit: 'deg' | 'cm';
}
export type MmtGrade = '0' | '1' | '2' | '2-' | '2+' | '3' | '3-' | '3+' | '4' | '4-' | '4+' | '5';
export type StrengthToolV14 = 'hhd' | '1rm' | 'isokinetic' | 'none';
export interface StrengthRowV14 {
  /** Region the row was examined under (see RomRowV14.region). */
  region?: RegionKey;
  muscle: string;
  side?: 'R' | 'L' | 'Value';
  grade?: MmtGrade;
  gradeHidden?: boolean;
  peak?: number;
  trials?: number[];
  unit?: 'N' | 'kg' | 'lb';
  painful?: boolean;
  method?: 'make' | 'break';
  position?: string;
  /** How the force was measured (sports spec 6.3): LSI only compares rows with the same tool and position.
   *  Blank reads as a hand-held dynamometer when the row has a force value. */
  tool?: StrengthToolV14;
}
export interface NamedFindingV14 {
  name: string;
  side?: string;
  value?: string;
  note?: string;
  /** Functional screening only: movement faults seen during this task (e.g. single-leg squat → R dynamic knee
   *  valgus). Each fault keeps its own side. A "Gait" row holds gait observations. (Owner, 2026-11-25.) */
  faults?: { fault: string; side?: 'R' | 'L' | 'Bilateral' }[];
}
export type FindingSide = 'R' | 'L' | 'Both';
/** Where a finding is. `site` is a muscle (Muscle bulk, Trigger points, Spasm) or a structure (Tenderness, Effusion,
 *  Warmth, Crepitus, Texture), or a local deformity name (Deformity). */
export interface FindingWhereV14 {
  region?: RegionKey;
  side?: FindingSide;
  site?: string;
  /** Which finger or toe (hand and foot deformities), e.g. 'Index finger', 'Great toe'. */
  digit?: string;
  /** Degrees of a fixed flexion deformity. */
  degrees?: number;
}

export interface PostureV14 {
  normal?: boolean;
  seen?: 'Standing' | 'Sitting';
  findings?: { item: string; side?: FindingSide; sub?: string; other?: true }[];
  measures?: {
    legTrue?: { R?: number; L?: number };
    legApparent?: { R?: number; L?: number };
    /** Only when no numbers are typed. */
    legShortSide?: 'R' | 'L';
    /** -12..+12 */
    fpi?: { R?: number; L?: number };
    /** mm */
    navicularDrop?: { R?: number; L?: number };
    /** degrees */
    qAngle?: { R?: number; L?: number };
    /** cm */
    scapularDistance?: { R?: number; L?: number };
    /** degrees */
    cva?: number;
  };
  relevant?: boolean;
}

/** One battery test row (sports spec section 4); the shape `readMeasure` reads from `objective.tests`. Unused tests are not stored. */
export type TestRowV14 = import('../sports/types').TestRow;

export interface ObjectiveV14 {
  /** Sports battery rows (additive, optional). Only tests the physio entered are stored. */
  tests?: TestRowV14[];
  /** The involved side chosen in the Battery block when neither the pathway nor the complaint names one. Removed when toggled off. */
  testsInvolvedSide?: 'R' | 'L';
  rom?: RomRowV14[];
  strength?: StrengthRowV14[];
  specialTests?: {
    test: string;
    side?: 'R' | 'L';
    result: 'Positive' | 'Negative' | 'Equivocal';
    /** Optional graded result (Knee only): Lachman's '0' | '1+' | '2+' | '3+'; pivot shift '0' | 'Glide' | 'Clunk' | 'Gross'.
     *  `result` stays the binary reading; a grade sets it (0 = Negative, else Positive). */
    grade?: string;
    note?: string;
    region?: RegionKey;
  }[];
  /** One entry per place: the same finding at different places makes separate entries (key: finding + where). */
  observation?: { finding: string; grade?: string; where?: FindingWhereV14; other?: true }[];
  palpation?: {
    finding: string;
    /** Legacy only: read, never written again. */
    site?: string[];
    /** 'Diffuse' for diffuse tenderness; legacy 'Localised' is still read. */
    grade?: string;
    /** Tenderness grade, optional, per site. */
    severity?: 'I' | 'II' | 'III' | 'IV';
    where?: FindingWhereV14;
    /** A typed "+ Other…" entry: `finding` holds the typed text. */
    other?: true;
  }[];
  /** Static alignment and a few measures (the Posture row). */
  posture?: PostureV14;
  jointMobility?: NamedFindingV14[];
  muscleLength?: NamedFindingV14[];
  functionalScreen?: NamedFindingV14[];
  /** Neurodynamic tests (slump, SLR, ULTT …): `value` holds the result. Missing from the prototype export; added 2026-11-24. */
  neurodynamics?: NamedFindingV14[];
  neuroScreen?: {
    dermatomes?: unknown;
    myotomes?: unknown;
    reflexes?: unknown;
    /** Upper motor neurone signs (spine regions): Hoffmann's, Babinski, ankle clonus (owner, 2026-11-28). */
    umn?: Partial<Record<string, { R?: 'Negative' | 'Positive'; L?: 'Negative' | 'Positive' }>>;
  };
  /** Generalised joint hypermobility, Beighton 0–9 — separate from focal joint mobility (owner, 2026-11-28). */
  beighton?: number;
  /** Optional post-op / acute swelling, girth and incision findings (C8). */
  swellingIncision?: SwellingIncisionV14;
}

export interface GirthMeasurementV14 {
  /** Named anatomical level, e.g. "Joint line", "10 cm above patella", "Ankle". */
  level: string;
  method?: 'circumference' | 'figure-of-8';
  left?: number;
  right?: number;
}

export type SweepTestGrade = '0' | 'Trace' | '1+' | '2+' | '3+';

export type IncisionStatus =
  | 'Clean & dry'
  | 'Healing well'
  | 'Erythema / warmth'
  | 'Drainage / dehiscence'
  | 'Healed scar'
  | 'Adherent scar';

export interface SwellingIncisionV14 {
  girth?: GirthMeasurementV14[];
  sweepTest?: SweepTestGrade;
  incisionStatus?: IncisionStatus;
  incisionNote?: string;
}

export interface ImpressionV14 {
  workingDiagnosis?: string;
  irritability?: 'Low' | 'Moderate' | 'High';
  prognosis?: 'Favorable' | 'Guarded' | 'Poor';
  precautions?: string;
  reasoning?: string;
}

/** Where a treatment or exercise was applied: a region key, 'General', or (older notes) typed text. */
export type TreatmentSide = 'R' | 'L' | 'Both';
/** One exercise inside an exercise treatment ("Strengthening: clamshells 3 × 12, R hip"). */
/** Present on an Intervention exercise line the therapist marked "Add to HEP" (an empty object = marked, nothing extra). */
export interface ExerciseHomeV14 {
  frequency?: HepLineV14['frequency'];
  cue?: string;
  progression?: string;
}
export interface ExerciseLineV14 {
  name: string;
  /** The HEP library exercise this line was picked from or matched to. Cleared when the name is edited. */
  exerciseId?: string;
  /** Set = this exercise is for the patient's home program. */
  home?: ExerciseHomeV14;
  sets?: number;
  reps?: number;
  /** Hold in seconds. */
  hold?: number;
  load?: string;
  /** Absent = the treatment's own region. */
  region?: string;
  side?: TreatmentSide;
}
export interface InterventionDoseV14 {
  category: 'Manual therapy' | 'Modality' | 'Therapeutic exercise';
  type: string;
  /** Older notes only: per-treatment response. New notes use `TreatmentV14.categoryResponse`. */
  response?: Response3;
  /** Absent = the main complaint's region. A RegionKey, 'General', or typed text on older notes. */
  region?: string;
  side?: TreatmentSide;
  /** Exercise treatments: one line per exercise. Older notes use the single `exercise` / `sets` / `reps` / `load`. */
  exercises?: ExerciseLineV14[];
  /** Joint mobilisation technique (e.g. Maitland, Mulligan (MWM), SNAG, Kaltenborn, HVT (thrust), Other). */
  technique?: string;
  grade?: 'I' | 'II' | 'III' | 'IV' | 'V';
  duration?: string;
  parameters?: string;
  location?: string;
  contraindicationsChecked?: boolean;
  exercise?: string;
  sets?: number;
  reps?: number;
  load?: string;
  rpe?: number;
  assistance?: string;
}
export interface TreatmentV14 {
  /** v1.3 session block, kept on upcast (its `response` is mapped to Better / Same / Worse). */
  session?: Record<string, unknown> & { response?: Response3 | '' };
  interventionDosage?: InterventionDoseV14[];
  /** Response per treatment category for this visit (owner, 2026-11-26). `session.response` is the whole visit. */
  categoryResponse?: Partial<Record<InterventionDoseV14['category'], Response3>>;
  loadManagement?: {
    weightBearing?: string;
    brace?: string;
    romLimit?: string;
    sling?: string;
    motionPermission?: string;
    liftCap?: string;
    painCeiling?: string;
    volumeCap?: string;
    restrictions?: string;
  };
  notes?: string;
  /** What the patient was told to do or avoid (owner, 2026-12-25). Separate from `notes`; never copied from the last visit. */
  adviceGiven?: string;
}

export interface HepLineV14 {
  name: string;
  /** The HEP library exercise this line came from, when it was imported from the patient's home program. Absent on typed lines. */
  exerciseId?: string;
  sets?: number;
  reps?: number;
  hold?: number;
  load?: string;
  frequency?: 'Daily' | '2x/day' | 'EOD' | 'PRN';
  cue?: string;
  progression?: string;
  adherenceBarrier?: string;
  category?: string;
}
export interface HepV14 {
  /** Older notes (and exercises typed straight into Home exercises): the home program lines. Newer notes mark Intervention exercise lines instead; read both through `homeExercises`. */
  exercises?: HepLineV14[];
  /** One note on what may get in the way of the home program (time, space, pain). Older notes hold this per exercise. */
  adherenceBarrier?: string;
}

export interface GoalV14 {
  description: string;
  linkedPriority?: string;
  measureBaseline?: string;
  target?: string;
  targetDate?: string;
  term: 'Short-term' | 'Long-term';
  status: 'Active' | 'Progressing' | 'Met' | 'Revised' | 'Discontinued';
  reason?: string;
}
export interface PlanV14 {
  goals?: GoalV14[];
  phase?: 'Acute' | 'Subacute' | 'Chronic' | 'Maintenance' | 'RTS prep' | 'Discharge';
  dischargeReason?: 'Goals met' | 'Plateau' | 'Self-discharged' | 'Referred back';
  frequencyPerWeek?: number;
  durationWeeks?: number;
  nextReview?: string;
  criteria?: string;
  education?: string[];
  nextVisitMemo?: string;
}

export type TemplateIdV14 =
  | 'postop-tkr'
  | 'postop-acl'
  | 'postop-thr'
  | 'postop-rc'
  | 'postop-labral'
  | 'postop-lumbar'
  | 'postop-achilles';

export const NARRATIVE_SECTION_IDS = [
  'sec-chief-complaint',
  'cc-secondary',
  'sec-history',
  'sec-safety-checkpoint',
  'sec-clinical-impression',
  'sec-plan-goals',
] as const;
export type NarrativeSectionId = (typeof NARRATIVE_SECTION_IDS)[number];

/** Symptoms the body chart colours. Other primary symptoms (instability, breathlessness …) are not coloured. */
export const CHART_SYMPTOMS = [
  'Pain',
  'Stiffness',
  'Weakness',
  'Numbness/tingling',
  'Swelling',
] as const;
export type ChartSymptom = (typeof CHART_SYMPTOMS)[number];

/** A symptom area the therapist marked directly on the body chart ("Mark symptom here"), e.g. widespread pain.
 *  `segment` is a body-chart key: `CODE|Left`, `CODE|Right` or `CODE|N/A` (see `bodyChartSegments.ts`). */
export interface BodyChartMarkV14 {
  segment: string;
  symptom: ChartSymptom;
  note?: string;
}

/** One dated vitals reading (same shape as the v1.3 `generalHealth.vitals` entries). */
export interface VitalsEntryV14 {
  date: string;
  bpSystolic?: number;
  bpDiastolic?: number;
  heartRate?: number;
  o2Saturation?: number;
  respiratoryRate?: number;
}

/**
 * Vitals & body. Same shape as the v1.3 `generalHealth` (src/domain/coreAssessment.ts) so old notes read unchanged.
 * BMI is derived on screen and never written by the new editor (a stored legacy `bmi` / `bmiFlag` is dropped when
 * weight or height changes, since it would go stale). Keys the editor does not know (fallsRisk, bpFlag, others) are
 * kept untouched.
 */
export interface GeneralHealthV14 {
  weightKg?: number;
  heightCm?: number;
  waistCm?: number;
  bmi?: number;
  bmiFlag?: string;
  vitals?: VitalsEntryV14[];
  [extra: string]: unknown;
}

export interface AssessmentPayloadV14 {
  version: typeof PAYLOAD_VERSION_V14;
  noteMode: 'initial' | 'followup';
  enrollmentId: string;
  /** The day of the assessment (YYYY-MM-DD, clinic's zone), stamped when it is started; the therapist can correct it. A linked
   *  visit's date wins over it (`clinicalDateFor`). Absent on older notes. */
  clinicalDate?: string;
  lenses?: { msk: boolean; neuro: boolean; cardio: boolean; internal?: boolean };
  /** Sports / ACL (additive, optional): the attached pathway, the packs the physio removed, and "No problem: check-up". */
  pathway?: import('../sports/pathway').PathwayRecord;
  packsDismissed?: string[];
  /** A phase check began on this note (sports spec 6.7): the only place a phase is confirmed forward. */
  phaseCheck?: import('../sports/phaseCheck').PhaseCheck;
  /** Athlete profile as it stood when the physio last edited the Athlete block or completed the note (the live profile is on the patient). */
  athleteSnapshot?: import('../athleteProfile').AthleteProfile;
  /** Sports participation at this visit (asked fresh each note, never carried forward). */
  participation?: import('../sports/participation').ParticipationStatus;
  checkup?: boolean;
  /** Check-up: the small niggles a person mentions ("Any niggles?"). A niggle's region also unlocks that region's pack. */
  niggles?: { region: string; side?: 'Right' | 'Left' | 'Both'; nrs?: number; affectsTraining?: boolean }[];
  chiefComplaint: ChiefComplaintV14;
  history: HistoryV14;
  screening: ScreeningV14;
  objective: ObjectiveV14;
  impression?: ImpressionV14;
  treatment: TreatmentV14;
  hep: HepV14;
  plan: PlanV14;
  pinnedFindingIds?: string[];
  template?: { id: TemplateIdV14; version: 'mvp-1'; source: 'auto' | 'manual' };
  statements?: {
    noRelevantHistory?: boolean;
    screenedNoOtherDeficits?: boolean;
    noRedFlagsReviewed?: boolean;
    /** Safety → Precautions: "✓ No precautions" — blood thinner, implants and (when shown) pregnancy all asked and answered No in one tap. */
    noPrecautionsReviewed?: boolean;
    noPsychosocialConcerns?: boolean;
  };
  notes?: { subjective?: string; objective?: string };
  /** The patient agreed to go ahead (a record, not a signature): the day, and who ticked it. Asked fresh at every
   *  assessment: never carried forward. Absent = not recorded. */
  consent?: { on: string; by?: string };
  historyCarried?: { from: string; confirmed: boolean };
  /** Re-assessment only: the Chief complaint was copied from the last assessment of `from` (see carryForward.ts). */
  chiefComplaintCarried?: { from: string; confirmed: boolean };
  /** Re-assessment only: the therapist removed FM, so Core | FM is not shown automatically again (see `fmShowsAutomatically`). */
  fmDismissed?: boolean;
  /** Re-assessment only: the Plan goals were copied from the last assessment of `from`; confirmed once the therapist reviews or edits any goal. */
  planGoalsCarried?: { from: string; confirmed: boolean };
  narrativeOverrides?: Partial<Record<NarrativeSectionId, { text: string; base: string }>>;
  /** Each module is versioned separately and never holds Core fields. */
  modules?: Record<string, { version: string; [k: string]: unknown }>;
  /** `marks` = v1.3 tap marks (read-only on old notes). `segments` = v1.4 "Mark symptom here" marks. */
  bodyChart: {
    marks: unknown[];
    dominantSide?: 'L' | 'R' | 'bilateral';
    segments?: BodyChartMarkV14[];
  };
  /** Outcome measures recorded on this note (one entry per scale). Plan: outcome-measures-plan.md. */
  outcomes?: import('./outcomes/types').OutcomeEntryV14[];
  /** v1.3 data that has no home in 1.4 (kept, never dropped). Read-only. */
  legacy?: Record<string, unknown>;
  /** v1.3 fields kept as they are. */
  referral?: unknown;
  /** Vitals & body (v1.3 shape kept; the new Objective block reads and writes weight, height, waist and today's vitals entry). */
  generalHealth?: GeneralHealthV14;
  outcomeTracking?: unknown;
  freeNotes?: unknown;
  regionModules?: unknown;
}
