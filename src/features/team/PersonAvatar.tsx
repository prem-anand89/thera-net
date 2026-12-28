import { useState } from 'react';
import { initials } from '@/components/schedule/therapistNames';
import { publicTherapistPhotoUrl } from '@/lib/supabase';

/**
 * A person's photo ringed in their schedule colour, or their initials on a tint of it (slate for support staff, who have
 * no photo). Also the initials when the photo cannot load, as when offline. Decorative: the name is always beside it.
 */
export function PersonAvatar({ name, color = 'var(--slate)', size = 'md', photoPath }: { name: string; color?: string; size?: 'sm' | 'md'; photoPath?: string | null }) {
  const [broken, setBroken] = useState<string | null>(null);
  const box = size === 'sm' ? 'h-7 w-7' : 'h-8 w-8';
  const url = photoPath && broken !== photoPath ? publicTherapistPhotoUrl(photoPath) : null;
  if (url) {
    return <img src={url} alt="" aria-hidden="true" loading="lazy" className={`${box} shrink-0 rounded-full border-2 object-cover`} style={{ borderColor: color }} onError={() => setBroken(photoPath!)} />;
  }
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-full font-semibold ${box} ${size === 'sm' ? 'text-hint' : 'text-xs'}`}
      style={{ backgroundColor: `color-mix(in srgb, ${color} 18%, white)`, color: `color-mix(in srgb, ${color} 60%, black)` }}
    >
      {initials(name)}
    </span>
  );
}
