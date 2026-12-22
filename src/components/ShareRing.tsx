import { isHexColor, isReadableColor } from '@/components/schedule/scheduleColors';

const RADIUS = 9;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export interface ShareRingProps {
  /** Percentage of the ring to fill (0–100; 100 = full ring for "did this service"). */
  pct: number;
  /** Colleague's assigned hex color (`therapistColor(id, color)`). Falls back to `var(--teal)` if invalid/unreadable. */
  color: string;
  size?: 18 | 22;
  /** Optional accessible label; omitted by default (`aria-hidden`) when words beside the ring carry the meaning. */
  label?: string;
}

/** A colour safe to paint with: the given hex when valid and readable, else the teal token. */
export function safeRingColor(color: string | undefined | null): string {
  return typeof color === 'string' && isHexColor(color) && isReadableColor(color) ? color : 'var(--teal)';
}

/**
 * Compact SVG ring showing a colleague's share of a service (filled to `pct`%, full at 100%)
 * in the colleague's own Schedule colour against a neutral `--border` track.
 */
export function ShareRing({ pct, color, size = 18, label }: ShareRingProps) {
  const clamped = Number.isFinite(pct) ? Math.min(100, Math.max(0, pct)) : 0;
  const filled = (clamped / 100) * CIRCUMFERENCE;
  const safeColor = safeRingColor(color);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className="shrink-0"
      role={label ? 'img' : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
    >
      <circle
        cx={12}
        cy={12}
        r={RADIUS}
        fill="none"
        stroke="var(--border)"
        strokeWidth={3.5}
      />
      {clamped > 0 && (
        <circle
          cx={12}
          cy={12}
          r={RADIUS}
          fill="none"
          stroke={safeColor}
          strokeWidth={3.5}
          strokeLinecap="round"
          strokeDasharray={`${filled.toFixed(2)} ${CIRCUMFERENCE.toFixed(2)}`}
          transform="rotate(-90 12 12)"
        />
      )}
    </svg>
  );
}
