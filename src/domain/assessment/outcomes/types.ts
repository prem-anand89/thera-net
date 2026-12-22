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
  /** Section id (SPADI pain / disability, KOOS-JR stiffness / pain / function). */
  section?: string;
  /** This question's own answers (NDI, ODI, OKS, QuickDASH); otherwise the scale's `answer`. */
  options?: readonly { value: number; label: string }[];
}

/** A heading shown above its questions, with the form's own prompt and end labels for 0–10 questions. */
export interface OutcomeSection {
  id: string;
  title: string;
  prompt?: string;
  minLabel?: string;
  maxLabel?: string;
}

export type Scoring =
  /** Sum. `missing`: 'prorate' scales the mean up to all items (LEFS); 'mean' fills a gap with the mean answer (OKS). */
  | { method: 'sum'; minAnswered: number; missing?: 'prorate' | 'mean' }
  /** Raw sum of all items, converted through the publisher's table (KOOS-JR, HOOS-JR). All items required. */
  | { method: 'lookup'; table: readonly number[] }
  /** Sum as a percentage of the maximum for the questions answered (NDI, ODI). */
  | { method: 'percentOfMax'; minAnswered: number; maxPerItem: number }
  /** Each section as a % of its maximum, and the total pooled over all answered items (SPADI). */
  | {
      method: 'pooledPercent';
      maxPerItem: number;
      sections: readonly string[];
      minAnsweredPerSection: Readonly<Record<string, number>>;
    }
  /** Section sums × weight, gaps filled with the section's mean answer (PRTEE: pain × 1 + function × ½). */
  | {
      method: 'weightedSections';
      sections: readonly { id: string; weight: number; minAnswered: number }[];
    }
  /** ((mean answer) − subtract) × multiply (QuickDASH: (mean − 1) × 25). */
  | { method: 'meanScaled'; minAnswered: number; subtract: number; multiply: number }
  /** Number of statements ticked; an unticked statement is "no" (RMDQ). */
  | { method: 'countYes' };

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
  /** The form's instructions, shown at the top of the sheet. */
  prompt?: string;
  answer?: AnswerSpec;
  sections?: readonly OutcomeSection[];
  items?: readonly OutcomeItem[];
  scoring?: Scoring;
  /** A reading of the score against the scale's own cut-offs ("low confidence"); shown beside the score. */
  band?: (score: number) => { label: string; tone: 'clear' | 'concern' | 'neutral' } | null;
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
