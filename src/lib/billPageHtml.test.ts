import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { billPageHtml } from './billPageHtml';

describe('billPageHtml', () => {
  const index = readFileSync('index.html', 'utf8');
  const html = billPageHtml(index);

  it('says "Your bill" where WhatsApp looks, and nothing about the app', () => {
    expect(html).toContain('<title>Your bill from the clinic</title>');
    expect(html).toContain('property="og:title" content="Your bill from the clinic"');
    expect(html).not.toContain('practice management');
  });

  it('is the same app otherwise', () => {
    expect(html).toContain('<div id="root"></div>');
    expect(html).toContain('/src/main.tsx');
  });

  it('is what vercel.json serves for a bill link, ahead of the app itself', () => {
    const { rewrites } = JSON.parse(readFileSync('vercel.json', 'utf8')) as { rewrites: { source: string; destination: string }[] };
    const bill = rewrites.findIndex((r) => r.source === '/b/(.*)');
    expect(rewrites[bill].destination).toBe('/b.html');
    expect(bill).toBeLessThan(rewrites.findIndex((r) => r.destination === '/index.html'));
  });
});
