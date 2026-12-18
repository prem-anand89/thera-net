import { pillSmAttention } from '@/components/ui';
import type { AttentionAction, AttentionItem } from './attentionItems';

const ACTION_LABELS: Record<AttentionAction, string> = { upgrade: 'Upgrade', unlinked: 'Show unlinked', colours: 'Fix colours' };

/** One amber box for everything on the Staff tab that needs an admin: a line per item, each with its action pill. */
export function NeedsAttention({
  items,
  upgradeHref,
  onAction,
}: {
  items: AttentionItem[];
  /** The mailto to ask for an upgrade; empty when there is none (the Upgrade pill is then left out). */
  upgradeHref: string;
  onAction: (action: Exclude<AttentionAction, 'upgrade'>) => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className="mb-3 rounded-2xl border border-[var(--amber)] bg-[var(--amber-light)] px-4 py-3 text-sm text-[var(--ink)]" data-testid="needs-attention">
      <p className="mb-1.5 font-display text-sm font-semibold">Needs attention</p>
      <ul className="space-y-1.5">
        {items.map((item) => (
          <li key={item.key} className="flex flex-wrap items-center gap-x-3 gap-y-1.5" data-testid={`attention-${item.key}`}>
            <span className="min-w-0 flex-1">{item.text}</span>
            {item.action === 'upgrade' ? (
              upgradeHref ? (
                <a href={upgradeHref} className={pillSmAttention}>
                  {ACTION_LABELS.upgrade}
                </a>
              ) : null
            ) : item.action ? (
              <button type="button" className={pillSmAttention} onClick={() => onAction(item.action as Exclude<AttentionAction, 'upgrade'>)}>
                {ACTION_LABELS[item.action]}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
