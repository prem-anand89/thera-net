import type { ReactNode } from 'react';
import logoOnLight from '@/assets/brand/logo-on-light.svg';
import mark from '@/assets/brand/mark.svg';

/*
 * The TheraNet logo — the product, never the clinic. Clinic identity (its own uploaded logo and name) lives in the header's
 * clinic pill (`ClinicSwitcher`) so the two never blur together. The files are the owner's, small enough to be built into the
 * code, so they show offline. Every place in the app that shows them has a light background.
 */

/** The T alone, for small places. */
export function BrandMark({ size = 28, className = '' }: { /** Its height. */ size?: number; className?: string }) {
  // Its name is always written beside it, or on the link around it.
  return <img src={mark} alt="" width={Math.round((size * 374) / 337)} height={size} className={`shrink-0 ${className}`.trim()} />;
}

/** The T with the name. */
export function BrandLogo({ height = 24, className = '' }: { height?: number; className?: string }) {
  return <img src={logoOnLight} alt="TheraNet" width={Math.round((height * 591) / 112)} height={height} className={`shrink-0 ${className}`.trim()} />;
}

/** Full-screen loading state: the app mark with a quiet spinner. */
export function AppLoading({ label = 'Loading…', children }: { label?: string; children?: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[var(--paper)] px-4 text-center" role="status" aria-live="polite">
      <BrandLogo height={36} />
      <span className="flex items-center gap-2 text-sm text-[var(--muted)]">
        <span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-[var(--border)] border-t-[var(--teal)]" />
        {label}
      </span>
      {children}
    </div>
  );
}

/** "Powered by TheraNet" — the footer on patient-facing public pages. */
export function PoweredBy() {
  return (
    <p className="flex items-center justify-center gap-1.5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-6 text-xs text-[var(--muted)]">
      <span>Powered by</span>
      <BrandLogo height={16} />
    </p>
  );
}
