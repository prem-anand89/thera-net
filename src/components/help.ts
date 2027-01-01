/** Opens Help from anywhere; the window itself lives in the account menu. */
export type HelpView = 'menu' | 'call';
const OPEN = 'theranet:open-help';
export const openHelp = (view: HelpView = 'menu') => window.dispatchEvent(new CustomEvent(OPEN, { detail: view }));
export function onOpenHelp(listener: (view: HelpView) => void): () => void {
  const handle = (e: Event) => listener((e as CustomEvent<HelpView>).detail);
  window.addEventListener(OPEN, handle);
  return () => window.removeEventListener(OPEN, handle);
}
