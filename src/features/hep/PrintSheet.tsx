// A paper copy of the program for the patient: the clinic, the link, the PIN (only when it was just created or reset, the
// one moment it is known), and the exercises section by section with a picture, the steps and the dose. Rendered off
// screen and sent to the printer; nothing is stored. Uses the browser's print dialog (Save as PDF works too).
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useClinic } from '@/app/clinicContext';
import type { HepItemInput } from '@/services/hepService';
import { loadProgramPrintAssets, ProgramPrintBody, type ProgramPrintAssets } from './ProgramPrintBody';

export interface PrintSheetProps {
  open: boolean;
  onClose: () => void;
  clinicName: string;
  /** Optional: omitted for standalone template / exercise handouts. */
  patientName?: string | null;
  programTitle: string;
  /** Optional: omitted for standalone handouts without a patient portal link or QR code. */
  link?: string | null;
  /** Shown only when given. */
  pin?: string | null;
  items: HepItemInput[];
}

const PRINT_CSS = '.hep-print{display:none}@media print{@page{margin:0}body>*:not(.hep-print){display:none!important}.hep-print{display:block!important;color:#000;background:#fff;padding:14mm}.hep-print section{break-inside:avoid}}';

export function PrintSheet({ open, onClose, clinicName, patientName, programTitle, link, pin, items }: PrintSheetProps) {
  const clinic = useClinic();
  const [assets, setAssets] = useState<ProgramPrintAssets>({ pictures: {}, qr: null });

  useEffect(() => {
    if (!open) return;
    let live = true;
    setAssets({ pictures: {}, qr: null });
    const done = () => { if (live) onClose(); };
    (async () => {
      const loaded = await loadProgramPrintAssets(clinic.id, items, link);
      if (!live) return;
      setAssets(loaded);
      // Wait for the pictures to paint before the print dialog opens.
      await new Promise((r) => setTimeout(r, Object.keys(loaded.pictures).length > 0 ? 600 : 50));
      if (!live) return;
      window.addEventListener('afterprint', done, { once: true });
      window.print();
    })();
    return () => { live = false; window.removeEventListener('afterprint', done); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div className="hep-print" aria-hidden="true">
      <style>{PRINT_CSS}</style>
      <ProgramPrintBody clinicName={clinicName} patientName={patientName} programTitle={programTitle} link={link} pin={pin} items={items} pictures={assets.pictures} qr={assets.qr} />
    </div>,
    document.body,
  );
}
