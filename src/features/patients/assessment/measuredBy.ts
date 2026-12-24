/** Who measured, remembered on this device so a test day does not ask for it on every row. */
const KEY = 'theranet:battery-measured-by';

export function rememberedMeasuredBy(): string | undefined {
  try {
    return window.localStorage.getItem(KEY) || undefined;
  } catch {
    return undefined;
  }
}

export function rememberMeasuredBy(name: string | undefined): void {
  try {
    if (name) window.localStorage.setItem(KEY, name);
  } catch {
    // Storage blocked: nothing is remembered.
  }
}
