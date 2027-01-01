import { formatDateDMY } from '@/domain/fiscalYear';
import { formatAmount } from '@/domain/money';
import { PLAN_TIER_LABELS } from '@/domain/plans';
import { normalizePhoneForWaMe } from '@/lib/pdfShare';
import type { AdminClinic } from '@/services/platformAdminService';
import { clinicStage, nextStep } from './clinicStage';

/** "Hi Asha", or plain "Hi" when the saved name is only a job title. */
export const greet = (name: string | null): string => (name && !/^(therapist|admin|administrator|owner|user|clinic|doctor|physio|physiotherapist)$/i.test(name.trim()) ? `Hi ${name.trim()}` : 'Hi');

/** A message ready to send for where the clinic is. The owner reads and can change it before sending. */
export function readyMessage(c: AdminClinic, origin: string, now: number, renewalPaise: number | null = null, payLink: string | null = null): { subject: string; text: string } {
  const hello = `${greet(c.contactName)}, this is TheraNet.`;
  const bye = 'Reply here if you need help.';
  const say = (subject: string, line: string) => ({ subject, text: `${hello}\n\n${line}\n\n${bye}` });
  const asked = c.requests[0];
  if (asked) return say(`Your TheraNet ${PLAN_TIER_LABELS[asked.tier]} plan`, `You asked for the ${PLAN_TIER_LABELS[asked.tier]} plan for ${c.name}. You can see how to pay here: ${origin}/pay/${asked.id}`);
  if (c.mark === 'normal' && c.tier !== 'lite' && c.paidUntil && c.daysLeft !== null && c.daysLeft <= 7) {
    const plan = PLAN_TIER_LABELS[c.tier];
    return say(`Your TheraNet ${plan} plan`, `The ${plan} plan for ${c.name} ${c.daysLeft < 0 ? 'ended' : 'is paid until'} ${formatDateDMY(c.paidUntil)}.${renewalPaise === 0 ? ' Your credit covers the renewal. Shall I renew it?' : `${renewalPaise ? ` The renewal is ${formatAmount(renewalPaise)}.` : ''} ${payLink && renewalPaise ? `You can pay here: ${origin}/pay/${payLink}` : 'Shall I send you the payment details?'}`}`);
  }
  const stage = clinicStage(c, now);
  if (stage === 'new' || stage === 'stuck') {
    const step = nextStep(c);
    if (step === 'services') return say('Your next step in TheraNet', `${c.name} is ready. The next step is to add the services you give, in Clinic settings, under Services & treatments.`);
    if (step === 'patient') return say('Your next step in TheraNet', `${c.name} is ready. The next step is to add your first patient: press + and choose the patient, or add a new one there.`);
    return say('Your next step in TheraNet', `${c.name} has its first patient. The next step is to log a visit: press + and pick the patient and the service.`);
  }
  if (stage === 'quiet') return say('How is TheraNet working for you?', `We noticed ${c.name} hasn’t logged a visit for a while. Is something not working the way you need?`);
  return say(`TheraNet and ${c.name}`, `How is TheraNet working for ${c.name}?`);
}

export const whatsAppLink = (c: Pick<AdminClinic, 'phone' | 'countryCode'>, text: string): string | null => {
  const digits = c.phone ? normalizePhoneForWaMe(c.phone, c.countryCode ?? undefined) : '';
  return digits ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}` : null;
};
