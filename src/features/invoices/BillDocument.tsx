import type { RefObject } from 'react';
import { formatAmount } from '@/domain/money';
import { amountInWords } from '@/domain/amountInWords';
import { formatDateDMY } from '@/domain/fiscalYear';
import {
  isV2Line,
  lineRatePerSessionPaise,
  lineReconciles,
  normalizeAuthorizedCount,
  sessionCountLabel,
  sessionDatesDisplay,
  billMixesPlaces,
  hasCondensedSessionDates,
  linePlaceLabel,
} from '@/domain/invoiceLine';
import type { InvoiceLineItem } from '@/domain/types';
import { publicLogoUrl } from '@/lib/supabase';
import type { BillView } from './billView';
import { BillTerms, BillTotals, DocFieldList, DocSpacer, PrintLetterhead, PrintSignatureFooter } from './printChrome';

/** Page-specific wording, not a general-purpose helper — the "delivered of
 *  … authorised" framing and the two distinct non-reconciling explanations
 *  only make sense on a printed bill, not in InsurerPacketPage's summary
 *  (which uses plain `sessionCountLabel` instead). */
function lineCaption(li: InvoiceLineItem): string | null {
  if (!isV2Line(li) || lineReconciles(li)) return null;
  const authorized = normalizeAuthorizedCount(li.authorizedSessionCount ?? null);
  const billed = li.billedSessionCount ?? li.sessionCount;
  if (authorized != null && billed < authorized) {
    return `Package of ${authorized} sessions charged in full; ${billed} delivered to date.`;
  }
  // Fully billed/delivered but the rate still doesn't multiply out exactly
  // (rounding) — a real, if rarer, way a line can fail to reconcile.
  return 'Amount reflects rounding to the nearest paisa and may not multiply exactly.';
}

/** Sessions-column text — only diverges from the plain "N of M sessions"
 *  label when the row genuinely can't be multiplied back to the amount, so
 *  the reader isn't invited to multiply Rate × the smaller number. */
/** Every date for a short run; a "from – to (N sessions)" range once the
 *  list would otherwise wrap a wall of dates into one cell — the common
 *  case for a 20-30 session post-op package (TKR/THR rehab). */
function sessionDatesCellText(li: InvoiceLineItem): string {
  const display = sessionDatesDisplay(li);
  if (display.mode === 'list') return display.dates.map(formatDateDMY).join(', ');
  return `${formatDateDMY(display.from)} – ${formatDateDMY(display.to)} (${display.count} sessions)`;
}

function sessionsCellText(li: InvoiceLineItem): string {
  if (!lineReconciles(li)) {
    const authorized = normalizeAuthorizedCount(li.authorizedSessionCount ?? null);
    const billed = li.billedSessionCount ?? li.sessionCount;
    if (authorized != null && billed < authorized) {
      return `${billed} delivered of ${authorized} authorised`;
    }
  }
  return sessionCountLabel(li);
}

