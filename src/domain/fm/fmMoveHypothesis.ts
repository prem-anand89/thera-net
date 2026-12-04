/**
 * Working hypothesis line under Card 3 (MoVe) — derived from MoVe rows, never saved (FM polish C3).
 *
 * Rules:
 * - Rows with a plane and pain before (`pre`) > 0 count.
 * - The highest `pre` score leads; ties are all listed.
 * - "Palpate first" pairs each lead plane with its antagonist opposite on the same side:
 *   An–Re, La–Me, Ir–Er. Diagonal planes (AL, AM, RL, RM) have no opposite.
 * - Other painful planes follow after "then", without repeating any already listed.
 * - Returns null (hidden) when nothing counts.
 */
import { sideLetter } from './fmPatterns';
import { PLANE_LABEL, type FmPlane, type FmRowSide } from './fmPayload';

const PLANE_NAME: Readonly<Partial<Record<FmPlane, string>>> = {
  An: 'Antemotion',
  Re: 'Retromotion',
  La: 'Lateromotion',
  Me: 'Mediomotion',
  Ir: 'Intrarotation',
  Er: 'Extrarotation',
};

const OPPOSITE: Readonly<Partial<Record<FmPlane, FmPlane>>> = {
  An: 'Re',
  Re: 'An',
  La: 'Me',
  Me: 'La',
  Ir: 'Er',
  Er: 'Ir',
};

export interface WorkingHypothesis {
  /** Full names of the leading plane(s), e.g. ["Lateromotion (R)"]. */
  leads: string[];
  /** Plane + side tokens to palpate first (leads + their opposites, deduped), e.g. ["La R", "Me R"]. */
  palpateFirst: string[];
  /** Other painful plane + side tokens not already listed in palpateFirst, e.g. ["Ir R"]. */
  then: string[];
  /** Single-line text summary. */
  line: string;
}

const tokenOf = (plane: FmPlane, side: FmRowSide | undefined): string => {
  const s = sideLetter(side);
  const p = PLANE_LABEL[plane] ?? plane;
  return s ? `${p} ${s}` : p;
};

const nameOf = (plane: FmPlane, side: FmRowSide | undefined): string => {
  const s = sideLetter(side);
  const n = PLANE_NAME[plane] ?? PLANE_LABEL[plane] ?? plane;
  return s ? `${n} (${s})` : n;
};

const keyOf = (plane: FmPlane, side: FmRowSide | undefined): string => `${plane}|${side ?? ''}`;

export function moVeWorkingHypothesis(
  rows: readonly { plane?: FmPlane; side?: FmRowSide; pre?: number }[],
): WorkingHypothesis | null {
  const painful = rows
    .filter((r): r is { plane: FmPlane; side?: FmRowSide; pre: number } => Boolean(r.plane) && typeof r.pre === 'number' && r.pre > 0)
    .slice()
    .sort((a, b) => b.pre - a.pre);

  if (!painful.length) return null;

  const top = painful[0].pre;
  const seenLead = new Set<string>();
  const leadItems: { plane: FmPlane; side?: FmRowSide }[] = [];
  for (const r of painful) {
    if (r.pre !== top) break;
    const k = keyOf(r.plane, r.side);
    if (seenLead.has(k)) continue;
    seenLead.add(k);
    leadItems.push({ plane: r.plane, side: r.side });
  }

  const leads = leadItems.map((r) => nameOf(r.plane, r.side));

  const listedKeys = new Set<string>();
  const palpateFirst: string[] = [];
  const pushFirst = (plane: FmPlane, side: FmRowSide | undefined) => {
    const k = keyOf(plane, side);
    if (listedKeys.has(k)) return;
    listedKeys.add(k);
    palpateFirst.push(tokenOf(plane, side));
  };
  for (const r of leadItems) {
    pushFirst(r.plane, r.side);
    const opp = OPPOSITE[r.plane];
    if (opp) pushFirst(opp, r.side);
  }

  const then: string[] = [];
  for (const r of painful) {
    const k = keyOf(r.plane, r.side);
    if (listedKeys.has(k)) continue;
    listedKeys.add(k);
    then.push(tokenOf(r.plane, r.side));
  }

  const line = `Working hypothesis · ${leads.join(' and ')} · Palpate first ${palpateFirst.join(', ')}${
    then.length ? ` · then ${then.join(', ')}` : ''
  }`;

  return { leads, palpateFirst, then, line };
}
