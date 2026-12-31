import { describe, expect, it } from 'vitest';
import { PAGE_WIDTH_CLS, pageWidthFor } from './pageWidth';

describe('pageWidthFor', () => {
  it('maps form routes to form (max-w-5xl)', () => {
    expect(PAGE_WIDTH_CLS.form).toBe('max-w-5xl');
    for (const path of [
      '/visits/new',
      '/setup',
      '/setup/import-visits',
      '/onboarding',
      '/onboarding/profile',
      '/more',
    ]) {
      expect(pageWidthFor(path), path).toBe('form');
    }
  });

  it('maps /schedule to wide (max-w-[1920px])', () => {
    expect(PAGE_WIDTH_CLS.wide).toBe('max-w-[1920px]');
    expect(pageWidthFor('/schedule')).toBe('wide');
    expect(pageWidthFor('/schedule/week')).toBe('wide');
  });

  it('lets only the Workspace grow on a wide screen', () => {
    expect(pageWidthFor('/workspace')).toBe('workspace');
    expect(PAGE_WIDTH_CLS.workspace).toContain('max-w-[1440px]');
  });

  it('maps standard routes (including Settings, Assessment/notes, and unknown routes) to standard (max-w-[1440px])', () => {
    expect(PAGE_WIDTH_CLS.standard).toBe('max-w-[1440px]');
    for (const path of [
      '/patients',
      '/patients/p1',
      '/patients/p1/notes/new',
      '/patients/p1/notes/n1',
      '/patients/p1/notes/new-session',
      '/settings',
      '/settings/import-visits',
      '/ledger',
      '/archive',
      '/reports',
      '/insights',
      '/invoices',
      '/hep',
      '/unknown-future-route',
    ]) {
      expect(pageWidthFor(path), path).toBe('standard');
    }
  });
});
