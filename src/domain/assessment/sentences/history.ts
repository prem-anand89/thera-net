import { conditionParts, medicationParts } from '../historyLists';
import type { AssessmentPayloadV14 } from '../payload';
import { cleanAreas, COMPLAINT_AREAS } from '../complaintAreas';
import { regionPhrase } from '../regions';
import { sideWord } from './complaintSite';
import { dmy, sentence } from './secondary';

const RECOVERY_PHRASE: Readonly<Record<string, string>> = {
  Full: 'full recovery',
  Partial: 'partial recovery',
  Ongoing: 'still ongoing',
  Unknown: 'recovery unknown',
};

/** With residual tags (new wording): "healed with residual stiffness and instability" / "still symptomatic: …". */
function recoveryWithResidual(rec: string, residual: readonly string[]): string | null {
  const tags = residual.map((t) => t.toLowerCase());
  if (!tags.length || (rec !== 'Partial' && rec !== 'Ongoing')) return null;
  const list =
    tags.length > 1 ? `${tags.slice(0, -1).join(', ')} and ${tags[tags.length - 1]}` : tags[0];
  return rec === 'Partial' ? `healed with residual ${list}` : `still symptomatic (${list})`;
}

/** The tone a history outcome is shown in: green when it is over, amber when something is left, rust when it goes on. */
export type HistoryTone = 'clear' | 'caution' | 'concern' | 'neutral';

/**
 * One history row's outcome as the note words it (owner, 2026-12-03: the row reads as one summary line, not pills):
 * "healed with residual weakness", "still symptomatic (stiffness)", "full recovery", "resolved", "ongoing intermittent".
 */
export function historyOutcomePhrase(row: {
  recovery?: string;
  status?: string;
  residual?: readonly string[];
}): { text: string; tone: HistoryTone } | null {
  const rec = (row.recovery ?? '').trim();
  if (rec) {
    const text =
      recoveryWithResidual(rec, row.residual ?? []) ?? RECOVERY_PHRASE[rec] ?? rec.toLowerCase();
    const tone: HistoryTone =
      rec === 'Full'
        ? 'clear'
        : rec === 'Partial'
          ? 'caution'
          : rec === 'Ongoing'
            ? 'concern'
            : 'neutral';
    return { text, tone };
  }
  const st = (row.status ?? '').trim();
  if (!st) return null;
  const tone: HistoryTone =
    st === 'Resolved'
      ? 'clear'
      : st === 'Ongoing intermittent'
        ? 'caution'
        : st === 'Ongoing constant'
          ? 'concern'
          : 'neutral';
  return { text: st.toLowerCase(), tone };
}

interface TimelineEntry {
  k: number;
  t: string;
}

function histSortKey(date?: string): number {
  if (!date) return 0;
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(date.trim());
  if (!m) return 0;
  return Number(m[1]) * 10000 + (m[2] ? Number(m[2]) : 0) * 100 + (m[3] ? Number(m[3]) : 0);
}

interface RawHistRow {
  date?: string;
  region?: string;
  /** The area picked; wording and the chart use it ("right ankle", "left heel") instead of the wide region. */
  area?: string;
  side?: string;
  detail?: string;
  procedure?: string;
  recovery?: string;
  status?: string;
  residual?: readonly string[];
  adherentScar?: boolean;
}

function formatHistRows(
  rows: readonly RawHistRow[],
  label: string,
  full: boolean
): TimelineEntry[] {
  const out: TimelineEntry[] = [];
  for (const row of rows) {
    const detail = (row.detail ?? row.procedure ?? '').trim();
    const region = (row.region ?? '').trim();
    const side = (row.side ?? '').trim();
    const date = (row.date ?? '').trim();
    const rec = (row.recovery ?? row.status ?? '').trim();
    const scar = Boolean(row.adherentScar);

    const area = cleanAreas([row.area])[0];
    const loc = area
      ? [sideWord(area, side !== 'N/A' ? side : undefined), COMPLAINT_AREAS[area].prose]
          .filter(Boolean)
          .join(' ')
      : region
        ? regionPhrase(region, side !== 'N/A' ? side : '')
        : side && side !== 'N/A'
          ? side.toLowerCase()
          : '';
    const when = date ? (full ? dmy(date) : date.slice(0, 4)) : '';
    const main = [detail, loc].filter(Boolean).join(', ');
    const head = main ? main + (when ? ` (${when})` : '') : when;

    if (!head && !rec && !scar) continue;

    const recTxt = rec
      ? (recoveryWithResidual(rec, row.residual ?? []) ?? RECOVERY_PHRASE[rec] ?? rec.toLowerCase())
      : '';
    const body = [head, recTxt, scar ? 'adherent scar' : ''].filter(Boolean).join(', ');
    out.push({ k: histSortKey(date), t: `${label}: ${body}` });
  }
  return out;
}

