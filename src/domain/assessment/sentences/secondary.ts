import type { AssessmentPayloadV14, SinceUnit } from '../payload';
import { cleanAreas } from '../complaintAreas';
import { regionPhrase } from '../regions';
import { sitePhrase } from '../areaSpots';
import { complaintSubject, courseClause, onsetClause } from './complaintSite';

const MON = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export function sentence(items: readonly (string | false | null | undefined)[]): string {
  return items
    .filter((x): x is string => Boolean(x))
    .map((raw) => {
      const x = String(raw)
        .trim()
        .replace(/[.;,\s]+$/, '');
      return x ? x.charAt(0).toUpperCase() + x.slice(1) + '.' : '';
    })
    .filter(Boolean)
    .join(' ');
}

export function dmy(iso?: string): string {
  if (!iso) return '';
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(iso);
  if (!m) return iso;
  if (!m[2]) return m[1];
  const mi = parseInt(m[2], 10) - 1;
  if (mi < 0 || mi > 11) return iso;
  return (m[3] ? `${parseInt(m[3], 10)} ` : '') + MON[mi] + ' ' + m[1];
}

export function lowerFirst(t: string): string {
  return /^[A-Z][a-z]/.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t;
}

const MOVE_WORD: Readonly<Record<string, string>> = {
  IR: 'internal rotation',
  ER: 'external rotation',
  'Overhead reach': 'reaching overhead',
  'Behind back': 'reaching behind the back',
  'Stairs ↑': 'climbing stairs',
  'Stairs ↓': 'going down stairs',
  'Sit→Stand': 'sit-to-stand',
  'Rotation L': 'rotation to the left',
  'Rotation R': 'rotation to the right',
  'Lateral flex': 'lateral flexion',
  'Deep breath': 'deep breathing',
};

export function moveWord(t: string): string {
  return MOVE_WORD[t] ?? lowerFirst(t);
}

export function andList(items: readonly string[]): string {
  if (items.length < 2) return items.join('');
  return items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
}

export function cap(items: readonly string[], n: number): string[] {
  return items.length > n ? [...items.slice(0, n), `+${items.length - n} more`] : [...items];
}

export function sinceText(t?: string): string {
  if (!t) return '';
  if (t === 'Years') return 'years';
  return t
    .replace(/^</, 'less than ')
    .replace(/^(\d+)\+/, 'over $1')
    .replace('-', '–');
}

export function sinceExactText(
  n?: number,
  unit: SinceUnit | string = 'days',
  to?: number,
  approx?: boolean
): string {
  const num = Number(n);
  if (!(num > 0)) return '';
  const upper = Number(to);
  const base =
    upper > num
      ? `${num}–${upper} ${unit}`
      : `${num} ${num === 1 ? String(unit).replace(/s$/, '') : unit}`;
  return approx ? `≈ ${base}` : base;
}

const SECONDARY_ONSET: Readonly<Record<string, string>> = {
  Sudden: 'sudden onset',
  Insidious: 'gradual onset',
  'Post-Surgical': 'post-surgical onset',
  'Flare-up': 'flare-up',
};

const SECONDARY_RELATION: Readonly<Record<string, string>> = {
  Compensatory: 'compensatory to the primary complaint',
  Referred: 'referred from the primary complaint',
  Unrelated: 'unrelated to the primary complaint',
};

const SECONDARY_TREND: Readonly<Record<string, string>> = {
  Improving: 'improving',
  Stable: 'unchanged',
  Worsening: 'worsening',
};

/** Sudden medical onset wording (C3): "sudden onset following Bell's palsy (12 Nov 2026)" or "sudden onset following a medical event". */
export function medicalOnsetPhrase(mechanism?: string, date?: string): string {
  const ev = (mechanism ?? '').trim();
  const dt = date ? dmy(date) : '';
  const body = ev ? `sudden onset following ${ev}` : 'sudden onset following a medical event';
  return dt ? `${body} (${dt})` : body;
}

export function firstEpisodePhrase(
  firstEpisode: { n: number; unit: SinceUnit; to?: number } | undefined,
  asOf: string | undefined,
  carriedFrom: string | undefined
): string {
  if (!firstEpisode || firstEpisode.n <= 0) return '';
  const base = `first episode ${sinceExactText(firstEpisode.n, firstEpisode.unit || 'days', firstEpisode.to)} ago`;
  if (asOf && carriedFrom && asOf <= carriedFrom) {
    return `${base} (recorded ${dmy(asOf)})`;
  }
  return base;
}

export function secondarySentence(p: AssessmentPayloadV14, mode: 'fold' | 'print'): string {
  return sentence(secondaryItems(p, mode).map((x) => x.prefix + x.body));
}

