/** Numbered steps, for a guide or a how-to window. */
export function Steps({ items }: { items: string[] }) {
  return (
    <ol className="space-y-3">
      {items.map((text, i) => (
        <li key={text} className="flex items-start gap-3 text-sm text-[var(--ink)]">
          <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--teal-light)] text-xs font-semibold text-[var(--teal-strong)]">
            {i + 1}
          </span>
          <span className="min-w-0 pt-0.5">{text}</span>
        </li>
      ))}
    </ol>
  );
}
