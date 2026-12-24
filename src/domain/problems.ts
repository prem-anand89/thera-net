/**
 * The patient's problem list ("Right knee, active, 7 → 4"; "Low back, settled"), worked out from the completed notes and
 * never stored on its own: an assessment brings its chief and secondary complaints, a session note records which
 * problems were treated that day (`payload.problems`). So correcting or reopening a note corrects the list, and it works
 * offline. Pain that moves between areas is several problems in ONE episode; nothing here closes an episode.
 * A problem is its body area + side: treating the right knee again is the same problem. Pure. (Claude, 2026-12-24)
 */
import { clinicalDateFor, compareNotesByClinicalDateDesc } from './assessment/clinicalPicture';
import { cleanAreas, COMPLAINT_AREAS, MIDLINE_SEGMENTS } from './assessment/complaintAreas';
import type { ComplaintAreaKey, ComplaintSiteV14, RegionKey } from './assessment/payload';
import { regionLabel } from './assessment/regions';
import { upcastToV14 } from './assessment/upcast';
import { upcastSessionPayload, type SessionNotePayload, type SessionProblem, type SessionSinceLast } from './sessionNote';
import type { ConsultationNote } from './types';

/** After this many days away nothing is preselected: the therapist picks what the patient came back with. */
export const LONG_GAP_DAYS = 90;

export interface Problem {
  key: string;
  label: string;
  status: 'active' | 'settled';
  main: boolean;
  /** Label of the problem it was linked to by the therapist, with its key. */
  linkedTo?: { key: string; label: string };
  /** Clinical date of the last note that names it, and that note's kind. */
  lastOn: string;
  lastFrom: 'assessment' | 'session';
  /** Its own pain scores, oldest first. */
  pain: { date: string; value: number }[];
  onset?: SessionProblem['onset'];
  since?: SessionProblem['since'];
}

const REGION_AREA: Readonly<Record<RegionKey, ComplaintAreaKey>> = {
  'Head / Face': 'head',
  'Cervical Spine': 'neck',
  'Thoracic Spine': 'upperBack',
  'Lumbar Spine': 'lowBack',
  Shoulder: 'shoulder',
  Elbow: 'elbow',
  'Wrist / Hand': 'wrist',
  Hip: 'hip',
  Knee: 'knee',
  'Ankle / Foot': 'ankle',
};

/** Limbs and the SIJ are left / right problems; the spine, head and trunk are one problem whichever side it is on. */
export function areaHasSides(area: ComplaintAreaKey): boolean {
  return area === 'sij' || !MIDLINE_SEGMENTS.has(COMPLAINT_AREAS[area].segment);
}

function withSide(name: string, side: string | undefined): string {
  if (side === 'Left' || side === 'Right') return `${side} ${name === 'SIJ' ? name : name.toLowerCase()}`;
  return side === 'Bilateral' ? `${name} (both)` : name;
}

export function problemFor(area: ComplaintAreaKey, side?: string): { key: string; label: string } {
  const own = areaHasSides(area) && (side === 'Left' || side === 'Right' || side === 'Bilateral') ? side : undefined;
  return { key: own ? `${area}:${own}` : area, label: withSide(COMPLAINT_AREAS[area].label, own) };
}

/** A complaint's problem from its main area, or its region on an older note. Null when it names neither. */
function problemOfSite(site: ComplaintSiteV14 & { side?: string }, region: string | undefined) {
  const area = cleanAreas(site.complaintAreas)[0];
  if (area) return problemFor(area, site.side);
  const fallback = REGION_AREA[region as RegionKey];
  if (!fallback) return null;
  const p = problemFor(fallback, site.side);
  return { key: p.key, label: withSide(regionLabel(region!), p.key.split(':')[1]) };
}

const score = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= 10;

export function problemList(
  notes: readonly ConsultationNote[],
  visitDates?: ReadonlyMap<string, string>,
  timeZone?: string
): Problem[] {
  const list = new Map<string, Problem>();
  let mainKey = '';
  const touch = (p: { key: string; label: string }, date: string, from: Problem['lastFrom'], pain: unknown): Problem => {
    const known = list.get(p.key);
    const next: Problem = known ?? { ...p, status: 'active', main: false, lastOn: date, lastFrom: from, pain: [] };
    next.status = 'active';
    next.lastOn = date;
    next.lastFrom = from;
    if (score(pain)) next.pain.push({ date, value: pain });
    list.set(p.key, next);
    return next;
  };

  const oldestFirst = notes
    .filter((n) => n.status === 'completed' && n.assessmentPayload)
    .sort((a, b) => compareNotesByClinicalDateDesc(b, a, visitDates, timeZone));
  for (const n of oldestFirst) {
    const date = clinicalDateFor(n, visitDates, timeZone);
    if (n.noteMode !== 'session') {
      const cc = upcastToV14(n.assessmentPayload!).chiefComplaint;
      const chief = problemOfSite(cc, cc.anatomicalRegion);
      if (chief) {
        touch(chief, date, 'assessment', cc.painProfile?.nrs?.current);
        mainKey = chief.key;
      }
      for (const sc of cc.secondaryComplaints ?? []) {
        const second = problemOfSite(sc, sc.region);
        if (!second || second.key === chief?.key) continue;
        const p = touch(second, date, 'assessment', sc.nrs?.current);
        if (chief && (sc.relation === 'Compensatory' || sc.relation === 'Referred')) p.linkedTo = { ...chief };
      }
      continue;
    }
    for (const e of upcastSessionPayload(n.assessmentPayload!).problems ?? []) {
      const p = touch(e, date, 'session', e.painNrs);
      if (e.settled) p.status = 'settled';
      if (e.main) mainKey = e.key;
      if (e.onset) p.onset = e.onset;
      if (e.since) p.since = e.since;
      if (e.linkedTo === null) delete p.linkedTo;
      else if (e.linkedTo) p.linkedTo = { key: e.linkedTo, label: list.get(e.linkedTo)?.label ?? '' };
      if (p.linkedTo && !p.linkedTo.label) delete p.linkedTo;
    }
  }

  const all = [...list.values()];
  // The main problem settled (or none was named): the most recently treated active one leads.
  if (list.get(mainKey)?.status !== 'active') {
    mainKey = all.filter((p) => p.status === 'active').sort((a, b) => b.lastOn.localeCompare(a.lastOn))[0]?.key ?? '';
  }
  for (const p of all) p.main = p.key === mainKey;
  return all.sort(
    (a, b) =>
      Number(a.status === 'settled') - Number(b.status === 'settled') ||
      Number(b.main) - Number(a.main) ||
      b.lastOn.localeCompare(a.lastOn)
  );
}

