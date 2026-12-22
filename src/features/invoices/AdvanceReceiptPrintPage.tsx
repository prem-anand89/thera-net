import { useEffect, useMemo } from 'react';
import { Link, useParams, useSearch } from '@tanstack/react-router';
import type { PatientProfileBackTarget } from '@/app/router';
import { useLiveQuery } from 'dexie-react-hooks';
import { repos, advanceService } from '@/services';
import { useClinic } from '@/app/clinicContext';
import { formatAmount } from '@/domain/money';
import { amountInWords } from '@/domain/amountInWords';
import { formatDateDMY } from '@/domain/fiscalYear';
import { publicLogoUrl } from '@/lib/supabase';
import { btnPrimary, btnSecondary } from '@/components/ui';
import { PRINT_BACK_TOUCH, PRINT_EARLY_RETURN_SAFE, PRINT_TOOLBAR_SAFE } from '@/lib/safeArea';
import { PrintLetterhead, PrintSignatureFooter } from './printChrome';
import { printedRegistrationNo } from '@/domain/documentIdentity';
import { advanceReceiptLabel } from '@/domain/advanceReceipt';
import { paymentMethodLabel } from '@/domain/paymentMethods';
import { advancesForDepartment } from '@/domain/departmentMoney';
import { clinicDepartments, DEPARTMENT_LABELS, type Department } from '@/domain/departments';

export function AdvanceReceiptPrintPage() {
  const clinic = useClinic();
  const hasMultipleDepts = clinicDepartments(clinic).length > 1;
  const { patientId, advanceId } = useParams({ strict: false }) as {
    patientId: string;
    advanceId: string;
  };
  const { from: backTo } = useSearch({ strict: false }) as { from?: PatientProfileBackTarget };
  const advance = useLiveQuery(() => repos.patientAdvances.get(advanceId), [advanceId]);
  const patient = useLiveQuery(() => repos.patients.get(patientId), [patientId]);
  const openAdvances = useLiveQuery(
    () => advanceService.openAdvancesWithBalance(clinic.id, patientId),
    [clinic.id, patientId]
  );
  const advDept: Department =
    advance?.department === 'home' || advance?.department === 'ward' ? advance.department : 'clinic';
  const deptAdvances = advancesForDepartment(advDept, openAdvances ?? []);
  const advanceBalancePaise = deptAdvances.reduce((sum, a) => sum + a.remainingPaise, 0);

  const logoUrl = useMemo(() => publicLogoUrl(clinic.logoPath), [clinic.logoPath]);
  const partnerLogoUrl = useMemo(
    () => publicLogoUrl(clinic.partnerHospitalLogoPath),
    [clinic.partnerHospitalLogoPath]
  );
  const signatureUrl = useMemo(() => publicLogoUrl(clinic.signaturePath), [clinic.signaturePath]);

  useEffect(() => {
    if (!advance || !patient) return;
    const previousTitle = document.title;
    document.title = `Advance receipt - ${patient.name}`;
    return () => {
      document.title = previousTitle;
    };
  }, [advance, patient]);

  if (advance === undefined || patient === undefined) {
    return <div className={`${PRINT_EARLY_RETURN_SAFE} text-sm text-[var(--muted)]`}>Loading…</div>;
  }
  if (!advance || !patient) {
    return (
      <div className={`${PRINT_EARLY_RETURN_SAFE} text-sm text-[var(--muted)]`}>Advance not found (or not yet synced).</div>
    );
  }

  // D4: no gap-free numbered series for advances yet — identified by date +
  // a short slice of the id, same as any other non-invoice record.
  const receiptLabel = advanceReceiptLabel(advance);

  return (
    <div className="min-h-screen bg-[var(--paper)] print:bg-[var(--surface)]">
      <style>{`@page { size: A5; margin: 10mm; }`}</style>

      <div className={`no-print mx-auto flex max-w-3xl flex-wrap items-center gap-2 ${PRINT_TOOLBAR_SAFE}`}>
        <Link
          to="/patients/$patientId"
          params={{ patientId }}
          search={backTo ? { from: backTo } : undefined}
          className={`${btnSecondary} ${PRINT_BACK_TOUCH}`}
        >
          ← Back
        </Link>
        <button type="button" className={`ml-auto ${btnPrimary}`} onClick={() => window.print()}>
          Print / Save PDF
        </button>
      </div>

      <div className="mx-auto max-w-3xl bg-[var(--surface)] p-4 sm:p-8 print:max-w-[128mm] print:p-0">
        <PrintLetterhead
          clinic={clinic}
          logoUrl={logoUrl}
          partnerLogoUrl={partnerLogoUrl}
          compact
          registrationNo={printedRegistrationNo(clinic, null).letterhead}
        />

        <section className="mt-4 flex flex-wrap justify-between gap-x-4 gap-y-2 text-sm">
          <div>
            <p className="font-display font-semibold text-[var(--ink)]">{patient.name}</p>
            <p className="text-[var(--muted)]">Patient ID: {patient.mrno}</p>
            {hasMultipleDepts && (
              <p className="text-[var(--muted)]">Place: {DEPARTMENT_LABELS[advDept]}</p>
            )}
          </div>
          <div className="text-right">
            <p className="text-lg font-bold text-[var(--ink)]">ADVANCE RECEIPT</p>
            <p className="text-[var(--ink)]">{receiptLabel}</p>
            <p className="text-[var(--muted)]">{formatDateDMY(advance.receivedDate)}</p>
          </div>
        </section>

        <div className="mt-6 rounded-md border border-[var(--border)] p-4">
          <p className="font-num text-2xl font-bold text-[var(--ink)]">
            {formatAmount(advance.amountPaise)}
          </p>
          <p className="mt-1 text-sm text-[var(--muted)]">{amountInWords(advance.amountPaise)}</p>
          <p className="mt-3 text-sm text-[var(--ink)]">
            Received via {paymentMethodLabel(advance.method, clinic)}
          </p>
          {advance.notes && <p className="mt-1 text-sm text-[var(--muted)]">{advance.notes}</p>}
        </div>

        {advanceBalancePaise > 0 && (
          <p className="mt-6 text-sm font-medium text-[var(--ink)]">
            Total Advance Balance Available: <span className="font-semibold">{formatAmount(advanceBalancePaise)}</span>
          </p>
        )}

        <p className={`${advanceBalancePaise > 0 ? 'mt-1' : 'mt-4'} text-sm text-[var(--muted)]`}>
          Adjustable against future treatment. This is not a bill for services rendered — a dated,
          itemised invoice is issued separately as sessions are delivered.
        </p>

        <PrintSignatureFooter
          signatureUrl={signatureUrl}
          signerName={clinic.signatoryName}
          left={
            <p>
              {receiptLabel} · issued {formatDateDMY(advance.receivedDate)}
            </p>
          }
        />
      </div>
    </div>
  );
}
