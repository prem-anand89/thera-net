/**
 * Outcome measures (patient-reported questionnaires). A scale is DATA: its questions, how it is scored, its range and
 * its meaningful-change threshold. One runner renders any scale; a new module (Neuro, Cardio, Sports, Pelvic health)
 * adds a file of scales under `outcomes/` and no screen code. Plan: outcome-measures-plan.md (owner, 2026-11-28).
 */
import type { RegionKey } from '../payload';

export type OutcomeLens = 'msk' | 'neuro' | 'cardio' | 'sports' | 'pelvic';

/** How every question of a scale is answered. */
export type AnswerSpec =
  | { kind: 'choice'; options: readonly { value: number; label: string }[] }
  | { kind: 'range'; min: number; max: number; minLabel: string; maxLabel: string }
  | { kind: 'yesno' };

export interface OutcomeItem {
  id: string;
  text: string;
  /** Subscale name for scales that score sections (SPADI: pain / disability). */
  section?: string;
}

export type Scoring =
  /** Sum of the answers. With fewer than all answered but at least `minAnswered`, the mean is scaled up to the full item count. */
  | { method: 'sum'; minAnswered?: number }
  /** Each section as a percentage of its maximum; the total is the mean of the section percentages. */
  | {
      method: 'sectionPercent';
      sections: readonly string[];
      minAnsweredPerSection: Readonly<Record<string, number>>;
    };

export interface OutcomeScale {
  id: string;
  short: string;
  name: string;
  kind: 'questionnaire' | 'psfs' | 'groc';
  lens: OutcomeLens;
  /** Regions it is suggested for; none = every region. */
  regions?: readonly RegionKey[];
  /** Best direction of the score. */
  direction: 'higher' | 'lower';
  /** Canonical score range and unit ("/80", "%", "/10"). */
  min: number;
  max: number;
  unit: string;
  /** Smallest change that counts as meaningful. Owner / physio to confirm each. */
  mcid?: number;
  /** Where the wording comes from; printed where the source asks for a credit. */
  source: string;
  copyright?: string;
  /** Item wording checked against the original publication. Unverified scales stay hidden until the owner flips the flag. */
  verified: boolean;
  answer?: AnswerSpec;
  items?: readonly OutcomeItem[];
  scoring?: Scoring;
}

/** One scale recorded on a note. Everything but `id` is optional: untouched stays absent. */
export interface OutcomeEntryV14 {
  id: string;
  /** Item answers, keyed by item id. When present the score is always recomputed from them. */
  answers?: Record<string, number | boolean>;
  /** The total, when entered directly from a paper form ('total') or computed from `answers` ('items'). */
  score?: number;
  subscores?: Record<string, number>;
  entered?: 'items' | 'total';
  /** PSFS: up to five patient-chosen activities; `last` is the previous visit's rating. */
  psfs?: { activity: string; score?: number; last?: number }[];
  /** GROC −7…+7. */
  groc?: number;
  /** Previous visit's score, set when carried forward, so print / snapshot need no second note. */
  last?: { score: number };
  note?: string;
}

export interface ScoreResult {
  score: number | null;
  subscores?: Record<string, number>;
  answered: number;
  total: number;
  /** Enough answers for a valid score. */
  complete: boolean;
}

export interface MeasureChange {
  delta: number;
  improved: boolean;
  worsened: boolean;
  meaningful: boolean;
  tone: 'clear' | 'concern' | 'neutral';
}