export function daysApart(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** What a new session note starts with: the problems treated last time, or the main one straight after an assessment. */
export function startingProblems(list: readonly Problem[], date: string, lastVisitOn = ''): SessionProblem[] {
  const lastOn = list.reduce((d, p) => (p.lastOn > d ? p.lastOn : d), '');
  if (!lastOn || daysApart(lastVisitOn > lastOn ? lastVisitOn : lastOn, date) > LONG_GAP_DAYS) return [];
  const latest = list.filter((p) => p.lastOn === lastOn);
  const fromSession = latest.some((p) => p.lastFrom === 'session');
  return latest
    .filter((p) => p.status === 'active' && (fromSession ? p.lastFrom === 'session' : p.main))
    .map(({ key, label }) => ({ key, label }));
}

/**
 * A progress review's pain evidence, one row per problem that is active or treated today and has a score: first and last
 * score since the latest assessment (`since`), or of the current spell when it has none from then on, and today's. Scores
 * from before a gap of more than `LONG_GAP_DAYS` belong to an earlier spell.
 */
export function problemPainRows(
  list: readonly Problem[],
  today: readonly SessionProblem[],
  since?: string
): { key: string; label: string; first?: number; last?: number; today?: number }[] {
  const now = new Map(today.map((x) => [x.key, x]));
  const known = new Set(list.map((p) => p.key));
  return [
    ...list
      .filter((p) => p.status === 'active' || now.has(p.key))
      .map((p) => {
        let from = p.pain.length - 1;
        while (from > 0 && daysApart(p.pain[from - 1].date, p.pain[from].date) <= LONG_GAP_DAYS) from--;
        const assessed = since ? p.pain.find((x) => x.date >= since) : undefined;
        return { key: p.key, label: p.label, first: (assessed ?? p.pain[from])?.value, last: p.pain.at(-1)?.value, today: now.get(p.key)?.painNrs };
      }),
    ...today
      .filter((x) => !known.has(x.key))
      .map((x) => ({ key: x.key, label: x.label, first: undefined, last: undefined, today: x.painNrs })),
  ].filter((r) => r.last !== undefined || r.today !== undefined);
}

const WORST_FIRST: readonly SessionSinceLast[] = ['flare', 'worse', 'unchanged', 'improved'];

/**
 * Sets the problems treated and keeps the note's single pain score and "since last" in step with them (the highest pain,
 * the worst change), because summaries, FM and the stored `nrs_score` read those. A score already given before the first
 * problem was picked moves onto it; clearing every problem leaves the note's own answers as they are.
 */
export function withProblems(p: SessionNotePayload, problems: SessionProblem[]): SessionNotePayload {
  if (!problems.length) {
    const { problems: _gone, ...rest } = p;
    void _gone;
    return rest;
  }
  let next = problems;
  if (!p.problems?.length && next.length === 1) {
    next = [
      {
        ...(p.subjective.painNrs !== null ? { painNrs: p.subjective.painNrs } : {}),
        ...(p.sinceLast ? { change: p.sinceLast } : {}),
        ...next[0],
      },
    ];
  }
  const scores = next.map((x) => x.painNrs).filter(score);
  return {
    ...p,
    problems: next,
    subjective: { ...p.subjective, painNrs: scores.length ? Math.max(...scores) : null },
    sinceLast: WORST_FIRST.find((c) => next.some((x) => x.change === c)) ?? null,
  };
}

/** "Right knee 4/10; Low back 5/10, settled" for summaries and print. '' when the note names no problem. */
export function problemsLine(problems: readonly SessionProblem[] | undefined): string {
  return (problems ?? [])
    .map((x) => {
      const start = [x.onset?.toLowerCase(), x.since].filter(Boolean).join(', ');
      return [`${x.label}${score(x.painNrs) ? ` ${x.painNrs}/10` : ''}`, x.settled ? 'settled' : '', start ? `began: ${start}` : '']
        .filter(Boolean)
        .join(', ');
    })
    .join('; ');
}
