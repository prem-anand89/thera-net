/**
 * Key Findings collector for the Clinical Impression strip and Objective fold/print summary.
 *
 * Ported from `clinical-note.html` `collect()` / `window.getKeyFindings` (lines 15414–15460).
 * Pure function over `AssessmentPayloadV14` — no DOM access.
 */
import { REGION_KEYS, type AssessmentPayloadV14, type RegionKey, type RomRowV14, type Side, type StrengthRowV14 } from './payload';
import { regionLabel } from './regions';
import { lowerFirst } from './sentences/secondary';
import { HHD_LSI_FLAG, ROM_GAP_FLAG, strengthLsi } from './symmetry';
import { complaintSideFor } from './complaintSide';

function joinParts(items: readonly string[]): string {
  return items.filter(Boolean).join(' · ');
}

export interface KeyFinding {
  kind: 'subj' | 'rom' | 'mmt' | 'test' | 'mod';
  text: string;
}

export interface KeyFindingWithPhrase extends KeyFinding {
  phrase?: string;
  /** Region the finding's rows were examined under, when recorded or unambiguously inferred. */
  region?: RegionKey;
  /** Side of the finding itself (independent of Chief Complaint side). */
  side?: Side;
}

const REGION_KEYWORD_RULES: readonly [RegionKey, RegExp][] = [
  ['Head / Face', /\b(tmj|jaw|mouth|masseter|temporalis|dix-hallpike|cranial nerve|protrusion|retrusion|facial)\b/i],
  ['Cervical Spine', /\b(cervical|spurling|deep neck|suboccipital|scalene|upper trap\w*|levator scap\w*|shoulder abduction relief)\b/i],
  ['Ankle / Foot', /\b(ankle|foot|feet|dorsiflex\w*|plantarflex\w*|inversion|eversion|invertor\w*|evertor\w*|talar|thompson|achilles|gastroc\w*|soleus|calf|calves|plantar fascia|windlass|talocrural|subtalar|midtarsal|great toe|hallux)\b/i],
  ['Knee', /\b(knee|quad(riceps|s)?|hamstring\w*|patell\w*|extensor lag|lachman|mcmurray|valgus stress|varus stress|decline squat|tibiofemoral)\b/i],
  ['Thoracic Spine', /\b(thoracic|adam'?s|rib|costovertebral|low(er)?\s*trap\w*|mid(dle)?\s*trap\w*|rhomboid\w*|scapular stab\w*|latissimus|lats)\b/i],
  ['Lumbar Spine', /\b(lumbar|kemp|slump|straight leg|slr|s-ndt|pkb|core|trunk|sacroiliac|sij|quadratus lumborum|\bql\b)\b/i],
  ['Shoulder', /\b(shoulder|rotator cuff|supraspinatus|infraspinatus|subscapularis|teres|deltoid|serratus|neer|hawkins|jobe|empty can|apprehension|relocation|drop arm|belly press|lift-off|er lag|scapular\s+(assist|retract|wing)\w*|glenohumeral|acromioclavicular|sternoclavicular|scapulothoracic|horizontal adduction|pec(toralis)?\s*(minor|major)|sat|srt)\b/i],
  ['Elbow', /\b(elbow|pronation|supination|cozen|mill'?s|epicondyl\w*|resisted wrist extension|biceps|triceps|radiohumeral|radioulnar)\b/i],
  ['Wrist / Hand', /\b(wrist|hand|finger|thumb|grip|radial deviation|ulnar deviation|phalen|tinel|finkelstein|carpal|1st cmc)\b/i],
  ['Hip', /\b(hip|glut(e|es|eus|eal)?\w*|piriformis|faber|fadir|scour|trendelenburg|ober|it band|tfl|thomas test|groin|femoroacetabular|psoas|iliopsoas|adductor\w*|abductor\w*)\b/i],
  ['Cervical Spine', /\b([mru]-ndt)\b/i],
];

/**
 * Infers an anatomical `RegionKey` from an exam row's label:
 * 1. Explicit `"<Region> — …"` prefix from "+ Another region"
 * 2. Unambiguous anatomical / clinical terms (e.g. "Dorsiflexion", "Glute med", "Low trap", "Talar tilt")
 * Returns `undefined` for genuinely region-ambiguous names like bare "Flexion".
 */
export function inferRegionFromFindingName(name: string): RegionKey | undefined {
  const trimmed = name.trim();
  if (!trimmed) return undefined;
  const dashIdx = trimmed.indexOf(' — ');
  if (dashIdx > 0) {
    const prefix = trimmed.slice(0, dashIdx);
    if ((REGION_KEYS as readonly string[]).includes(prefix)) {
      return prefix as RegionKey;
    }
  }
  for (const [region, re] of REGION_KEYWORD_RULES) {
    if (re.test(trimmed)) return region;
  }
  return undefined;
}

function sideFromRL(hasR: boolean, hasL: boolean): Side | undefined {
  if (hasR && hasL) return 'Bilateral';
  if (hasR) return 'Right';
  if (hasL) return 'Left';
  return undefined;
}

const SIDE_SHORT: Readonly<Record<string, string>> = {
  Right: 'R',
  Left: 'L',
  Bilateral: 'Bilateral',
  Central: 'central',
};

function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): [string, T[]][] {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = keyOf(item).trim();
    if (!k) continue;
    const list = map.get(k);
    if (list) list.push(item);
    else map.set(k, [item]);
  }
  return [...map.entries()];
}

export function collectKeyFindings(p: AssessmentPayloadV14): KeyFindingWithPhrase[] {
  const out: KeyFindingWithPhrase[] = [];
  const cc = p.chiefComplaint;

  // Subjective summary pill
  const side = cc.side ? (SIDE_SHORT[cc.side] ?? '') : '';
  const region = cc.anatomicalRegion ? regionLabel(cc.anatomicalRegion) : '';
  const nrs = cc.painProfile?.nrs.current;
  const subj = joinParts([
    [side, region].filter(Boolean).join(' '),
    cc.onset ?? '',
    nrs !== undefined ? `NRS ${nrs}/10` : '',
  ]);
  if (subj) out.push({ kind: 'subj', text: subj });
  for (const sc of cc.secondaryComplaints ?? []) {
    const text = [sc.side ? (SIDE_SHORT[sc.side] ?? '') : '', sc.region ? regionLabel(sc.region) : '']
      .filter(Boolean)
      .join(' ');
    if (text) out.push({ kind: 'subj', text });
  }

  // Range of motion: painful on any side OR bilateral active gap > ROM_GAP_FLAG (10°)
  for (const [name, rows] of groupBy<RomRowV14>(p.objective.rom ?? [], (r) => r.movement)) {
    const info = rows.map((row) => {
      const wnl = Boolean(row.full);
      const v = !wnl && typeof row.active === 'number' && Number.isFinite(row.active) ? row.active : null;
      const tag = row.side && row.side !== 'Value' ? row.side : '';
      return { tag, v, pain: Boolean(row.painful), wnl, level: row.level ?? '' };
    });
    const nums = info.filter((i): i is typeof i & { v: number } => i.v !== null);
    const gap = nums.length === 2 ? Math.abs(nums[0].v - nums[1].v) : 0;
    const painful = info.some((i) => i.pain);
    if (!painful && !(gap > ROM_GAP_FLAG)) continue;

    const active = info.filter((i) => i.v !== null || i.wnl || i.level || i.pain);
    const body = active
      .map((i) => [i.tag, i.v !== null ? `${i.v}°` : i.wnl ? 'WNL' : i.level, i.pain ? '⚡' : ''].filter(Boolean).join(' '))
      .join(' · ');
    const phraseBody = active
      .map((i) =>
        [i.tag, i.v !== null ? `${i.v}°` : i.wnl ? 'WNL' : i.level, i.pain ? 'painful' : ''].filter(Boolean).join(' '),
      )
      .join(', ');

    const painfulR = info.some((i) => i.tag === 'R' && i.pain);
    const painfulL = info.some((i) => i.tag === 'L' && i.pain);
    let romSide = sideFromRL(painfulR, painfulL);
    if (!romSide && gap > ROM_GAP_FLAG) {
      const rNum = nums.find((i) => i.tag === 'R')?.v;
      const lNum = nums.find((i) => i.tag === 'L')?.v;
      if (rNum !== undefined && lNum !== undefined) {
        romSide = rNum < lNum ? 'Right' : lNum < rNum ? 'Left' : 'Bilateral';
      }
    } else if (gap > ROM_GAP_FLAG && romSide) {
      const rNum = nums.find((i) => i.tag === 'R')?.v;
      const lNum = nums.find((i) => i.tag === 'L')?.v;
      if (rNum !== undefined && lNum !== undefined) {
        const limitedSide = rNum < lNum ? 'Right' : lNum < rNum ? 'Left' : undefined;
        if (limitedSide && limitedSide !== romSide) romSide = 'Bilateral';
      }
    }

    out.push({
      kind: 'rom',
      region: rows.find((r) => r.region)?.region ?? inferRegionFromFindingName(name),
      ...(romSide ? { side: romSide } : {}),
      text: `${name} ${body}${gap > ROM_GAP_FLAG ? ` (Δ${gap}°)` : ''}`,
      phrase: `${lowerFirst(name)} ${phraseBody}${gap > ROM_GAP_FLAG ? ` (${gap}° difference)` : ''}`,
    });
  }

  // Strength / MMT: dynamometer LSI < HHD_LSI_FLAG (90%) and/or MRC grade < 5 (unless gradeHidden)
  for (const [name, rows] of groupBy<StrengthRowV14>(p.objective.strength ?? [], (r) => r.muscle)) {
    const inferredRegion = rows.find((r) => r.region)?.region ?? inferRegionFromFindingName(name);
    const hasHhd = rows.some(
      (r) =>
        r.peak !== undefined ||
        (r.trials !== undefined && r.trials.length > 0) ||
        Boolean(r.gradeHidden),
    );
    if (hasHhd) {
      const lsi = strengthLsi(rows, complaintSideFor(cc, inferredRegion));
      if (lsi && lsi.pct < HHD_LSI_FLAG) {
        const rRow = rows.find((r) => r.side === 'R');
        const lRow = rows.find((r) => r.side === 'L');
        const rVal = rRow?.peak ?? (rRow?.trials?.length ? Math.max(...rRow.trials) : undefined);
        const lVal = lRow?.peak ?? (lRow?.trials?.length ? Math.max(...lRow.trials) : undefined);
        const lsiSide: Side | undefined =
          rVal !== undefined && lVal !== undefined
            ? rVal < lVal
              ? 'Right'
              : lVal < rVal
                ? 'Left'
                : 'Bilateral'
            : undefined;
        out.push({
          kind: 'mmt',
          region: inferredRegion,
          ...(lsiSide ? { side: lsiSide } : {}),
          text: `${name} ${lsi.label} ${lsi.pct}%`,
          phrase: `${lowerFirst(name)} ${lsi.label} ${lsi.pct}%`,
        });
      }
      if (rows.some((r) => r.gradeHidden)) continue;
    }

    let weakR = false;
    let weakL = false;
    const weak = rows
      .map((row) => {
        const g = row.grade;
        if (!g) return null;
        const n = /^[0-5]/.test(g) ? Number(g[0]) : 5;
        if (n >= 5) return null;
        if (row.side === 'R') weakR = true;
        if (row.side === 'L') weakL = true;
        const tag = row.side && row.side !== 'Value' ? row.side : '';
        return `${tag ? `${tag} ` : ''}${g}/5`;
      })
      .filter((x): x is string => x !== null);

    if (weak.length) {
      const mmtSide = sideFromRL(weakR, weakL);
      out.push({
        kind: 'mmt',
        region: inferredRegion,
        ...(mmtSide ? { side: mmtSide } : {}),
        text: `${name} ${weak.join(' · ')}`,
        phrase: `${lowerFirst(name)} ${weak.join(', ')}`,
      });
    }
  }

  // Special tests: Positive
  for (const st of p.objective.specialTests ?? []) {
    const name = st.test.trim();
    if (name && st.result === 'Positive') {
      const stSide: Side | undefined =
        st.side === 'R' ? 'Right' : st.side === 'L' ? 'Left' : undefined;
      out.push({
        kind: 'test',
        region: st.region ?? inferRegionFromFindingName(name),
        ...(stSide ? { side: stSide } : {}),
        // With its side, as neurodynamic tests already do, so a bilateral or multi-region exam says which side
        // tested positive (Gemini review, 2026-11-26).
        text: `${name}${st.side ? ` ${st.side}` : ''} positive`,
        phrase: `${name}${st.side ? ` ${st.side}` : ''} positive`,
      });
    }
  }

  // Neurodynamic tests (owner, 2026-11-24): a positive one is a key finding, like a positive special test.
  // Not in the prototype, which never exported neurodynamics.
  for (const r of p.objective.neurodynamics ?? []) {
    const name = (r.name ?? '').trim();
    if (!name || !/^pos/i.test((r.value ?? '').trim())) continue;
    const ndtSide: Side | undefined =
      r.side === 'R' ? 'Right' : r.side === 'L' ? 'Left' : undefined;
    const label = `${name}${r.side && r.side !== 'Value' ? ` ${r.side}` : ''} positive`;
    out.push({
      kind: 'test',
      region: inferRegionFromFindingName(name),
      ...(ndtSide ? { side: ndtSide } : {}),
      text: label,
      phrase: label,
    });
  }

  return out;
}

export function keyFindings(p: AssessmentPayloadV14): KeyFinding[] {
  return collectKeyFindings(p).map(({ kind, text }) => ({ kind, text }));
}
