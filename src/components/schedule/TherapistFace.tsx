import { useState } from 'react';
import { publicTherapistPhotoUrl } from '@/lib/supabase';

/** What goes inside a therapist's round toggle: their photo, else the initials passed in. */
export function TherapistFace({ initials, photoPath, dim }: { initials: string; photoPath?: string | null; dim?: boolean }) {
  const [broken, setBroken] = useState<string | null>(null);
  const url = photoPath && broken !== photoPath ? publicTherapistPhotoUrl(photoPath) : null;
  if (!url) return <>{initials}</>;
  return <img src={url} alt="" className={`h-full w-full object-cover ${dim ? 'grayscale' : ''}`} onError={() => setBroken(photoPath!)} />;
}
