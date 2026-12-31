import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { EditPatientModal } from '@/features/patients/EditPatientModal';
import { openPatientWhatsAppChat } from '@/lib/pdfShare';
import { notify } from '@/lib/notify';
import { billLinkMessage, billLinkService } from '@/services/billLinkService';
import type { Bill } from './useBill';

type Link = { token: string; expiresAt: string };

/**
 * "Send on WhatsApp": opens the patient's own chat with a private link to the bill (a file can't be put into a chosen
 * chat). `prepare` makes the link as soon as the bill is ready, so the tap opens WhatsApp at once: a browser may refuse a
 * window that opens only after waiting for the server. With no number on file the patient's details open to add one.
 */
export function useSendBill(bill: Bill, { prepare = false }: { prepare?: boolean } = {}) {
  const { invoice, view, ready, shareSummary, patientPhone, patient } = bill;
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [addingPhone, setAddingPhone] = useState(false);
  const canSend = ready && invoice !== undefined && view !== null && !bill.isVoid && !bill.supersededBy;
  // The link shows a copy of the bill, so it is only good for exactly what was copied.
  const key = canSend ? JSON.stringify(view) : null;
  const made = useRef<{ key: string; link: Promise<Link>; done?: Link } | null>(null);

  const makeLink = useCallback(() => {
    if (!invoice || !view || key === null) return Promise.reject(new Error('Could not send the bill. Try again.'));
    if (made.current?.key === key) return made.current.link;
    // One at a time: the bill's link keeps what was saved last, which must be the newest copy.
    const before = made.current?.link;
    const create = () => billLinkService.create(invoice.id, view);
    const entry: { key: string; link: Promise<Link>; done?: Link } = { key, link: before ? before.then(create, create) : create() };
    entry.link.then(
      (link) => {
        entry.done = link;
      },
      () => {
        // Not kept, so the next tap asks again.
        if (made.current === entry) made.current = null;
      }
    );
    made.current = entry;
    return entry.link;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is the bill's whole content
  }, [key]);

  const hasPhone = Boolean(patientPhone);
  useEffect(() => {
    // A link that can't be made now says so on the tap, not before anyone asked.
    if (prepare && hasPhone && key !== null) makeLink().catch(() => undefined);
  }, [prepare, hasPhone, key, makeLink]);

  const open = (link: Link) => {
    openPatientWhatsAppChat(billLinkMessage(shareSummary, link.token, link.expiresAt), patientPhone);
    setSent(true);
  };

  const send = async () => {
    if (sending || !canSend) return;
    if (!patientPhone) {
      if (patient) setAddingPhone(true);
      else notify.error('Patient has no phone number on file');
      return;
    }
    const known = made.current?.key === key ? made.current.done : undefined;
    // Straight from the tap, with nothing awaited, while the browser still allows a new window.
    if (known && prepare) {
      open(known);
      return;
    }
    // On the bill page each send refreshes the link's 30 days.
    if (!prepare && made.current?.done) made.current = null;
    setSending(true);
    try {
      open(await makeLink());
    } catch (e) {
      notify.error(e instanceof Error ? e.message : 'Could not send the bill. Try again.');
    }
    setSending(false);
  };

  const phoneSheet: ReactNode =
    addingPhone && patient ? (
      <EditPatientModal patient={patient} open onClose={() => setAddingPhone(false)} onSave={() => setAddingPhone(false)} />
    ) : null;

  return { canSend, sending, sent, send, phoneSheet, hasPhone };
}
