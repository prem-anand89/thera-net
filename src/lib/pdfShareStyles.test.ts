// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

const drawn = vi.hoisted(() => ({ onclone: null as ((copy: Document) => void) | null }));
vi.mock('jspdf', () => ({ default: class {} }));
vi.mock('html2canvas', () => ({
  default: async (_el: HTMLElement, options: { onclone?: (copy: Document) => void }) => {
    drawn.onclone = options.onclone ?? null;
    throw new Error('drawing stops here');
  },
}));

import { renderElementToPdf, restoreAppStyles } from './pdfShare';

/** A page whose stylesheet links loaded these rules; null = the file could not be loaded. */
function pageWith(links: Record<string, string | null>): Document {
  const doc = document.implementation.createHTMLDocument('page');
  for (const [href, css] of Object.entries(links)) {
    const link = doc.createElement('link');
    link.setAttribute('rel', 'stylesheet');
    link.setAttribute('href', href);
    const holder = document.createElement('style');
    holder.textContent = css ?? '';
    document.head.append(holder);
    const sheet = holder.sheet;
    holder.remove();
    Object.defineProperty(link, 'sheet', {
      get: () => {
        if (href.startsWith('https://fonts')) return { get cssRules() { throw new DOMException('cross-origin', 'SecurityError'); } };
        return css === null ? null : { cssRules: Array.from(sheet?.cssRules ?? []) };
      },
    });
    doc.head.append(link);
  }
  return doc;
}

const FONTS = 'https://fonts.googleapis.com/css2?family=Inter';
const APP = '/assets/index-old.css';

describe('restoreAppStyles', () => {
  const page = pageWith({ [FONTS]: null, [APP]: '.bill { width: 794px; } .logo { height: 64px; }' });

  it('writes the page’s own rules into the copy when the stylesheet file is gone', () => {
    const copy = pageWith({ [FONTS]: null, [APP]: null });
    restoreAppStyles(copy, page);
    const css = copy.querySelector('style')?.textContent ?? '';
    expect(css).toContain('.bill');
    expect(css).toContain('height: 64px');
    expect(copy.querySelectorAll('style')).toHaveLength(1);
  });

  it('does the same when the file came back empty', () => {
    const copy = pageWith({ [APP]: '' });
    restoreAppStyles(copy, page);
    expect(copy.querySelector('style')?.textContent).toContain('.logo');
  });

  it('leaves a copy that loaded its styles alone, and never minds the fonts site', () => {
    const copy = pageWith({ [FONTS]: null, [APP]: '.bill { width: 794px; }' });
    restoreAppStyles(copy, page);
    expect(copy.querySelector('style')).toBeNull();
  });

  it('refuses rather than draw a bill without styles', () => {
    expect(() => restoreAppStyles(pageWith({ [APP]: null }), pageWith({ [APP]: null }))).toThrow(/Refresh the page/);
  });
});

describe('renderElementToPdf', () => {
  it('checks the styles of the copy before drawing it', async () => {
    const bill = document.body.appendChild(document.createElement('div'));
    await expect(renderElementToPdf(bill, 'bill.pdf')).rejects.toThrow('drawing stops here');
    expect(() => drawn.onclone?.(pageWith({ [APP]: null }))).toThrow(/Refresh the page/);
  });
});
