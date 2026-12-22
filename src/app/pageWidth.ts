export type PageWidth = 'form' | 'standard' | 'wide';

export const PAGE_WIDTH_CLS: Record<PageWidth, string> = {
  form: 'max-w-5xl',
  standard: 'max-w-[1440px]',
  wide: 'max-w-[1920px]',
};

const FORM_PREFIXES = ['/visits/new', '/setup', '/onboarding', '/more'] as const;
const WIDE_PREFIXES = ['/schedule'] as const;

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/**
 * Single route map deciding `<main>` max-width in Shell:
 * - `form` (`max-w-5xl` / 1024px): focused form & setup screens (New Visit, Setup, Onboarding, More).
 * - `wide` (`max-w-[1920px]`): Schedule calendar (fills wide desktops without ultrawide stretching).
 * - `standard` (`max-w-[1440px]`, default): Workspace, Patients, Notes/Assessment, Settings, Ledger, Reports, HEP, etc.
 */
export function pageWidthFor(pathname: string): PageWidth {
  if (WIDE_PREFIXES.some((p) => matchesPrefix(pathname, p))) return 'wide';
  if (FORM_PREFIXES.some((p) => matchesPrefix(pathname, p))) return 'form';
  return 'standard';
}
