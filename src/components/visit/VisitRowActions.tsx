import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useClinic } from '@/app/clinicContext';
import { clinicCanShowUpiQr, clinicUpiPayeeName, buildUpiPayUri } from '@/domain/upiPay';
import { formatAmount } from '@/domain/money';
import { formatDateDM } from '@/domain/fiscalYear';
import { canGiveBill, paymentActions } from '@/domain/paymentState';
import { openPatientWhatsAppChat } from '@/lib/pdfShare';
import { feedbackService } from '@/services';
import { PaymentsSheet } from '@/components/PaymentsSheet';
import { usePermissions } from '@/app/usePermissions';
import { KebabMenu, menuItem, menuItemDestructive } from '@/components/ui';
import type { VisitCardData } from './types';
import { isFullyPartnerCollected } from '@/domain/paymentMethods';
import { FollowUpDialog } from '@/features/followUp/FollowUpDialog';

/** Row actions kebab — Repeat / Issue invoice / Edit visit / Split /
 *  Delete. Note lives on the status cell as + Note so it is not listed
 *  twice. Issue invoice moved in here (Billing & Notes Rebuild Phase 1,
 *  1.2) so the status cell/card can promote its one primary action
 *  (Collect) without a second competing button in the row. */
export function RowActionsMenu({
  data,
  onEdit,
  onSplit,
  onDelete,
  onInvoice,
  canInvoice,
  canCollect = canInvoice,
}: {
  data: VisitCardData;
  onEdit?: () => void;
  onSplit?: () => void;
  onDelete: () => void;
  onInvoice?: () => void;
  canInvoice?: boolean;
  /** Recording / chasing a payment; defaults to `canInvoice`. */
  canCollect?: boolean;
}) {
  const clinic = useClinic();
  const isInpatient = Boolean(data.inpatientBilling);
  const canIssueInvoice =
    !isInpatient &&
    Boolean(canInvoice) &&
    Boolean(onInvoice) &&
    canGiveBill(data.paymentState, data.invoiceId) &&
    // The partner billed the patient; an invoice from the clinic would be a second bill.
    !isFullyPartnerCollected(data.billPaise, data.partnerCollectedPaise);
  const showReminder = !isInpatient && Boolean(canCollect) && paymentActions(data.paymentState).includes('take_payment');
  // Direct ask, independent of the feedback flow's own nudge
  // (`VisitFeedbackLink`'s "⭐ Google review", which only shows after a
  // 5* response) — this one is for staff who already know the patient is
  // happy and don't want to wait for them to fill in internal feedback
  // first. Same `data.googleReviewUrl` field that nudge already uses, just
  // without its `request.googleReviewEligible` rating gate.
  const canAskGoogleReview = Boolean(data.googleReviewUrl);

  const [followUpOpen, setFollowUpOpen] = useState(false);
  const { canChangePayments } = usePermissions();
  const [paymentsOpen, setPaymentsOpen] = useState(false);
  // Anyone in the clinic can set a follow-up (it never touches billing), so the menu is never empty.

  const handleAskGoogleReview = () => {
    void feedbackService.askForGoogleReview(
      clinic.id,
      data.patientName,
      data.patientPhone ?? null,
      clinic.name,
      data.googleReviewUrl!
    );
  };

  const handleSendReminder = () => {
    const remainingPaise = data.billPaise - data.collectedPaise;
    const upiPayUri = clinicCanShowUpiQr(clinic)
      ? buildUpiPayUri({
        vpa: clinic.upiVpa ?? '',
        payeeName: clinicUpiPayeeName(clinic),
        amountPaise: remainingPaise,
        note: data.patientName,
      })
      : null;

    let text = `Hi ${data.patientName},\n\nThis is a reminder from ${clinic.name} regarding your pending bill for your visit on ${formatDateDM(data.visitDate)} of ${formatAmount(remainingPaise)}.`;

    if (upiPayUri) {
      text += `\n\nYou can pay directly via UPI using this link:\n${upiPayUri}`;
    }

    openPatientWhatsAppChat(text, data.patientPhone);
  };

  return (
    <>
      <KebabMenu>
        {(close) => (
          <>
            {data.canRepeat && (
              <Link
                to="/visits/new"
                search={{ repeatVisitId: data.visitId }}
                className={menuItem}
                onClick={close}
              >
                Repeat
              </Link>
            )}
            {canIssueInvoice && (
              <button
                type="button"
                className={menuItem}
                onClick={() => {
                  close();
                  onInvoice!();
                }}
              >
                Give bill
              </button>
            )}
            {!isInpatient && canChangePayments && data.billPaise > 0 && (
              <button
                type="button"
                className={menuItem}
                onClick={() => {
                  close();
                  setPaymentsOpen(true);
                }}
              >
                Payments and refunds
              </button>
            )}
            {showReminder && (
              <button
                type="button"
                className={menuItem}
                onClick={() => {
                  close();
                  handleSendReminder();
                }}
              >
                Send WhatsApp reminder
              </button>
            )}
            {canAskGoogleReview && (
              <button
                type="button"
                className={menuItem}
                onClick={() => {
                  close();
                  handleAskGoogleReview();
                }}
              >
                Ask for Google review
              </button>
            )}
            <button
              type="button"
              className={menuItem}
              onClick={() => {
                close();
                setFollowUpOpen(true);
              }}
            >
              Set follow-up
            </button>
            {data.canEdit && onEdit && (
              <button
                type="button"
                className={menuItem}
                onClick={() => {
                  close();
                  onEdit();
                }}
              >
                Edit visit
              </button>
            )}
            {data.canSplit && onSplit && (
              <button
                type="button"
                className={menuItem}
                onClick={() => {
                  close();
                  onSplit();
                }}
              >
                {data.hasSplit ? 'Edit split' : 'Split revenue'}
              </button>
            )}
            {data.canDelete && (
              <button
                type="button"
                className={menuItemDestructive}
                onClick={() => {
                  close();
                  onDelete();
                }}
              >
                {data.removeAsMistakenLog ? 'Remove mistaken log' : 'Delete'}
              </button>
            )}
          </>
        )}
      </KebabMenu>
      <FollowUpDialog open={followUpOpen} patientId={data.patientId} onClose={() => setFollowUpOpen(false)} />
      {paymentsOpen && <PaymentsSheet of={{ visitId: data.visitId }} patientName={data.patientName} onClose={() => setPaymentsOpen(false)} />}
    </>
  );
}
