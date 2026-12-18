/** "9:02 AM" in the clinic's own zone (never the device's), assembled from parts so it reads the same on every browser. */
export function formatClinicTime(iso: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(new Date(iso));
  const get = (t: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('hour')}:${get('minute')} ${get('dayPeriod')}`;
}

/** The first name, keeping a leading title: "Dr Arjun Mehta" gives "Dr Arjun". */
export function firstName(name: string): string {
  const w = name.trim().split(/\s+/);
  return /^dr\.?$/i.test(w[0]) && w.length > 1 ? `${w[0]} ${w[1]}` : (w[0] ?? name);
}

export function initials(name: string): string {
  const w = name.trim().split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] ?? '') + (w.length > 1 ? (w[w.length - 1][0] ?? '') : '')).toUpperCase();
}
