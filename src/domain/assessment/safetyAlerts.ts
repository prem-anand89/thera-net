/**
 * What a reader must not miss before touching the patient — one rule for every place that shows it (the printed
 * summary's safety pills, the Visit Snapshot, the reminder beside Precautions), so they cannot disagree.
 */
import { conditionCautions } from './historyLists';
import type { AssessmentPayloadV14 } from './payload';
import { safetyParts } from './sentences/safety';
import { limitLine, openLimits } from '../sports/limits';

export interface SafetyAlert {
  label: 'Precaution' | 'Limit' | 'Allergy' | 'Blood thinner' | 'Implant' | 'Pregnancy' | 'Condition' | 'Red flag';
  text: string;
  tone: 'caution' | 'concern';
}

export interface RedFlagStatus {
  state: 'positive' | 'clear' | 'incomplete' | 'not-recorded' | 'not-screened';
  /** Positive flags: short name for chips, full label for detail. */
  positives: { short: string; label: string }[];
  /** The disposition action when a flag is Yes ("GP / specialist contact"). */
  action?: string;
  reviewed: boolean;
  /** One line for a compact card: "Constant or night pain — GP / specialist contact", "No red flags — reviewed
   *  with patient", "Screening incomplete (3 of 8 answered)", "Not recorded"; empty when not screened. */
  text: string;
}

/** Allergies that mean something (NKDA and blanks dropped). */
export function allergyText(p: AssessmentPayloadV14): string {
  return (p.history.allergies ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter((x) => x && x.toUpperCase() !== 'NKDA')
    .join(', ');
}

/**
 * Precaution, the ACL pathway's open limits, allergy, blood thinner, implant, pregnancy, then each positive red flag by its short name.
 * `onDate` (the clinic date of the note or visit) lets a limit past its end date say so.
 * `includePrecaution: false` leaves out the precaution itself (the reminder shown beside the Precautions box).
 */
export function safetyAlerts(p: AssessmentPayloadV14, opts: { includePrecaution?: boolean; onDate?: string } = {}): SafetyAlert[] {
  const out: SafetyAlert[] = [];
  const precParts = [
    (p.treatment?.loadManagement?.restrictions ?? '').trim(),
    (p.impression?.precautions ?? '').trim(),
  ].filter(Boolean);
  const prec = [...new Set(precParts)].join('; ');
  if (prec && opts.includePrecaution !== false) out.push({ label: 'Precaution', text: prec, tone: 'caution' });
  for (const l of openLimits(p.pathway)) out.push({ label: 'Limit', text: limitLine(l, opts.onDate), tone: 'caution' });
  const allergies = allergyText(p);
  if (allergies) out.push({ label: 'Allergy', text: allergies, tone: 'caution' });
  const bt = p.screening.bloodThinner;
  if (bt?.yes) out.push({ label: 'Blood thinner', text: (bt.details ?? '').trim() || 'yes', tone: 'caution' });
  const im = p.screening.implants;
  if (im?.yes) out.push({ label: 'Implant', text: (im.details ?? '').trim() || 'implant or pacemaker', tone: 'caution' });
  if (p.screening.pregnancy === 'Yes') out.push({ label: 'Pregnancy', text: 'currently pregnant', tone: 'caution' });
  // History conditions that change today's hands-on work (Active cancer, osteoporosis, ticked cautions): a quiet highlight only.
  for (const c of conditionCautions(p.history)) out.push({ label: 'Condition', text: c, tone: 'caution' });
  for (const short of safetyParts(p, 'print').positivesShort) out.push({ label: 'Red flag', text: short, tone: 'concern' });
  return out;
}

export function redFlagStatus(p: AssessmentPayloadV14): RedFlagStatus {
  const sp = safetyParts(p, 'print');
  const positives = sp.positives.map((label, i) => ({ short: sp.positivesShort[i] ?? label, label }));
  const action = sp.action || undefined;
  const text =
    sp.state === 'positive'
      ? `${positives.map((x) => x.short).join('; ')}${action ? ` — ${action}` : ''}`
      : sp.state === 'clear'
        ? `No red flags${sp.reviewed ? ' — reviewed with patient' : ''}`
        : sp.state === 'incomplete'
          ? `Screening incomplete (${sp.answered} of ${sp.applicable} answered)`
          : sp.state === 'not-recorded'
            ? 'Red flags not recorded'
            : '';
  return { state: sp.state, positives, ...(action ? { action } : {}), reviewed: sp.reviewed, text };
}
