/**
 * Beside an empty signature line, on screen only: why the line is blank and who can fix it. Never on paper or in a PDF,
 * where a blank line is simply there to be signed by hand.
 */
export function NoSignatureHint({ name }: { name?: string | null }) {
  return (
    <p data-testid="no-signature-hint" className="mx-auto mb-1 max-w-44 text-caption text-[var(--amber-strong)] print:hidden">
      No signature on file. {name ? `${name} can` : 'The therapist can'} add one in My account.
    </p>
  );
}
