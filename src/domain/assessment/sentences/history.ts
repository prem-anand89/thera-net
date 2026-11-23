import type { AssessmentPayloadV14 } from '../payload';
import { regionPhrase } from '../regions';
import { dmy, sentence } from './secondary';

const RECOVERY_PHRASE: Readonly<Record<string, string>> = {
  Full: 'full recovery',
  Partial: 'partial recovery',
  Ongoing: 'still ongoing',
  Unknown: 'recovery unknown',
};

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
  side?: string;
  detail?: string;
  procedure?: string;
  recovery?: string;
  status?: string;
  adherentScar?: boolean;
}

function formatHistRows(rows: readonly RawHistRow[], label: string, full: boolean): TimelineEntry[] {
  const out: TimelineEntry[] = [];
  for (const row of rows) {
    const detail = (row.detail ?? row.procedure ?? '').trim();
    const region = (row.region ?? '').trim();
    const side = (row.side ?? '').trim();
    const date = (row.date ?? '').trim();
    const rec = (row.recovery ?? row.status ?? '').trim();
    const scar = Boolean(row.adherentScar);

    const loc = region
      ? regionPhrase(region, side !== 'N/A' ? side : '')
      : side && side !== 'N/A'
        ? side.toLowerCase()
        : '';
    const when = date ? (full ? dmy(date) : date.slice(0, 4)) : '';
    const main = [detail, loc].filter(Boolean).join(', ');
    const head = main ? main + (when ? ` (${when})` : '') : when;

    if (!head && !rec && !scar) continue;

    const recTxt = rec ? (RECOVERY_PHRASE[rec] ?? rec.toLowerCase()) : '';
    const body = [head, recTxt, scar ? 'adherent scar' : ''].filter(Boolean).join(', ');
    out.push({ k: histSortKey(date), t: `${label}: ${body}` });
  }
  return out;
}

export function historySentence(p: AssessmentPayloadV14, mode: 'fold' | 'print'): string {
  const full = mode === 'print';
  const h = p.history;
  const out: string[] = [];

  const surgeries = formatHistRows(h.surgeries ?? [], 'Past surgery', full);
  const traumas = formatHistRows(h.traumas ?? [], 'Past injury', full);
  const painRows: RawHistRow[] = (h.previousPainHistory ?? []).map((r) => ({
    date: typeof r.date === 'string' ? r.date : undefined,
    region: typeof r.region === 'string' ? r.region : undefined,
    side: typeof r.side === 'string' ? r.side : undefined,
    detail: typeof r.detail === 'string' ? r.detail : undefined,
    recovery: typeof r.recovery === 'string' ? r.recovery : undefined,
    status: typeof r.status === 'string' ? r.status : undefined,
  }));
  const pains = formatHistRows(painRows, 'Past pain episode', full);

  const timeline = [...surgeries, ...traumas, ...pains];
  timeline
    .map((entry, idx) => ({ entry, idx }))
    .sort((a, b) => b.entry.k - a.entry.k || a.idx - b.idx)
    .forEach(({ entry }) => out.push(entry.t));

  const conds = (h.medicalConditions ?? []).map((c) => c.trim()).filter(Boolean);
  const unremarkable = h.medicalConditionsUnremarkable === true;
  if (conds.length) out.push(`Medical conditions: ${conds.join(', ')}`);
  else if (unremarkable) out.push('No relevant medical conditions');

  const meds = (h.medications ?? '').trim();
  if (meds) out.push(`Medications: ${meds}`);

  const allergies = (h.allergies ?? '').trim();
  if (allergies) out.push(`Allergies: ${allergies}`);

  for (const fam of h.family ?? []) {
    const rel = (fam.relation ?? '').trim();
    const cond = (fam.condition ?? '').trim();
    const txt = cond && rel ? `${cond} (${rel.toLowerCase()})` : cond || rel;
    if (txt) out.push(`Family history: ${txt}`);
  }

  const smoking = typeof h.smoking === 'string' ? h.smoking.trim() : '';
  const alcohol = typeof h.alcohol === 'string' ? h.alcohol.trim() : '';
  const life = [
    smoking ? `smoking: ${smoking.toLowerCase()}` : '',
    alcohol ? `alcohol: ${alcohol.toLowerCase()}` : '',
  ].filter(Boolean);
  if (life.length) out.push(life.join(', '));

  if (!out.length && p.statements?.noRelevantHistory) return 'No relevant history.';
  return sentence(out);
}
