import { chipSelect, chipSelectChevron } from '@/components/ui';

/** Whose appointments, visits and follow-ups the lists below show: everyone's, only the viewer's own, or one therapist's. */
export type WorkspaceFilterValue = 'all' | 'mine' | (string & {});

/**
 * One list in place of All | Mine beside a therapist list. It sits at the foot of the header card, right above the lists
 * it changes; the figures in that card stay as they are.
 */
export function WorkspaceFilter({
  value,
  onChange,
  offerMine,
  therapists,
}: {
  value: WorkspaceFilterValue;
  onChange: (next: WorkspaceFilterValue) => void;
  /** Only for someone with a therapist record of their own. */
  offerMine: boolean;
  /** The other therapists who can be picked. */
  therapists: readonly { id: string; name: string }[];
}) {
  return (
    <select
      aria-label="Show appointments and visits of"
      className={`${chipSelect} max-w-[11rem] truncate max-sm:!min-h-8 ${value === 'all' ? '' : '!border-[var(--teal)] !bg-[var(--teal-light)] !text-[var(--teal-strong)]'}`}
      style={chipSelectChevron}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="all">All therapists</option>
      {offerMine && <option value="mine">Only mine</option>}
      {therapists.map((t) => (
        <option key={t.id} value={t.id}>
          {t.name}
        </option>
      ))}
    </select>
  );
}
