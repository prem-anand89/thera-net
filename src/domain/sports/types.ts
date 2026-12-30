/**
 * Sports / ACL pathway: shared types (spec 6.1, 6.12, 4). Pure data shapes, no logic.
 * The pathway object lives in the assessment payload (additive, no migration); the test row is
 * read defensively from `payload.objective.tests` (see readMeasure.ts).
 */

export type Side = 'R' | 'L';

export type LsiTargetPct = 90 | 95;

export type PathwayKind = 'aclr' | 'revision' | 'nonop';

export type PathwayStatus =
  | 'planned_surgery'
  | 'active'
  | 'paused'
  | 'cleared'
  | 'discharged'
  | 'reinjury'
  | 'referred_back';

/** Only meaningful when status is 'discharged' (left before clearance). */
export type DischargeReason = 'moved' | 'cost' | 'stopped_attending' | 'other';

export type Graft = 'bptb' | 'hamstring' | 'quad_tendon' | 'allograft';

export type OtherProcedure = 'meniscus_repair' | 'mcl' | 'cartilage' | 'lateral_tenodesis';

/** Phase 0 is Pre-op; 1 to 5 are the rehab phases. */
export type PhaseNumber = 0 | 1 | 2 | 3 | 4 | 5;

export type MilestoneKind =
  | 'return_to_running'
  | 'return_to_training'
  | 'first_match'
  | 'return_to_performance';

export interface PathwayMilestone {
  kind: MilestoneKind;
  /** YYYY-MM-DD */
  date: string;
  note?: string;
}

export type PathwayEventType =
  | 'surgery'
  | 'phase_confirmed'
  | 'step_back'
  | 'flare'
  | 'override'
  | 'questionnaire'
  | 'clearance'
  | 'reinjury'
  | 'status_change'
  | 'joined'
  | 'limit';

export interface PathwayEvent {
  type: PathwayEventType;
  /** YYYY-MM-DD */
  date: string;
  phase?: PhaseNumber;
  note?: string;
}

export type LimitKind = 'weight_bearing' | 'flexion' | 'brace' | 'exercise' | 'other';
/** `protocol`: a usual limit after this surgery that nobody has confirmed for this athlete yet. */
export type LimitSetBy = 'surgeon' | 'clinic' | 'protocol';

/** Something the athlete may not do yet (see limits.ts). Lifted ones stay in the list. */
export interface PathwayLimit {
  id: string;
  kind: LimitKind;
  text: string;
  /** The day it is due to end (YYYY-MM-DD); absent = until the surgeon reviews. */
  until?: string;
  setBy: LimitSetBy;
  /** YYYY-MM-DD */
  setOn: string;
  /** YYYY-MM-DD */
  liftedOn?: string;
}

/** The return-to-sport decision (spec 6.10): cleared, cleared with limits, or not yet. */
export type ClearanceOutcome = 'cleared' | 'cleared_with_limits' | 'not_yet';
/** Phase 4 levels; a clearance records which one. */
export type ClearanceLevel = 'participation' | 'sport' | 'performance';

export interface ClearanceRecord {
  outcome: ClearanceOutcome;
  /** Required unless the outcome is "not yet". */
  level?: ClearanceLevel;
  /** What the athlete may not do yet; required for "cleared with limits". */
  limits?: string;
  /** When the limits or the decision are looked at again (YYYY-MM-DD). */
  reviewOn?: string;
  /** Free text: for "not yet" the next step and test date. */
  note?: string;
  /** Cleared with goals not met: how many, and why (a `move_anyway` reason, with words when it is "other"). */
  goalsOpen?: number;
  reasonCode?: string;
  reason?: string;
  /** Cleared before the usual earliest time after surgery (9 months, 12 after a revision): how long after, and why. */
  early?: { months: number; floorMonths: number; reasonCode: string; reason?: string };
  /** Clinic date the decision was made (YYYY-MM-DD). */
  date: string;
  by: string;
  /** ISO timestamp. */
  at: string;
}

/** A clearance that no longer stands (a re-injury): kept with why and when it was closed, never deleted. */
export interface ClosedClearance extends ClearanceRecord {
  /** YYYY-MM-DD */
  closedOn: string;
  closedReason: string;
}

export interface Pathway {
  kind: PathwayKind;
  status: PathwayStatus;
  dischargeReason?: DischargeReason;
  /** The involved (injured) side. */
  side: Side;
  /** `YYYY-MM` (month only) or `YYYY-MM-DD`. Absent for a non-operative pathway. */
  surgeryDate?: string;
  /**
   * Optional injury / onset date (`YYYY-MM` or `YYYY-MM-DD`). Anchors the healthy baseline when there is no surgery date
   * (non-operative). The chief complaint's injury date is the fallback.
   */
  injuryDate?: string;
  /** Return-to-sport LSI target for the template's RTS gates: 90 (default) or 95 (pivoting / competitive sport). */
  lsiTarget?: LsiTargetPct;
  graft?: Graft;
  procedures?: OtherProcedure[];
  surgeon?: string;
  /** Current phase = latest confirmed. */
  phase: PhaseNumber;
  templateVersion: string;
  milestones: PathwayMilestone[];
  events: PathwayEvent[];
  /** Snapshots saved when the physio confirmed something (spec 6.12), oldest first. Absent until the first one. */
  confirmations?: ConfirmationSnapshot[];
  /** The latest return-to-sport decision (a "not yet" stays here until a clearance replaces it). */
  clearance?: ClearanceRecord;
  /** Post-op and other limits, in the order they were set. */
  limits?: PathwayLimit[];
  /** Clearances closed by a re-injury, oldest first (see reinjury.ts). */
  previousClearances?: ClosedClearance[];
}

