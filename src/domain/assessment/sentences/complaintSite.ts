/**
 * Wording for a complaint that has `complaintAreas` (complaint-areas plan rev 2, 2026-12-02). Shared by the chief
 * complaint and the secondary complaints. Notes without areas never reach this file and keep their old wording.
 *
 *   "right buttock pain radiating to the foot with numbness and tingling"
 *   "central low back pain radiating to the right foot"
 *   "right-sided headache with neck and shoulder pain"
 */
import { cleanAreas, COMPLAINT_AREAS, MIDLINE_SEGMENTS } from '../complaintAreas';
import type { ComplaintAreaKey, ComplaintSiteV14, HeadFaceProblem, SinceBand, SinceUnit } from '../payload';
import { andList, lowerFirst, sinceExactText, sinceText } from './secondary';

const HEAD_FACE_NOUN: Readonly<Record<HeadFaceProblem, string>> = {
  Headache: 'headache',
  'Jaw (TMJ)': 'TMJ pain',
  'Facial palsy': 'facial palsy',
  'Facial pain / TN': 'facial pain (trigeminal neuralgia)',
  'Dizziness / vertigo': 'dizziness / vertigo',
};

const SYMPTOM_WORD: Readonly<Record<string, string>> = {
  'Numbness/tingling': 'numbness and tingling',
};

/** Words in typed text that already name an area ("my calf hurts" names the lower leg). */
const AREA_WORDS: Readonly<Record<ComplaintAreaKey, RegExp>> = {
  head: /\bhead(?:aches?)?\b|\bmigraine/i,
  face: /\bface\b|\bfacial\b|\bjaw\b|\btmj\b/i,
  neck: /\bneck\b|\bcervical\b/i,
  chest: /\bchest\b|\bribs?\b/i,
  upperBack: /\bupper back\b|\bthoracic\b|\bmid[- ]?back\b/i,
  abdomen: /\babdom|\bstomach\b|\bbelly\b/i,
  lowBack: /\blow(?:er)? back\b|\blumbar\b|\blbp\b/i,
  pelvis: /\bpelvi/i,
  sij: /\bsij\b|\bsacroiliac\b/i,
  scapula: /\bscapul|\bshoulder blade/i,
  shoulder: /\bshoulders?\b/i,
  upperArm: /\bupper arm\b|\bbiceps\b|\btriceps\b/i,
  elbow: /\belbows?\b/i,
  forearm: /\bforearms?\b/i,
  wrist: /\bwrists?\b/i,
  hand: /\bhands?\b|\bfingers?\b|\bthumbs?\b/i,
  hip: /\bhips?\b/i,
  groin: /\bgroin\b/i,
  buttock: /\bbuttocks?\b|\bgluteal\b|\bglutes?\b/i,
  thigh: /\bthighs?\b|\bhamstrings?\b|\bquadriceps\b/i,
  knee: /\bknees?\b|\bpatell/i,
  lowerLeg: /\blower legs?\b|\bshins?\b|\bcalf\b|\bcalves\b/i,
  ankle: /\bankles?\b|\bachilles\b/i,
  foot: /\bfoot\b|\bfeet\b|\btoes?\b/i,
  heel: /\bheels?\b|\bplantar\b/i,
};
const SIDE_WORDS = /\b(right|left|bilateral|both|central|midline)\b/i;

export function areaMentioned(text: string, area: ComplaintAreaKey): boolean {
  return AREA_WORDS[area].test(text);
}

/** The area typed text names first ("pain in my calf and foot" → lowerLeg); the longer word wins a tie, so
 *  "shoulder blade" is the scapula. `undefined` when none is named. */
export function firstAreaMentioned(text: string): ComplaintAreaKey | undefined {
  let best: { k: ComplaintAreaKey; i: number; len: number } | undefined;
  for (const k of Object.keys(AREA_WORDS) as ComplaintAreaKey[]) {
    const m = AREA_WORDS[k].exec(text);
    if (!m) continue;
    if (!best || m.index < best.i || (m.index === best.i && m[0].length > best.len)) {
      best = { k, i: m.index, len: m[0].length };
    }
  }
  return best?.k;
}

function isMidline(a: ComplaintAreaKey): boolean {
  return MIDLINE_SEGMENTS.has(COMPLAINT_AREAS[a].segment);
}

/** "right" for a limb, "right-sided" for the spine / head, "bilateral", "central", or ''. */
export function sideWord(main: ComplaintAreaKey, side: string | undefined): string {
  if (side === 'Left' || side === 'Right') return isMidline(main) ? `${side.toLowerCase()}-sided` : side.toLowerCase();
  if (side === 'Bilateral') return 'bilateral';
  if (side === 'Central') return 'central';
  return '';
}

