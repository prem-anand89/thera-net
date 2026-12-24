import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// jsdom cannot measure layout, so these pin the breakpoint classes that keep the header inside an iPad landscape width (~1180px).
const read = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');

describe('header fits an iPad landscape width', () => {
  it('defines the wide: breakpoint at 80rem, above desktop:', () => {
    expect(readFileSync(new URL('../index.css', import.meta.url), 'utf8')).toMatch(/--breakpoint-wide:\s*80rem;/);
  });

  it('shows the HEP "Coming soon" pill and the account name block only from wide:', () => {
    expect(read('./Shell.tsx')).toMatch(/className="hidden wide:inline-flex(?: group-data-\[tight1\]\/hdr:hidden)?">\s*<Pill tone="slate">Coming soon<\/Pill>/);
    const account = read('./AccountMenu.tsx');
    expect(account).toContain('hidden shrink-0 flex-col text-left wide:flex wide:max-w-[9rem]');
    expect(account).not.toContain('desktop:flex desktop:max-w-[9rem]');
  });

  it('measures the row, so a longer menu or the clock pill cannot push it past the screen', () => {
    expect(read('./Shell.tsx')).toMatch(/ref=\{trackHeaderFit\} className="group\/hdr /);
  });

  it('mounts the clock chip before the account menu and keeps it to a dot and a word on narrow phones', () => {
    const shell = read('./Shell.tsx');
    expect(shell.indexOf('<ClockChip />')).toBeGreaterThan(-1);
    expect(shell.indexOf('<ClockChip />')).toBeLessThan(shell.indexOf('<AccountMenu'));
    const chip = readFileSync(new URL('../features/desk/ClockChip.tsx', import.meta.url), 'utf8');
    expect(chip).toContain('shrink-0');
    expect(chip).toContain('min-h-11');
    expect(chip).toContain('min-[400px]:hidden');
  });
});
