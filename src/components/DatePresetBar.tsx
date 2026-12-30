import { IconCalendar } from '@/components/NavIcons';
import { TabStrip, tapBand5 } from '@/components/ui';

export type DatePreset = 'today' | 'yesterday' | 'week' | 'month' | 'lastMonth' | 'all' | 'custom';

export const DATE_PRESETS: readonly { key: DatePreset; label: string; shortLabel?: string }[] = [
  { key: 'week', label: 'Week' },
  { key: 'month', label: 'Month' },
  { key: 'lastMonth', label: 'Last Month', shortLabel: 'Last mo' },
  { key: 'all', label: 'All' },
  { key: 'custom', label: 'Custom' },
] as const;

export const DAYBOOK_DATE_PRESETS: readonly { key: DatePreset; label: string; shortLabel?: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday', shortLabel: "Y'day" },
  { key: 'week', label: 'Week' },
  { key: 'month', label: 'Month' },
  { key: 'lastMonth', label: 'Last Month', shortLabel: 'Last mo' },
  { key: 'custom', label: 'Custom' },
] as const;

export interface DatePresetBarProps {
  value: DatePreset;
  onChange: (preset: DatePreset) => void;
  presets?: readonly { key: DatePreset; label: string; shortLabel?: string }[];
}

export function DatePresetBar({
  value,
  onChange,
  presets = DATE_PRESETS,
}: DatePresetBarProps) {
  return (
    <TabStrip look="rounded-lg bg-[var(--paper)]" role="group" aria-label="Date range">
      {presets.map((p) => (
        <button
          key={p.key}
          type="button"
          aria-label={p.key === 'custom' ? p.label : p.shortLabel ? p.label : undefined}
          title={p.key === 'custom' ? 'Custom date range' : undefined}
          aria-pressed={value === p.key}
          className={`${tapBand5} shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium sm:px-2.5 ${
            value === p.key
              ? 'bg-[var(--teal)] text-white'
              : 'text-[var(--muted)] hover:bg-[var(--surface)]'
          }`}
          onClick={() => onChange(p.key)}
        >
          {p.key === 'custom' ? (
            <span className="flex items-center justify-center">
              <IconCalendar className="h-4 w-4" />
            </span>
          ) : p.shortLabel ? (
            <>
              <span className="sm:hidden">{p.shortLabel}</span>
              <span className="hidden sm:inline">{p.label}</span>
            </>
          ) : (
            p.label
          )}
        </button>
      ))}
    </TabStrip>
  );
}
