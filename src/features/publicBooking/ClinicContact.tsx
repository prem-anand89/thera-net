import { IconPhone } from '@/components/StatIcons';
import { buildWhatsAppSendUrl, telHref } from '@/lib/pdfShare';

/** The clinic's number as saved in Settings; where two are typed ("040 1234 / 98765 43210") the first. */
function firstNumber(phone: string | null | undefined): string {
  return (phone ?? '').split(/[,/;]/)[0].trim();
}

/** An Indian landline can't receive WhatsApp; numbers elsewhere can't be told apart, so they get both buttons. */
function maybeMobile(phone: string): boolean {
  const digits = phone.replace(/\D/g, '');
  const indian = phone.trim().startsWith('+91') || !phone.trim().startsWith('+');
  return !indian || /^[6-9]\d{9}$/.test(digits.replace(/^(91|0)(?=\d{10}$)/, ''));
}

/** Call and WhatsApp the clinic, for a patient who can't wait or whose clinic doesn't take online bookings. */
export function ClinicContact({ phone, clinicName, message }: { phone: string | null | undefined; clinicName: string; message: string }) {
  const number = firstNumber(phone);
  if (!number) return null;
  const button =
    'flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold hover:bg-slate-50 transition-colors';
  return (
    <div className="w-full">
      <div className="flex gap-2">
        <a href={telHref(number)} aria-label={`Call ${clinicName}`} className={`${button} text-[var(--teal-strong)]`}>
          <IconPhone className="h-4 w-4" />
          Call
        </a>
        {maybeMobile(number) && (
          <a href={buildWhatsAppSendUrl(message, number)} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${clinicName}`} className={`${button} text-[var(--moss)]`}>
            WhatsApp
          </a>
        )}
      </div>
      <p className="mt-1.5 text-center font-num text-xs tabular-nums text-[var(--muted)]">{number}</p>
    </div>
  );
}
