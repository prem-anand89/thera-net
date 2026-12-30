// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TabStrip, filterChip, pillSmPrimary, segOption, tapBand5 } from './ui';

describe('touch areas', () => {
  it('small controls are 4px taller on touch, never more, with an invisible band around them', () => {
    for (const [cls, size, touch, band] of [
      [pillSmPrimary, 'min-h-6', 'min-h-7', '-inset-y-1.5'],
      [segOption(true), 'min-h-6', 'min-h-7', '-inset-y-[5px]'],
      [filterChip(false), 'min-h-[26px]', 'min-h-[30px]', '-inset-y-1'],
    ] as const) {
      const c = cls.split(/\s+/);
      expect(c).toContain('relative');
      expect(c).toContain(size);
      expect(c).toContain(`pointer-coarse:before:${band}`);
      expect(c.filter((x) => /^pointer-coarse:(min-)?(h|w|p[xy]?)-/.test(x))).toEqual([`pointer-coarse:${touch}`]);
    }
  });

  it('TabStrip keeps its role and label on the scrolling part, with the border drawn behind it', () => {
    render(
      <TabStrip look="rounded-full" role="tablist" aria-label="Sections">
        <button type="button" role="tab" className={tapBand5}>One</button>
      </TabStrip>,
    );
    const list = screen.getByRole('tablist', { name: 'Sections' });
    expect(list).toHaveClass('overflow-x-auto', 'pointer-coarse:py-[7px]');
    expect(list.previousElementSibling).toHaveClass('pointer-events-none', 'rounded-full');
  });

  it('every field is 16px on an iPhone, and the rule stops at phones', () => {
    const css = readFileSync('src/index.css', 'utf8');
    expect(css).toMatch(/@supports \(-webkit-touch-callout: none\) \{\s*@media \(max-width: 639\.98px\) \{\s*:is\(input, select, textarea\):not\(/);
  });
});
