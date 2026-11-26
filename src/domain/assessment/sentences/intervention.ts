import type { AssessmentPayloadV14 } from '../payload';
import { andList, lowerFirst, sentence } from './secondary';

function alertRisks(p: AssessmentPayloadV14): string[] {
  const risks: string[] = [];

  const rawAllergies = (p.history.allergies ?? '').trim();
  const allergies = rawAllergies
    .split(',')
    .map((x) => x.trim())
    .filter((x) => x && x !== 'NKDA')
    .join(', ');
  if (allergies) {
    risks.push(
      `allergy: ${allergies}${/latex|adhesive|tape|plaster|rubber/i.test(allergies) ? ' — check before taping' : ''}`
    );
  }

  const bt = p.screening.bloodThinner;
  if (bt?.yes) {
    const btDetail = (bt.details ?? '').trim();
    risks.push(`on blood thinner${btDetail ? `: ${btDetail}` : ''}`);
  }

  const imp = p.screening.implants;
  if (imp?.yes) {
    const impDetail = (imp.details ?? '').trim();
    risks.push(`implants / pacemaker${impDetail ? `: ${impDetail}` : ''}`);
  }

  return risks.map(lowerFirst);
}

export function interventionSentence(p: AssessmentPayloadV14, _mode: 'fold' | 'print'): string {
  const doses = p.treatment.interventionDosage ?? [];
  const labelled = doses.map((d) => {
    const sets = d.sets !== undefined ? String(d.sets) : '';
    const reps = d.reps !== undefined ? String(d.reps) : '';
    const exerciseNames = (d.exercises ?? []).map((e) => e.name.trim()).filter(Boolean);
    const bits = [
      ...exerciseNames.map(lowerFirst),
      d.grade ? `grade ${d.grade}` : '',
      sets && reps ? `${sets}×${reps}` : sets || reps,
      (d.duration ?? '').trim(),
      (d.load ?? '').trim(),
    ].filter(Boolean);
    const name = lowerFirst(d.type.trim());
    return bits.length ? `${name} (${bits.join(', ')})` : name;
  });

  const resp = (p.treatment.session?.response ?? '').trim();
  const treated = labelled.length > 0 || Boolean(resp);
  const risks = treated ? alertRisks(p) : [];

  const lm = p.treatment.loadManagement;
  const wb = (lm?.weightBearing ?? '').trim();
  const romLimit = (lm?.romLimit ?? '').trim();
  const restrictions = (lm?.restrictions ?? '').trim();
  const more = (
    [
      ['brace', lm?.brace],
      ['sling', lm?.sling],
      ['motion', lm?.motionPermission],
      ['lift limit', lm?.liftCap],
      ['pain ceiling', lm?.painCeiling],
      ['volume limit', lm?.volumeCap],
    ] as const
  )
    .map(([label, v]) => [label, (v ?? '').trim()] as const)
    .filter(([, v]) => v)
    .map(([label, v]) => `${label}: ${v}`);

  return sentence([
    treated && risks.length ? `risks noted: ${andList(risks)}` : '',
    labelled.length ? `treatment: ${labelled.join(', ')}` : '',
    resp ? `response to treatment: ${resp.toLowerCase()}` : '',
    wb ? `weight-bearing: ${wb}` : '',
    romLimit ? `ROM limit: ${romLimit}` : '',
    ...more,
    restrictions ? `restrictions: ${restrictions}` : '',
  ]);
}