function LegacyLineItemsTable({
  lineItems,
  hasAdjustments,
  paper,
}: {
  lineItems: InvoiceLineItem[];
  hasAdjustments: boolean;
  paper: 'A4' | 'A5';
}) {
  const isA5 = paper === 'A5';
  return (
    // Fixed columns squeeze/wrap unpredictably below their natural width —
    // scrolling the table on its own axis on a narrow phone keeps every
    // column readable instead of letting service names and rupee figures
    // fight each other for space.
    <div className="mt-3.5 overflow-x-auto print:overflow-visible">
      <table className={`w-full ${isA5 ? 'min-w-full text-xs' : 'min-w-[560px] print:min-w-full text-sm'}`}>
        <thead>
          <tr className={`border-b border-[var(--border)] text-left font-medium text-[var(--muted)] ${isA5 ? 'text-[10px]' : 'text-xs'}`}>
            <th className="py-2">Service</th>
            <th className="py-2">Sessions</th>
            <th className="py-2 text-right">Catalog price</th>
            {hasAdjustments && <th className="py-2 text-right">Adjustment</th>}
            <th className="py-2 pr-3 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {lineItems.map((li, i) => {
            // A fully-billed package ("3 of 3") reads as meaningless on a
            // finalized bill — just say "3 sessions". The fraction still
            // communicates something true for the genuinely rare partial
            // package invoice (fewer session dates than the package size).
            const isPartial = li.sessionDates.length < li.sessionCount;
            return (
              <tr key={i} className="border-b border-[var(--border)] align-top print:break-inside-avoid">
                <td className="py-2 font-medium text-[var(--ink)]">{li.serviceName}</td>
                <td className="py-2 text-[var(--muted)]">
                  {li.sessionCount > 1
                    ? isPartial
                      ? `${li.sessionDates.length} of ${li.sessionCount}`
                      : `${li.sessionCount} sessions`
                    : '1'}
                  <div className="text-xs text-[var(--muted)]">{sessionDatesCellText(li)}</div>
                </td>
                <td className="font-num py-2 text-right whitespace-nowrap">{formatAmount(li.catalogPricePaise)}</td>
                {hasAdjustments && (
                  <td className="font-num py-2 text-right whitespace-nowrap">
                    {li.adjustmentPaise !== 0 ? (
                      <>
                        {formatAmount(li.adjustmentPaise)}
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                )}
                <td className="font-num py-2 pr-3 text-right font-medium whitespace-nowrap">{formatAmount(li.totalPaise)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function LineItemsTable({
  lineItems,
  hasAdjustments,
  paper,
}: {
  lineItems: InvoiceLineItem[];
  hasAdjustments: boolean;
  paper: 'A4' | 'A5';
}) {
  const isA5 = paper === 'A5';
  const longSessionsText = lineItems.some((li) => sessionsCellText(li).length > 12);
  const mixedPlaces = billMixesPlaces(lineItems);
  return (
    <div className="mt-3.5 overflow-x-auto print:overflow-visible">
      <table className={`w-full table-fixed border-collapse ${isA5 ? 'text-[10.5px]' : 'min-w-[680px] text-[12px] print:min-w-full'}`}>
        <thead>
          <tr className={`border-y border-[var(--doc-rule)] bg-[var(--doc-fill)] text-left font-semibold text-[var(--doc-head)] ${isA5 ? 'text-[9.5px]' : 'text-[10.5px]'}`}>
            <th className={`py-1.5 pl-3 pr-2 ${hasAdjustments ? 'w-[26%]' : isA5 ? 'w-[30%]' : 'w-[32%]'}`}>Service</th>
            <th className={`py-1.5 pr-2 ${hasAdjustments ? 'w-[20%]' : isA5 ? 'w-[23%]' : 'w-[26%]'}`}>Dates of service</th>
            <th className={`py-1.5 pr-2 ${longSessionsText ? 'w-[15%]' : isA5 ? 'w-[14%]' : 'w-[11%]'}`}>Sessions</th>
            <th className="py-1.5 pr-3 text-right">Unit Price</th>
            {hasAdjustments && <th className="py-1.5 pr-3 text-right">Adjustment</th>}
            <th className="py-1.5 pr-3 text-right">Amount</th>
          </tr>
        </thead>
        <tbody className="align-top">
          {lineItems.map((li, i) => {
            const caption = lineCaption(li);
            const where = linePlaceLabel(li, mixedPlaces);
            return (
              <tr key={i} className="border-b border-[var(--border)] align-top print:break-inside-avoid">
                <td className="py-2 pl-3 pr-2 font-medium text-[var(--ink)]">
                  {li.serviceName}
                  {where && (
                    <div className={`mt-0.5 font-normal text-[var(--muted)] ${isA5 ? 'text-[9.5px]' : 'text-[10.5px]'}`}>{where}</div>
                  )}
                  {caption && (
                    <div className={`mt-0.5 font-normal text-[var(--muted)] ${isA5 ? 'text-[9.5px]' : 'text-[10.5px]'}`}>{caption}</div>
                  )}
                </td>
                <td className={`py-2 pr-2 text-[var(--muted)] ${isA5 ? 'text-[9.5px]' : 'text-[10.5px]'}`}>{sessionDatesCellText(li)}</td>
                <td className="py-2 pr-2 text-[var(--muted)]">{sessionsCellText(li)}</td>
                <td className="font-num whitespace-nowrap py-2 pr-3 text-right">
                  {formatAmount(lineRatePerSessionPaise(li))}
                </td>
                {hasAdjustments && (
                  <td className="font-num whitespace-nowrap py-2 pr-3 text-right">
                    {li.adjustmentPaise !== 0 ? formatAmount(li.adjustmentPaise) : '—'}
                  </td>
                )}
                <td className="font-num whitespace-nowrap py-2 pr-3 text-right font-medium">{formatAmount(li.totalPaise)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const TITLE: Record<NonNullable<BillView['status']>, string> = {
  void: 'BILL (VOID)',
  superseded: 'BILL (SUPERSEDED)',
  paid: 'BILL CUM RECEIPT',
  partial: 'BILL',
  due: 'BILL',
};
const STATUS: Record<NonNullable<BillView['status']>, { value: string; tone: 'good' | 'due' | 'muted' }> = {
  void: { value: 'VOID', tone: 'due' },
  superseded: { value: 'SUPERSEDED', tone: 'muted' },
  paid: { value: 'PAID', tone: 'good' },
  partial: { value: 'PART PAID', tone: 'due' },
  due: { value: 'PAYMENT DUE', tone: 'due' },
};

/** The bill itself: the same page on the clinic's screen, on paper, in the shared PDF and behind a patient's bill link. */
export function BillDocument({
  view,
  paper,
  contentRef,
  fullPage = false,
}: {
  view: BillView;
  paper: 'A4' | 'A5';
  contentRef?: RefObject<HTMLDivElement>;
  /** Laid out as one full A4 page whatever the screen's width, for `FitPage` to shrink: the same page as the PDF. */
  fullPage?: boolean;
}) {
  const { lines, ledger, status } = view;
  const a5 = paper === 'A5';
  const hasAdjustments = lines.some((li) => li.adjustmentPaise !== 0);
  const isV2 = lines.length > 0 && lines.every(isV2Line);
  return (
    <div
      ref={contentRef}
      className={`doc-paper relative mx-auto flex flex-col bg-[var(--surface)] print:p-0 ${
        fullPage ? 'doc-fixed-page min-h-[1123px] w-[794px] px-[48px] py-[45px] print:w-auto' : 'max-w-3xl min-h-[calc(100vh-80px)] p-4 sm:p-8'
      } ${a5 ? 'print:min-h-[184mm] print:max-w-[128mm]' : 'print:min-h-[262mm] print:max-w-[186mm]'}`}
    >
      {status === 'void' && (
        <div aria-hidden className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center overflow-hidden">
          <span className="-rotate-[24deg] select-none text-[7rem] font-black tracking-widest text-[var(--rust)] opacity-20 print:opacity-25">
            VOID
          </span>
        </div>
      )}
      <PrintLetterhead
        clinic={view.clinic}
        logoUrl={publicLogoUrl(view.logoPath)}
        partnerLogoUrl={publicLogoUrl(view.partnerLogoPath)}
        compact={a5}
        registrationNo={view.registrationNo}
      />
      <DocSpacer />

      <div className="mt-4 text-center">
        <h2 className="font-display text-sm font-bold uppercase tracking-widest text-[var(--doc-head)]">{status ? TITLE[status] : 'BILL'}</h2>
      </div>

      {/* Bill and patient */}
      <section className={`mt-3 grid grid-cols-2 ${a5 ? 'gap-x-4' : 'gap-x-7'}`}>
        <DocFieldList
          compact={a5}
          rows={[
            { label: 'Patient Name', value: view.patient.name, strong: true },
            { label: 'Patient ID', value: view.patient.mrno },
            ...(view.patient.ageSex ? [{ label: 'Age / Gender', value: view.patient.ageSex }] : []),
            ...(view.patient.phone ? [{ label: 'Phone', value: view.patient.phone }] : []),
          ]}
        />
        <DocFieldList
          compact={a5}
          rows={[
            { label: 'Bill No', value: view.invoiceNo },
            { label: 'Billing Date', value: formatDateDMY(view.issuedOn) },
            ...(view.therapists.length > 0
              ? [{ label: view.therapists.length === 1 ? 'Therapist' : 'Therapists', value: view.therapists.join(', ') }]
              : []),
            ...(status ? [{ label: 'Status', ...STATUS[status] }] : []),
          ]}
        />
      </section>

      {/* Clinical details: row by row, only what is filled (old invoices predate the field; bulk-issued invoices
          carry no snapshot by design). Two columns so it stays short. */}
      {(view.clinicalLeft.length > 0 || view.clinicalRight.length > 0) && (
        <section className="mt-2.5 border-t border-[var(--border)] pt-1.5">
          <h3 className="mb-0.5 text-[9.5px] font-semibold uppercase tracking-[0.08em] text-[var(--muted)]">Clinical details</h3>
          <div className={`grid grid-cols-2 ${a5 ? 'gap-x-4' : 'gap-x-7'}`}>
            <DocFieldList compact={a5} rows={view.clinicalLeft} />
            <DocFieldList compact={a5} rows={view.clinicalRight} />
          </div>
        </section>
      )}

      <DocSpacer />

      {isV2 ? (
        <LineItemsTable lineItems={lines} hasAdjustments={hasAdjustments} paper={paper} />
      ) : (
        <LegacyLineItemsTable lineItems={lines} hasAdjustments={hasAdjustments} paper={paper} />
      )}

      {hasCondensedSessionDates(lines) && (
        <p className="mt-1.5 pl-3 text-[10px] italic text-[var(--muted)]">Full session dates are in the session log.</p>
      )}

      <BillTotals
        subtotalPaise={lines.reduce((acc, li) => acc + (li.totalPaise - li.adjustmentPaise), 0)}
        adjustmentPaise={lines.reduce((acc, li) => acc + li.adjustmentPaise, 0)}
        totalPaise={view.totalPaise}
        ledger={ledger}
        asOf={view.asOf}
        compact={a5}
      />

      <DocSpacer />
      <p className="pl-3 text-[11px] text-[var(--muted)]">
        {ledger && ledger.balancePaise === 0 ? 'Received with thanks: ' : 'Amount in words: '}
        {amountInWords(ledger ? (ledger.balancePaise === 0 ? ledger.paidPaise : ledger.grossPaise) : view.totalPaise)}
      </p>

      {/* Terms and signature stay together as one block. They follow the content, with clear space above so the
          footer reads as separate from the bill (the free height goes to the gaps above and to the page's end). */}
      <div className={`${a5 ? 'mt-7' : 'mt-10'} print:break-inside-avoid`} data-pdf-block>
        <PrintSignatureFooter
          signatureUrl={publicLogoUrl(view.signaturePath)}
          signerName={view.signerName}
          signerDetail={view.signerDetail}
          left={
            <>
              <BillTerms clinic={view.clinic} />
              <p>
                {view.invoiceNo} · issued {formatDateDMY(view.issuedOn)}
              </p>
            </>
          }
        />
      </div>
    </div>
  );
}
