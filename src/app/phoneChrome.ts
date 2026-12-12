/**
 * Phone-specific Shell chrome: which global nav/header strips show for a route.
 */

export function shouldShowPhoneBottomNav(pathname: string): boolean {
  return pathname !== '/visits/new' && !pathname.startsWith('/onboarding');
}

/** A note editor (new, new session, or an existing note): each has its own back link and bar. */
const NOTE_EDITOR = /^\/patients\/[^/]+\/notes\/(?!session-batch$)[^/]+$/;

export function shouldShowPhoneAppHeader(pathname: string): boolean {
  // Phones get the full height for writing in a note (owner, 2026-11-27); the editor bar has ← back and ⋯.
  return pathname !== '/visits/new' && !NOTE_EDITOR.test(pathname);
}

/** Print/document routes render standalone without the app header or bottom nav. */
export function isChromelessPrintRoute(pathname: string): boolean {
  return (
    pathname.endsWith('/print') ||
    pathname.endsWith('/slip') ||
    pathname === '/insights/trends-print' ||
    pathname === '/insights/payslip-print' ||
    pathname === '/my-pay' ||
    pathname.includes('/session-log/') ||
    pathname.includes('/insurer-packet/')
  );
}