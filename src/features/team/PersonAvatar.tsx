import { initials } from '@/components/schedule/therapistNames';

/** A person's initials on a tint of their schedule colour (slate for support staff). Decorative: the name is always beside it. */
export function PersonAvatar({ name, color = 'var(--slate)', size = 'md' }: { name: string; color?: string; size?: 'sm' | 'md' }) {
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-full font-semibold ${size === 'sm' ? 'h-7 w-7 text-hint' : 'h-8 w-8 text-xs'}`}
      style={{ backgroundColor: `color-mix(in srgb, ${color} 18%, white)`, color: `color-mix(in srgb, ${color} 60%, black)` }}
    >
      {initials(name)}
    </span>
  );
}