/** The History phrases by kind — the printed Assessment lays them out as labelled rows (`printModel.ts`);
 *  `historySentence` joins them (the timeline newest first across surgery, injury and pain). */
export interface HistoryParts {
  /** Surgeries, injuries and pain episodes, newest first; `kind` names the row they print under. */
  timeline: {
    kind: 'Past surgery' | 'Past injury' | 'Past pain episode';
    text: string;
    k: number;
  }[];
  /** Current conditions, each with its status / date / note; past ones are in `pastConditions`. */
  conditions: string[];
  pastConditions: string[];
  conditionsUnremarkable: boolean;
  /** Current medicines (comma-joined), then past ones. */
  medications: string;
  pastMedications: string;
  /** Chips like "Dialysis", "Chemo / radiotherapy". */
  treatmentElsewhere: string[];
  allergies: string;
  family: string[];
  lifestyle: string;
  noRelevantHistory: boolean;
}

export function historyParts(p: AssessmentPayloadV14, mode: 'fold' | 'print'): HistoryParts {
  const full = mode === 'print';
  const h = p.history;
  const tag = <K extends HistoryParts['timeline'][number]['kind']>(
    kind: K,
    rows: TimelineEntry[]
  ) => rows.map((e) => ({ kind, text: e.t.slice(kind.length + 2), k: e.k }));
  const painRows: RawHistRow[] = (h.previousPainHistory ?? []).map((r) => ({
    date: typeof r.date === 'string' ? r.date : undefined,
    region: typeof r.region === 'string' ? r.region : undefined,
    area: typeof r.area === 'string' ? r.area : undefined,
    side: typeof r.side === 'string' ? r.side : undefined,
    detail: typeof r.detail === 'string' ? r.detail : undefined,
    recovery: typeof r.recovery === 'string' ? r.recovery : undefined,
    status: typeof r.status === 'string' ? r.status : undefined,
  }));
  const timeline = [
    ...tag('Past surgery', formatHistRows(h.surgeries ?? [], 'Past surgery', full)),
    ...tag('Past injury', formatHistRows(h.traumas ?? [], 'Past injury', full)),
    ...tag('Past pain episode', formatHistRows(painRows, 'Past pain episode', full)),
  ]
    .map((entry, idx) => ({ entry, idx }))
    .sort((a, b) => b.entry.k - a.entry.k || a.idx - b.idx)
    .map(({ entry }) => entry);

  const family: string[] = [];
  for (const fam of h.family ?? []) {
    const rel = (fam.relation ?? '').trim();
    const cond = (fam.condition ?? '').trim();
    const txt = cond && rel ? `${cond} (${rel.toLowerCase()})` : cond || rel;
    if (txt) family.push(txt);
  }
  const smoking = typeof h.smoking === 'string' ? h.smoking.trim() : '';
  const alcohol = typeof h.alcohol === 'string' ? h.alcohol.trim() : '';
  const activity = typeof h.activityLevel === 'string' ? h.activityLevel.trim() : '';
  return {
    timeline,
    conditions: conditionParts(h).current,
    pastConditions: conditionParts(h).past,
    conditionsUnremarkable: h.medicalConditionsUnremarkable === true,
    medications: medicationParts(h).current.join(', '),
    pastMedications: medicationParts(h).past.join('; '),
    treatmentElsewhere: (h.treatmentElsewhere ?? []).map((c) => c.trim()).filter(Boolean),
    allergies: (h.allergies ?? '').trim(),
    family,
    lifestyle: [
      smoking ? `smoking: ${smoking.toLowerCase()}` : '',
      alcohol ? `alcohol: ${alcohol.toLowerCase()}` : '',
      activity ? `activity level: ${activity.toLowerCase()}` : '',
    ]
      .filter(Boolean)
      .join(', '),
    noRelevantHistory: Boolean(p.statements?.noRelevantHistory),
  };
}

export function historySentence(p: AssessmentPayloadV14, mode: 'fold' | 'print'): string {
  const x = historyParts(p, mode);
  const out: string[] = x.timeline.map((e) => `${e.kind}: ${e.text}`);
  if (x.conditions.length) out.push(`Medical conditions: ${x.conditions.join(', ')}`);
  else if (x.conditionsUnremarkable) out.push('No relevant medical conditions');
  if (x.pastConditions.length) out.push(`Past medical history: ${x.pastConditions.join('; ')}`);
  if (x.medications) out.push(`Medications: ${x.medications}`);
  if (x.pastMedications) out.push(`Past medications: ${x.pastMedications}`);
  if (x.treatmentElsewhere.length) out.push(`Ongoing treatment: ${x.treatmentElsewhere.join(', ')}`);
  if (x.allergies) out.push(`Allergies: ${x.allergies}`);
  for (const f of x.family) out.push(`Family history: ${f}`);
  if (x.lifestyle) out.push(x.lifestyle);
  if (!out.length && x.noRelevantHistory) return 'No relevant history.';
  return sentence(out);
}
