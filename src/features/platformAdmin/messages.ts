import { PLAN_TIER_LABELS } from '@/domain/plans';
import { normalizePhoneForWaMe } from '@/lib/pdfShare';
import type { AdminClinic } from '@/services/platformAdminService';
import { clinicStage, nextStep } from './clinicStage';

/** A message ready to send for where the clinic is. The owner reads and can change it in WhatsApp or their mail app before sending. */
export function readyMessage(c: AdminClinic, origin: string, now: number): { subject: string; text: string } {
  const hello = `Hi${c.contactName ? ` ${c.contactName}` : ''}, this is TheraNet.`;
  const bye = 'Reply here if you need help.';
  const say = (subject: string, line: string) => ({ subject, text: `${hello}\n\n${line}\n\n${bye}` });
  const asked = c.requests[0];
  if (asked) return say(`Your TheraNet ${PLAN_TIER_LABELS[asked.tier]} plan`, `You asked for the ${PLAN_TIER_LABELS[asked.tier]} plan for ${c.name}. You can see how to pay here: ${origin}/pay/${asked.id}`);
  const stage = clinicStage(c, now);
  if (stage === 'new' || stage === 'stuck') {
    const step = nextStep(c);
    if (step === 'services') return say('Your next step in TheraNet', `${c.name} is ready. The next step is to add the services you give, in Settings → Services.`);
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
export const emailLink = (email: string | null, subject: string, text: string): string | null =>
  email ? `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}` : null;
