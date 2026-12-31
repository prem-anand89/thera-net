// /b/$token: a patient's own bill, from the link the clinic sent on WhatsApp. No login: the link is the key.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useParams } from '@tanstack/react-router';
import { btnPrimary, btnSecondary, ErrorNote } from '@/components/ui';
import { formatDateDMY } from '@/domain/fiscalYear';
import { toLocalDateStr } from '@/domain/schedule';
import { downloadFile, renderElementToPdf, telHref } from '@/lib/pdfShare';
import { BillDocument } from '@/features/invoices/BillDocument';
import { FitPage } from './FitPage';
import { billLinkService, type SharedBill } from '@/services/billLinkService';

export function SharedBillPage() {
  const { token } = useParams({ strict: false }) as { token: string };
  const [shared, setShared] = useState<SharedBill | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  // This page must never be indexed.
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);

  const load = useCallback(() => {
    let live = true;
    setFailed(false);
    billLinkService
      .open(token)
      .then((s) => live && setShared(s))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [token]);
  useEffect(load, [load]);

  const save = async (bill: Extract<SharedBill, { state: 'open' }>['bill']) => {
    if (saving || !contentRef.current) return;
    setSaving(true);
    setSaveFailed(false);
    try {
      downloadFile(await renderElementToPdf(contentRef.current, `${bill.invoiceNo.replace(/\//g, '-')}.pdf`, 'A4'));
    } catch (e) {
      console.warn('Could not save the bill as a PDF:', e);
      setSaveFailed(true);
    }
    setSaving(false);
  };

  if (shared?.state === 'open') {
    return (
      <div className="min-h-screen bg-[var(--paper)] print:bg-[var(--surface)]">
        <style>{'@page { size: A4; margin: 12mm; }'}</style>
        <div className="no-print mx-auto flex max-w-[794px] flex-wrap items-center gap-x-4 gap-y-2 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <p className="min-w-0 flex-1 basis-48 text-sm text-[var(--muted)]">
            Your bill from {shared.bill.clinic.name}. This link works until {formatDateDMY(toLocalDateStr(new Date(shared.expiresAt)))}, so save the bill to keep it.
          </p>
          <button type="button" className={btnPrimary} disabled={saving} onClick={() => void save(shared.bill)}>
            {saving ? 'Saving…' : 'Save PDF'}
          </button>
          {saveFailed && (
            <div className="w-full">
              <ErrorNote message="The PDF could not be saved. Refresh the page and try again." />
            </div>
          )}
        </div>
        <FitPage>
          <BillDocument view={shared.bill} paper="A4" contentRef={contentRef} fullPage />
        </FitPage>
      </div>
    );
  }

  return (
    <main className="mx-auto min-h-screen max-w-sm px-4 pt-[max(2.5rem,env(safe-area-inset-top))]">
      {failed ? (
        <Message title="Couldn’t open the bill">
          <p>Check your connection and try again.</p>
          <button type="button" className={btnPrimary} onClick={load}>
            Try again
          </button>
        </Message>
      ) : !shared ? (
        <p role="status" className="py-10 text-center text-sm text-[var(--muted)]">
          Opening your bill…
        </p>
      ) : shared.state === 'withdrawn' ? (
        <Message title="This bill has changed">
          <p>{shared.clinicName} has cancelled or replaced this bill. Please ask the clinic for the current one.</p>
          {shared.clinicPhone && (
            <a href={telHref(shared.clinicPhone)} className={`${btnSecondary} inline-flex items-center`}>
              Call {shared.clinicPhone}
            </a>
          )}
        </Message>
      ) : (
        <Message title="This link has ended">
          <p>Please ask your clinic to send the bill again.</p>
        </Message>
      )}
    </main>
  );
}

function Message({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 text-sm text-[var(--ink)]">
      <h1 className="font-display text-lg font-semibold">{title}</h1>
      {children}
    </section>
  );
}