function destinationPhrase(site: ComplaintSiteV14 & { side?: string }, areas: ComplaintAreaKey[]): string {
  const dests = cleanAreas(site.radiatesTo).filter((d) => !areas.includes(d));
  if (!dests.length) return '';
  // The radiation side is spelled out only when it is its own (a central / unsided trunk complaint); a limb
  // complaint already said its side.
  const own = site.radiationSide && isMidline(areas[0]) ? site.radiationSide : '';
  const bothSides = own === 'Bilateral' || (!own && site.side === 'Bilateral');
  const words = dests.map((d) => {
    const def = COMPLAINT_AREAS[d];
    if (isMidline(d)) return def.to;
    if (bothSides) return def.both;
    if (own === 'Left' || own === 'Right') return def.to.replace(/^the /, `the ${own.toLowerCase()} `);
    return def.to;
  });
  return `radiating to ${andList(words)}`;
}

/** The complaint's subject: side + area(s) + symptom(s), with radiation. '' when there are no areas. */
export function complaintSubject(
  site: ComplaintSiteV14 & { side?: string },
  symptoms: readonly string[],
  headFace: readonly HeadFaceProblem[] = [],
): string {
  const areas = cleanAreas(site.complaintAreas);
  if (!areas.length) return '';
  const radiating = symptoms.includes('Radiating pain');
  const painy = radiating || symptoms.includes('Pain');
  const others = symptoms
    .filter((s) => s !== 'Pain' && s !== 'Radiating pain')
    .map((s) => SYMPTOM_WORD[s] ?? lowerFirst(s.trim()))
    .filter(Boolean);
  const rad = radiating ? destinationPhrase(site, areas) : '';
  const sw = sideWord(areas[0], site.side);

  /** "pain radiating to the foot with numbness" / "pain and stiffness" / "stiffness" / "complaint". */
  const symptomTail = (): string => {
    if (painy) {
      if (rad) return ['pain', rad, others.length ? `with ${andList(others)}` : ''].filter(Boolean).join(' ');
      return andList(['pain', ...others]);
    }
    return others.length ? andList(others) : 'complaint';
  };

  // Head / face problems name the complaint ("bilateral headache", "left TMJ pain").
  const hfAreas = areas.filter((a) => a === 'head' || a === 'face');
  const nouns = hfAreas.length ? headFace.map((h) => HEAD_FACE_NOUN[h]).filter(Boolean) : [];
  if (nouns.length) {
    const rest = areas.filter((a) => a !== 'head' && a !== 'face');
    const lead = [sw, andList(nouns)].filter(Boolean).join(' ');
    if (rest.length) return `${lead} with ${andList(rest.map((a) => COMPLAINT_AREAS[a].prose))} ${symptomTail()}`;
    const extra = [rad, others.length ? `with ${andList(others)}` : ''].filter(Boolean).join(' ');
    return [lead, extra].filter(Boolean).join(' ');
  }
  return [sw, andList(areas.map((a) => COMPLAINT_AREAS[a].prose)), symptomTail()].filter(Boolean).join(' ');
}

/** Typed text already says everything the subject would: every area, the side (if any) and every destination. */
export function siteCoveredBy(text: string, site: ComplaintSiteV14 & { side?: string }, symptoms: readonly string[]): boolean {
  const t = text.trim();
  if (!t) return false;
  const areas = cleanAreas(site.complaintAreas);
  if (!areas.length || !areas.every((a) => areaMentioned(t, a))) return false;
  if (site.side && site.side !== 'N/A' && !SIDE_WORDS.test(t)) return false;
  if (symptoms.includes('Radiating pain')) {
    const dests = cleanAreas(site.radiatesTo).filter((d) => !areas.includes(d));
    if (!dests.every((d) => areaMentioned(t, d))) return false;
  }
  return true;
}

/** "gradual onset, present for 1–4 weeks" / "sudden onset, 2 weeks ago" / "following surgery 6 weeks ago". */
export function onsetClause(
  onset: string | undefined,
  since: SinceBand | undefined,
  sinceExact: { n: number; unit: SinceUnit; to?: number; approx?: true } | undefined,
): string {
  const dur =
    sinceExact && sinceExact.n > 0
      ? sinceExactText(sinceExact.n, sinceExact.unit || 'days', sinceExact.to, sinceExact.approx)
      : since === 'Years'
        ? 'several years'
        : sinceText(since);
  switch (onset) {
    case 'Insidious':
      return 'gradual onset' + (dur ? `, present for ${dur}` : '');
    case 'Sudden':
      return 'sudden onset' + (dur ? `, ${dur} ago` : '');
    case 'Post-Surgical':
      return 'following surgery' + (dur ? ` ${dur} ago` : '');
    case 'Flare-up':
      return 'flare-up' + (dur ? ` ${dur} ago` : '');
    default:
      return dur ? `present for ${dur}` : '';
  }
}

const EPISODE_WORD: Readonly<Record<string, string>> = {
  First: 'first episode',
  'First episode': 'first episode',
  Recurrent: 'recurrent',
  Chronic: 'chronic',
};
const TREND_WORD: Readonly<Record<string, string>> = {
  Improving: 'improving',
  Stable: 'currently stable',
  Worsening: 'worsening',
  Fluctuating: 'fluctuating',
};

/** "recurrent, worsening" / "chronic, currently stable". */
export function courseClause(episode: string | undefined, trend: string | undefined): string {
  return [episode ? EPISODE_WORD[episode] ?? '' : '', trend ? TREND_WORD[trend] ?? '' : ''].filter(Boolean).join(', ');
}