export type LandingQuality = 'good' | 'fair' | 'poor';
export type LandingFault = 'knee_collapse' | 'stiff_landing' | 'trunk_lean';

/** One typed trial slot: a number, a faulted attempt, or still empty. */
export type TrialSlot = number | 'nojump' | null;

/** Star excursion reaches per direction (cm), one array of trials each. */
export interface SebtDirections {
  /** Anterior */
  ant?: number[];
  /** Posteromedial */
  pm?: number[];
  /** Posterolateral */
  pl?: number[];
}

/** Display-only SEBT slots per direction (a number, or null for a blank slot kept in place). Same shape as `SebtDirections`. */
export type SebtDirectionSlots = { [K in keyof SebtDirections]?: (number | null)[] };

export interface TestSideEntry {
  /** Single value, used when no trials were typed. */
  value?: number;
  /** Valid trials only, in order (what every reader uses). */
  trials?: number[];
  /**
   * Display-only: the slots as typed, keeping empty and "No jump" slots in place so a faulted trial 2 does not shift
   * trial 3 into slot 2. Only stored when a slot is not a plain number. Readers use `trials`.
   */
  slots?: TrialSlot[];
  /** Star excursion balance test: reaches per direction (the leg's number is the composite of the three). */
  directions?: SebtDirections;
  /** Display-only: the typed slots of each direction, keeping blanks in place (stored only when a blank sits between numbers). Readers use `directions`. */
  directionSlots?: SebtDirectionSlots;
}

export type HeadTurnResult = 'pass' | 'fail';
/** Single-leg stance with head turns, one leg: two items, each pass or fail. */
export interface VestibularLeg {
  sideToSide?: HeadTurnResult;
  upDown?: HeadTurnResult;
}

/** Unipedal stance conditions. Absent means eyes open on a firm surface. */
export interface StanceConditions {
  eyes?: 'open' | 'closed';
  surface?: 'firm' | 'foam';
}

export interface LandingEntry {
  quality?: LandingQuality;
  faults?: LandingFault[];
}

export type FatigueProtocol = 'post_fitness_test' | 'two_min_block' | 'to_7_10_fatigue' | 'custom';

/** One battery test row inside an assessment or session note (spec section 4). */
export interface TestRow {
  measureId: string;
  /** Side values, always right and left (never "involved / uninvolved"). */
  right?: TestSideEntry;
  left?: TestSideEntry;
  /** Value for tests that have no sides (scores, times). */
  value?: number;
  unit?: string;
  /** Equipment used: hhd, 1rm, isokinetic, none, tape ... */
  tool?: string;
  /** Test position, e.g. "seated 90" ", "supine". */
  position?: string;
  /** Pain during the test, 0 to 10. */
  pain?: number;
  landing?: { R?: LandingEntry; L?: LandingEntry };
  fatigued?: boolean;
  fatigueProtocol?: FatigueProtocol;
  measuredBy?: string;
  /** Unipedal stance only: eyes open / closed and firm / foam. Part of the like-with-like key. */
  conditions?: StanceConditions;
  /** Star excursion balance test: leg length in cm (optional), for the composite as a percent of leg length. */
  legLengthCm?: number;
  /** Single-leg stance with head turns: per-leg pass / fail items. */
  vestibular?: { R?: VestibularLeg; L?: VestibularLeg };
  /** Body weight at the test, when typed on the row. */
  bodyWeightKg?: number;
  /** Free-text grade (e.g. effusion "Trace"). Sport fitness tests: "Pass" or "Fail", chosen by the physio. */
  grade?: string;
  /** Sport fitness tests: the athlete's own result before the injury, when known (shown beside the result; never decides). */
  preInjury?: number;
  /** 'external' for results typed in from another clinic (join mid-rehab). */
  source?: 'external';
  /** Date for an external result (YYYY-MM-DD). */
  date?: string;
}

export type ConfirmationKind =
  | 'phase_change'
  | 'step_back'
  | 'clearance'
  | 'manual_tick'
  | 'proceed_anyway'
  | 'reinjury';

export interface ConfirmationGateRecord {
  gateId: string;
  label: string;
  status: 'met' | 'not_met' | 'not_tested';
  /** The value used, as a plain string for audit. */
  value?: string;
}

/** Stored only when the physio confirms something (spec 6.12). Gate results are otherwise derived. */
export interface ConfirmationSnapshot {
  kind: ConfirmationKind;
  phase: PhaseNumber;
  /** Phase moved to (phase_change / step_back). */
  toPhase?: PhaseNumber;
  gates: ConfirmationGateRecord[];
  thresholdVersion: string;
  /** The return-to-sport LSI target in force (90 or 95) when it was confirmed. */
  lsiTarget?: LsiTargetPct;
  by: string;
  /** ISO timestamp. */
  at: string;
  /** The reason chip chosen (see overrides.ts); required for a tick, "Proceed anyway", a step back and a move with goals open. */
  reasonCode?: string;
  /** Free-text note (required when the chip is "other"). */
  reason?: string;
  /** The gate ticked (manual_tick only). */
  gateId?: string;
  /** The status before, when a move changed it (pre-op: planned surgery to active), so the move can be undone. */
  fromStatus?: PathwayStatus;
  /** The decision a clearance replaced (a "not yet"), so a clearance made by mistake can be undone. */
  fromClearance?: ClearanceRecord;
}
