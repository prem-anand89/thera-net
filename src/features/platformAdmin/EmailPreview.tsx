/** The message roughly as it arrives: the logo, the subject as the heading, the words, and why it came. */
export function EmailPreview({ subject, body, footer }: { subject: string; body: string; footer: string }) {
  return (
    <div className="rounded-xl bg-[var(--paper)] p-3">
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--ink)]">
        <img src="/logo-email-card.png" alt="TheraNet" width={148} height={28} />
        <p className="mt-4 text-lg leading-snug font-semibold break-words">{subject}</p>
        <p className="mt-2 leading-relaxed whitespace-pre-wrap break-words">{body}</p>
      </div>
      <p className="mt-2 text-center text-xs text-[var(--muted)]">{footer}</p>
    </div>
  );
}