/**
 * Each secondary complaint on its own: `prefix` ("secondary complaint 2: ") and `body`. The print shows one line per
 * complaint (print review, 2026-11-27); the sentence writer joins them.
 */
export function secondaryItems(
  p: AssessmentPayloadV14,
  mode: 'fold' | 'print'
): { prefix: string; body: string }[] {
  const full = mode === 'print';
  const rows = p.chiefComplaint.secondaryComplaints ?? [];
  if (!rows.length) return [];

  return rows
    .map((row, i, all) => {
      const reg = (row.region ?? '').trim();
      const sideV = row.side ?? '';
      const sy = (row.symptoms ?? []).map((s) => lowerFirst(s.trim())).filter(Boolean);
      const desc = (row.description ?? '').trim();
      const place = reg
        ? regionPhrase(reg, sideV !== 'N/A' ? sideV : '')
        : sideV && sideV !== 'N/A'
          ? sideV.toLowerCase()
          : '';
      const withAreas = cleanAreas(row.complaintAreas).length > 0;
      const head = withAreas
        ? complaintSubject(row, row.symptoms ?? [])
        : place
          ? place + (sy.length ? ' ' + andList(sy) : ' symptoms')
          : andList(sy);
      const prefix = 'secondary complaint' + (all.length > 1 ? ' ' + (i + 1) : '') + ': ';

      const spot = withAreas ? sitePhrase(row, row.symptoms ?? []) : '';
      const at = spot ? ` (${spot})` : '';

      if (!full) return head ? { prefix, body: head + at } : null;

      const cur = row.nrs?.current;
      const worst = row.nrs?.worst;
      const hasNrs = cur !== undefined || worst !== undefined;
      const nrsScore =
        cur !== undefined && worst !== undefined
          ? `${cur}/10 (worst ${worst}/10)`
          : cur !== undefined
            ? `${cur}/10`
            : worst !== undefined
              ? `worst ${worst}/10`
              : '';
      const headWithPain =
        (hasNrs && head && /\bpain$/i.test(head) ? `${head} ${nrsScore}` : head) + at;
      const sev = hasNrs
        ? /\bpain$/i.test(head)
          ? ''
          : `pain ${nrsScore}`
        : row.severity
          ? `${row.severity.toLowerCase()} severity`
          : '';
      const on = row.onset ? (SECONDARY_ONSET[row.onset] ?? '') : '';
      const rel = row.relation ? (SECONDARY_RELATION[row.relation] ?? '') : '';
      const other = (row.aggravatingOther ?? '').trim();
      const agg = (row.aggravating ?? [])
        .map((a) => moveWord(a.trim()))
        .concat(other ? [other] : []);
      const began =
        row.sinceExact && row.sinceExact.n > 0
          ? `began ${sinceExactText(row.sinceExact.n, row.sinceExact.unit || 'days', row.sinceExact.to, row.sinceExact.approx)} ago`
          : row.since
            ? `began ${sinceText(row.since)} ago`
            : '';
      const firstEp = firstEpisodePhrase(
        row.firstEpisode,
        row.firstEpisodeAsOf,
        p.chiefComplaintCarried?.from
      );
      const ease = (row.easing ?? []).map((e) => lowerFirst(e.trim())).filter(Boolean);
      const trend = row.trend ? (SECONDARY_TREND[row.trend] ?? '') : '';

      const isMedicalSudden = row.onset === 'Sudden' && row.suddenCause === 'Medical';
      const secOnset = isMedicalSudden
        ? medicalOnsetPhrase(row.mechanism, row.injuryDate)
        : withAreas
          ? onsetClause(
              row.onset === 'Insidious' ||
                row.onset === 'Sudden' ||
                row.onset === 'Post-Surgical' ||
                row.onset === 'Flare-up'
                ? row.onset
                : undefined,
              row.since,
              row.sinceExact
            )
          : on;

      const bits = (
        withAreas
          ? [headWithPain, desc, sev, secOnset, firstEp, rel]
          : [headWithPain, desc, sev, secOnset, isMedicalSudden ? '' : began, firstEp, rel]
      )
        .filter(Boolean)
        .join(', ');
      const tail = [
        agg.length ? 'aggravated by ' + andList(agg) : '',
        ease.length ? 'eased by ' + andList(ease) : '',
        withAreas ? courseClause(undefined, row.trend) : trend ? 'it is ' + trend : '',
      ]
        .filter(Boolean)
        .join('; ');

      if (!bits && !tail) return null;
      const sep = bits ? (/,/.test(bits) ? '; ' : ', ') : '';
      return { prefix, body: bits + (tail ? sep + tail : '') };
    })
    .filter((x): x is { prefix: string; body: string } => x !== null);
}
