import { feedbackService } from '@/services';
import { notify } from '@/lib/notify';
import { toFriendlyMessage } from '@/lib/errors';
import type { VisitCardData } from '@/components/visit/types';

/** The three feedback buttons on a visit row (Ledger and Workspace). A failure is always shown: a button that fails
 *  silently looks broken. */
export function feedbackRowActions(
  clinic: { id: string; name: string },
  requestByVisitId: Map<string, Parameters<typeof feedbackService.resend>[0]>
) {
  const show = (e: unknown) => notify.error(toFriendlyMessage(e));
  return {
    onAskForFeedback: (row: VisitCardData) => {
      void feedbackService.askForFeedback(row.visitId, row.patientName, row.patientPhone ?? null, clinic.name).catch(show);
    },
    onResendFeedback: (row: VisitCardData) => {
      const request = requestByVisitId.get(row.visitId);
      if (!request?.token) return;
      void feedbackService.resend(request, row.patientName, row.patientPhone ?? null, clinic.name).catch(show);
    },
    onAskForGoogleReview: (row: VisitCardData) => {
      if (!row.googleReviewUrl) return;
      void feedbackService
        .askForGoogleReview(clinic.id, row.patientName, row.patientPhone ?? null, clinic.name, row.googleReviewUrl)
        .catch(show);
    },
  };
}
