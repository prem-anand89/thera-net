import { normalizePhoneForWaMe } from '@/lib/pdfShare';

/** wa.me link nudging a new member to open their invite email. '' when there is no usable phone. */
export function buildInviteWhatsAppUrl(args: {
  name: string;
  phone: string | null | undefined;
  email: string | null | undefined;
  clinicName: string;
  countryCode: string;
}): string {
  const wa = normalizePhoneForWaMe(args.phone ?? '', args.countryCode);
  if (!wa) return '';
  const first = args.name.trim().split(/\s+/)[0] || 'there';
  const where = args.email?.trim() ? ` at ${args.email.trim()}` : '';
  const text =
    `Hi ${first}, I've added you to ${args.clinicName} on TheraNet. ` +
    `Look for the invite email from TheraNet${where} (check spam too), set a password, and you're in.`;
  return `https://wa.me/${wa}?text=${encodeURIComponent(text)}`;
}
