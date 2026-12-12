/**
 * Trend of one test across an episode (spec 6.8): the readings in date order, each with its weeks since surgery, the
 * limb symmetry index, the two legs' numbers (mean or best trial, as the measure is compared) and the best trial.
 * The line breaks wherever the tool, position, test condition or unit changed (like with like), so two things that
 * must not be compared are never joined. Pure; reads only through the episode and the measure reader.
 */
import { baselineFrom, compareValue, lsiOf, otherSide, sideOf } from './derive';
import { readingsOf, type EpisodeNote } from './episode';
import { hasNumber, type MeasureReading } from './readMeasure';
import { daysBetween, weeksSinceSurgery } from './time';
import type { Side } from './types';

export interface TrendPoint {
  date: string;
  /** Whole weeks since surgery (negative before it); null without a usable surgery date. */
  weeks: number | null;
  /** This visit's unsaved or open note, not yet part of the episode. */
  live?: boolean;
  /** The two legs, as compared (mean of trials; best trial for strength). Null when the leg has no number. */
  involved: number | null;
  uninvolved: number | null;
  /** Best trial per leg, kept for the "mean and peak" view. */
  involvedPeak: number | null;
  uninvolvedPeak: number | null;
  /** Limb symmetry index in percent; null when a leg is missing or the legs are not like-with-like. */
  lsi: number | null;
  /** A measure with no sides (a time, a score). */
  value: number | null;
  /** What must match for two points to be joined by a line. */
  likeKey: string;
  /** Short words for what this point used ("tape", "foam"), shown in the table. */
  how: string;
}

export interface TrendSeries {
  measureId: string;
  unit: string;
  /** 'bilateral' has legs and an LSI; 'single' has one value per reading. */
  kind: 'bilateral' | 'single';
  points: TrendPoint[];
  /** Runs of point indexes that may be joined by a line (same like-with-like key), in order. */
  segments: number[][];
  /** The healthy leg's pre-injury figure (as compared), when there is one. */
  baseline: { value: number; date: string } | null;
  /** The LSI target in percent, when the phase sets one. */
  targetLsi: number | null;
  /** x-axis: weeks since surgery, or weeks since the first test when there is no surgery date. */
  origin: 'surgery' | 'first';
}

const keyOf = (r: MeasureReading): string => [r.tool, r.position, r.conditions, r.unit].map((x) => x ?? '').join('|');
const howOf = (r: MeasureReading): string => [r.tool, r.position, r.conditions].filter(Boolean).join(', ');

export interface TrendInput {
  episode: readonly EpisodeNote[];
  measureId: string;
  involved: Side | null;
  surgeryDate?: string | null;
  injuryDate?: string | null;
  /** Fresh rows or fatigued re-tests (never mixed). */
  fatigued?: boolean;
  /** The reading of the note being edited, when it has data. */
  live?: MeasureReading | null;
  /** LSI target percent (e.g. 90). */
  targetLsi?: number | null;
}

export function buildTrend(input: TrendInput): TrendSeries {
  const { episode, measureId, involved, surgeryDate, injuryDate } = input;
  const fatigued = input.fatigued === true;
  const all = readingsOf(episode, measureId);
  const stored = all.filter((r) => !!r.fatigued === fatigued);
  const live = input.live && !!input.live.fatigued === fatigued ? [{ ...input.live, noteId: 'live' }] : [];
  const readings = [...stored, ...live].sort((a, b) => a.date.localeCompare(b.date));

  const bilateral = readings.some((r) => r.right || r.left);
  const first = readings[0]?.date;
  const hasSurgery = readings.some((r) => weeksSinceSurgery(surgeryDate, r.date) !== null);

  const points: TrendPoint[] = readings.map((r) => {
    const inv = involved ? sideOf(r, involved) : undefined;
    const uninv = involved ? sideOf(r, otherSide(involved)) : undefined;
    const weeks = hasSurgery
      ? weeksSinceSurgery(surgeryDate, r.date)?.weeks ?? null
      : first ? Math.floor((daysBetween(first, r.date) ?? 0) / 7) : null;
    return {
      date: r.date,
      weeks,
      ...(r.noteId === 'live' ? { live: true } : {}),
      involved: hasNumber(inv) ? compareValue(inv, measureId) : null,
      uninvolved: hasNumber(uninv) ? compareValue(uninv, measureId) : null,
      involvedPeak: hasNumber(inv) ? inv.peak : null,
      uninvolvedPeak: hasNumber(uninv) ? uninv.peak : null,
      lsi: involved && bilateral ? lsiOf(r, involved).lsi : null,
      value: typeof r.value === 'number' ? r.value : null,
      likeKey: keyOf(r),
      how: howOf(r),
    };
  });

  const segments: number[][] = [];
  points.forEach((p, i) => {
    const last = segments[segments.length - 1];
    if (last && points[last[last.length - 1]!]!.likeKey === p.likeKey) last.push(i);
    else segments.push([i]);
  });

  // Like with like: the baseline must be taken the way the newest result was (same tool, position, stance
  // conditions and unit), or an eyes-open baseline would sit under an eyes-closed line.
  const newestKey = points.length ? points[points.length - 1]!.likeKey : null;
  const base = bilateral && involved && newestKey !== null
    ? baselineFrom(all.filter((r) => !r.fatigued && keyOf(r) === newestKey), involved, surgeryDate, injuryDate)
    : null;

  return {
    measureId,
    unit: readings.find((r) => r.unit)?.unit ?? '',
    kind: bilateral ? 'bilateral' : 'single',
    points,
    segments,
    baseline: base ? { value: compareValue(base.side, measureId), date: base.date } : null,
    targetLsi: input.targetLsi ?? null,
    origin: hasSurgery ? 'surgery' : 'first',
  };
}

/** True when a series has anything worth a chart: at least two points of the number the chart plots. */
export function trendHasLine(series: TrendSeries): boolean {
  const key = series.kind === 'bilateral' ? 'lsi' : 'value';
  return series.points.filter((p) => p[key] !== null).length >= 2;
}
