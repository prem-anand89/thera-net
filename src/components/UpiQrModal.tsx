import { useDialogBehavior } from '@/components/dialogBehavior';
import { useEffect, useState } from 'react';
import { useClinic } from '@/app/clinicContext';
import { formatINR } from '@/domain/money';
import type { Paise } from '@/domain/money';
import {
  buildUpiNote,
  buildUpiPayUri,
  clinicCanShowUpiQr,
  clinicUpiPayeeName,
  isValidUpiVpa,
} from '@/domain/upiPay';
import { publicLogoUrl } from '@/lib/supabase';
import { btnSecondary } from '@/components/ui';

export function ShowUpiQrButton({
  amountPaise,
  mrno,
  visitDate,
  patientName,
  className,
}: {
  amountPaise: Paise;
  mrno: string;
  visitDate: string;
  patientName?: string | null;
  className?: string;
}) {
  const clinic = useClinic();
  const [open, setOpen] = useState(false);

  if (!clinicCanShowUpiQr(clinic) || amountPaise <= 0) return null;

  return (
    <>
      <button
        type="button"
        className={
          className ??
          'inline-flex h-8 items-center gap-1.5 text-xs font-medium text-[var(--teal)] hover:underline'
        }
        onClick={() => setOpen(true)}
      >
        <svg
          className="h-3.5 w-3.5 shrink-0"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="3" width="7" height="7" />
          <rect x="14" y="3" width="7" height="7" />
          <rect x="3" y="14" width="7" height="7" />
          <rect x="14" y="14" width="3" height="3" />
          <path d="M14 20h3" />
          <path d="M20 14v6" />
        </svg>
        <span>Show UPI QR</span>
      </button>
      {open && (
        <UpiQrModal
          amountPaise={amountPaise}
          mrno={mrno}
          visitDate={visitDate}
          patientName={patientName}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function UpiQrModal({
  amountPaise,
  mrno,
  visitDate,
  patientName,
  onClose,
}: {
  amountPaise: Paise;
  mrno: string;
  visitDate: string;
  patientName?: string | null;
  onClose: () => void;
}) {
  const clinic = useClinic();
  const vpa = clinic.upiVpa?.trim() ?? '';
  const hasVpa = isValidUpiVpa(vpa);
  const staticUrl = publicLogoUrl(clinic.upiQrPath);
  const dialogRef = useDialogBehavior<HTMLDivElement>(true, onClose);
  const [preferStatic, setPreferStatic] = useState(!hasVpa);
  const showStatic = preferStatic || !hasVpa;
  const note = buildUpiNote({ mrno, visitDate, patientName });
  const payee = clinicUpiPayeeName(clinic);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!hasVpa || showStatic) {
      setQrDataUrl(null);
      setQrError(null);
      return;
    }
    const uri = buildUpiPayUri({ vpa, payeeName: payee, amountPaise, note });
    let cancelled = false;
    // Loaded on demand — most sessions never open this modal, so the QR
    // encoder shouldn't ship in the bundle everyone downloads at boot.
    void import('qrcode')
      .then(({ default: QRCode }) =>
        QRCode.toDataURL(uri, { width: 280, margin: 2, errorCorrectionLevel: 'M' })
      )
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrError('Could not draw the QR code.');
      });
    return () => {
      cancelled = true;
    };
  }, [hasVpa, showStatic, vpa, payee, amountPaise, note]);

  async function copyVpa() {
    if (!vpa) return;
    try {
      await navigator.clipboard.writeText(vpa);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-[var(--ink)]/50 sm:items-center sm:p-4">
      <div
        ref={dialogRef} role="dialog"
        aria-modal="true"
        aria-labelledby="upi-qr-title"
        className="dialog-panel max-sm:max-h-[92dvh] w-full sm:max-w-sm space-y-4 rounded-t-2xl sm:rounded-[10px] bg-[var(--surface)] p-5 max-sm:pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        <h2 id="upi-qr-title" className="font-display text-base font-semibold text-[var(--ink)]">
          Scan to pay
        </h2>
        <p className="font-num text-center text-2xl font-semibold text-[var(--ink)]">{formatINR(amountPaise)}</p>
        <p className="text-center text-sm text-[var(--muted)]">
          {payee}
          {mrno ? ` · ${mrno}` : ''}
        </p>

        <div className="flex justify-center rounded-lg border border-[var(--border)] bg-[var(--paper)] p-4">
          {showStatic && staticUrl ? (
            <img src={staticUrl} alt="Clinic UPI QR code" className="h-56 w-56 object-contain" />
          ) : showStatic ? (
            <p className="py-16 text-sm text-[var(--muted)]">Uploaded QR is unavailable offline.</p>
          ) : qrDataUrl ? (
            <img src={qrDataUrl} alt="UPI payment QR code" className="h-56 w-56" />
          ) : (
            <p className="py-16 text-sm text-[var(--muted)]">{qrError ?? 'Preparing QR…'}</p>
          )}
        </div>

        {showStatic && (
          <p className="text-xs text-[var(--muted)]">
            Ask the patient to enter {formatINR(amountPaise)} in their UPI app. Ref: {note || mrno || '—'}
          </p>
        )}
        {!showStatic && note && (
          <p className="text-xs text-[var(--muted)]">UPI note: {note}</p>
        )}

        {hasVpa && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-num text-[var(--ink)]">{vpa}</span>
            <button type="button" className="font-medium text-[var(--teal)] hover:underline" onClick={() => void copyVpa()}>
              {copied ? 'Copied' : 'Copy UPI ID'}
            </button>
          </div>
        )}

        {hasVpa && staticUrl && (
          <button
            type="button"
            className="text-xs font-medium text-[var(--teal)] hover:underline"
            onClick={() => setPreferStatic((v) => !v)}
          >
            {showStatic ? 'Show amount QR' : 'Show uploaded clinic QR'}
          </button>
        )}

        <div className="flex justify-end">
          <button type="button" className={btnSecondary} onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
