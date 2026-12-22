import { describe, expect, it } from 'vitest';
import { chartFill, painScoreTone, toneClasses } from './assessmentColours';

describe('assessment colour rules', () => {
  it('one meaning per tone; unselected is the same for every tone', () => {
    expect(toneClasses('concern', true)).toContain('--rust');
    expect(toneClasses('caution', true)).toContain('--amber');
    expect(toneClasses('clear', true)).toContain('--moss');
    expect(toneClasses('neutral', true)).toContain('--teal');
    expect(new Set((['neutral', 'caution', 'concern', 'clear'] as const).map((t) => toneClasses(t, false))).size).toBe(1);
  });
  it('selected and unselected both draw a border (so toggling never changes size)', () => {
    for (const t of ['neutral', 'caution', 'concern', 'clear'] as const) {
      expect(toneClasses(t, true)).toMatch(/border-\[/);
      expect(toneClasses(t, false)).toMatch(/border-\[/);
    }
  });
  it('pain score tones: 0–3 clear, 4–6 caution, 7–10 concern', () => {
    expect([0, 3, 4, 6, 7, 10].map(painScoreTone)).toEqual(['clear', 'clear', 'caution', 'caution', 'concern', 'concern']);
  });
  it('chart fill keeps the chart colour and fades with recency (pre-composited opaque RGB for clean multiply overlay)', () => {
    expect(chartFill('Pain', 'primary')).toBe('rgb(230, 177, 174)');
    expect(chartFill('Pain', 'older')).toBe('rgb(246, 228, 227)');
  });

  it('tinted selected chips use the stronger fill and an inset ring, so they stand out from unselected ones', () => {
    for (const t of ['caution', 'concern', 'clear'] as const) {
      const sel = toneClasses(t, true);
      expect(sel).toContain('ring-inset');
      expect(sel).not.toMatch(/-light\)\]/); // the old, almost-invisible tints
    }
  });
});
