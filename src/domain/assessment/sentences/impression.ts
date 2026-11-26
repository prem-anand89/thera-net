import type { AssessmentPayloadV14, TemplateIdV14 } from '../payload';
import { sentence } from './secondary';

export const TEMPLATE_LABEL: Readonly<Record<TemplateIdV14, string>> = {
  'postop-tkr': 'Post-op Total Knee Replacement (TKR)',
  'postop-acl': 'Post-op ACL Reconstruction',
  'postop-thr': 'Post-op Total Hip Replacement (THR)',
  'postop-rc': 'Post-op Rotator Cuff Repair',
  'postop-labral': 'Post-op Bankart / SLAP Repair',
  'postop-lumbar': 'Post-op Lumbar Discectomy / Microdiscectomy',
  'postop-achilles': 'Post-op Achilles Tendon Repair',
};

export function impressionSentence(p: AssessmentPayloadV14, mode: 'fold' | 'print'): string {
  const full = mode === 'print';
  const imp = p.impression;
  const dx = (imp?.workingDiagnosis ?? '').trim();
  const tplLabel = p.template?.id ? TEMPLATE_LABEL[p.template.id] : '';
  const irr = imp?.irritability ?? '';
  const prog = imp?.prognosis ?? '';
  const prec = (imp?.precautions ?? '').trim();
  const reasoning = full ? (imp?.reasoning ?? '').trim() : '';

  return sentence([
    dx ? `working diagnosis: ${!full && dx.length > 90 ? `${dx.slice(0, 90)}…` : dx}` : '',
    !full && tplLabel ? `condition template: ${tplLabel}` : '',
    irr ? `irritability ${irr.toLowerCase()}` : '',
    prog ? `prognosis ${prog.toLowerCase()}` : '',
    prec ? `precautions: ${prec}` : '',
    reasoning ? `reasoning: ${reasoning}` : '',
  ]);
}
