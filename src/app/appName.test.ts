import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');

describe('the app name', () => {
  const config = read('vite.config.ts');

  it('is TheraNet in the browser tab, the installed app and on the home screen', () => {
    const page = read('index.html');
    expect(page).toContain('<title>TheraNet</title>');
    expect(page).toContain('name="apple-mobile-web-app-title" content="TheraNet"');
    expect(config).toMatch(/\bname: 'TheraNet',/);
    expect(config).toContain("short_name: 'TheraNet',");
  });

  // Browsers match an installed copy by id, which was start_url until it was written down. Another value would leave the
  // copies already on people's phones behind as a separate app.
  it('keeps the identity installed copies have', () => {
    expect(config).toMatch(/\bid: '\/',/);
    expect(config).toContain("start_url: '/',");
  });
});
