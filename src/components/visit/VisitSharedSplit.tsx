import { formatAmount } from '@/domain/money';
import { ShareRing } from '@/components/ShareRing';

/** Compact "N% → colleague" line shown under a therapist's name for legacy single-assistant visits. */
export function SharedSplitLine({ pct, name }: { pct: number; name: string }) {
  return (
    <span className="inline-flex max-w-[9rem] items-center gap-1 text-[11px] leading-tight text-[var(--muted)]">
      <ShareRing pct={pct} color="var(--teal)" size={18} />
      <span className="truncate" title={`${pct}% → ${name}`}>
        {pct}% → {name}
      </span>
    </span>
  );
}

/** Assistants' names for the ring: one assistant in full when it fits, else "First L."; several by first name. */
export function assistantNamesShort(names: string[], maxChars = 14): string {
  const first = (n: string) => n.replace(/^dr\.?\s+/i, '').trim().split(/\s+/)[0] ?? n;
  if (names.length === 1) {
    const n = names[0]!.trim();
    if (n.length <= maxChars) return n;
    const parts = n.replace(/^dr\.?\s+/i, '').trim().split(/\s+/);
    return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1]![0]!.toUpperCase()}.` : n;
  }
  return names.map(first).join(', ');
}

/** The ring for a visit whose bill is shared by several therapists (share rows): the rust arc is everything
 *  that goes to someone other than the primary therapist, and hovering shows each therapist's rupee share.
 *  With `onEdit` it is a button that opens the split editor; `edited` marks a split set manually. */
export function SharesRing({
  shares,
  primaryId,
  primaryName,
  onEdit,
  edited,
  services,
}: {
  shares: { therapistId?: string; name: string; amountPaise: number; color?: string }[];
  /** Who the primary is, by id (two therapists can share a display name). Preferred over `primaryName`. */
  primaryId?: string;
  /** Fallback when the caller has no id: matches by name. */
  primaryName?: string;
  onEdit?: () => void;
  edited?: boolean;
  /** The visit's services, to say which assistant did what when the split follows them. */
  services?: { name: string; assistantName: string | null }[];
}) {
  const isPrimary = (s: { therapistId?: string; name: string }) =>
    primaryId !== undefined && s.therapistId !== undefined ? s.therapistId === primaryId : s.name === primaryName;
  const keyOf = (s: { therapistId?: string; name: string }, i: number) => s.therapistId ?? `${s.name}-${i}`;
  const total = shares.reduce((sum, s) => sum + s.amountPaise, 0);
  if (total <= 0) return null;
  const primary = shares.find(isPrimary)?.amountPaise ?? 0;
  const pct = Math.round(((total - primary) / total) * 100);
  const line = shares.map((s) => `${s.name} ${formatAmount(s.amountPaise)}`).join(' · ');
  const tagged = (services ?? [])
    .filter((x) => x.assistantName)
    .map((x) => `${x.assistantName}: ${x.name}`)
    .join('; ');
  const why = edited
    ? 'Set manually (not following services)'
    : tagged
      ? `Split from services — ${tagged}`
      : 'Split from services';
  const title = `${why}\nRevenue share — ${line}${onEdit ? '\nClick to edit.' : ''}`;
  const colleagueShares = shares.filter((s) => !isPrimary(s) && s.amountPaise > 0);
  const others = assistantNamesShort(colleagueShares.map((s) => s.name));
  const label = `Revenue share: ${pct}% to others`;
  const body =
    colleagueShares.length > 1 ? (
      <span className="flex flex-col items-start gap-0.5">
        {colleagueShares.map((s, i) => {
          const sharePct = Math.round((s.amountPaise / total) * 100);
          return (
            <span key={keyOf(s, i)} className="inline-flex items-center gap-1.5">
              <ShareRing pct={sharePct} color={s.color ?? 'var(--teal)'} size={18} />
              <span className="font-num font-medium text-[var(--ink)]">{sharePct}%</span>
              <span className="max-w-[9rem] truncate text-[var(--muted)]">· {assistantNamesShort([s.name])}</span>
            </span>
          );
        })}
      </span>
    ) : (
      <>
        <ShareRing pct={pct} color={colleagueShares[0]?.color ?? 'var(--teal)'} size={18} />
        <span className="font-num font-medium text-[var(--ink)]">{pct}%</span>
        {others && <span className="max-w-[9rem] truncate text-[var(--muted)]">· {others}</span>}
      </>
    );
  const cls = 'inline-flex items-center gap-1.5 py-0.5 text-xs leading-tight text-[var(--ink)]';
  if (onEdit) {
    return (
      <button
        type="button"
        onClick={onEdit}
        className={`${cls} -mx-1 rounded-md px-1 text-left no-underline transition-colors hover:bg-[var(--paper)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1`}
        title={title}
        aria-label={`${label}. Edit split`}
      >
        {body}
      </button>
    );
  }
  return (
    <span className={cls} title={title} aria-label={label}>
      {body}
    </span>
  );
}
