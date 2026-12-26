import { test, expect } from '@playwright/test';

function e2eCredentials() {
  const email = process.env.E2E_EMAIL;
  const password = process.env.E2E_PASSWORD;
  const url = process.env.VITE_SUPABASE_URL;
  if (!url || !email || !password) return null;
  return { email, password };
}

// Staff adds an enquiry on Workspace, sees it on the Enquiries card, opens Book on it (the sheet is prefilled with the
// name), backs out, and closes the enquiry so no test data is left behind. Needs a live clinic login (same env as smoke).
test.describe('enquiries flow', () => {
  const creds = e2eCredentials();

  test.skip(!creds, 'needs VITE_SUPABASE_URL plus E2E_EMAIL/E2E_PASSWORD');

  test('add an enquiry, open Book prefilled, then close it', async ({ page }) => {
    const name = `E2E Enquiry ${Date.now()}`;

    await page.goto('/');
    await page.getByLabel('Email').fill(creds!.email);
    await page.getByLabel('Password').fill(creds!.password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Workspace' })).toBeVisible({ timeout: 30_000 });

    // The card remembers open/collapsed per device; open it if it is collapsed.
    const expand = page.getByRole('button', { name: 'Expand Enquiries' });
    if (await expand.isVisible()) await expand.click();
    await expect(page.getByRole('heading', { name: 'Enquiries' })).toBeVisible();

    await page.getByRole('button', { name: '+ Enquiry' }).click();
    await page.locator('#awaiting-name').fill(name);
    await page.locator('#waitlist-phone').fill('9876500123');
    await page.getByRole('button', { name: 'Add enquiry' }).click();

    const row = page.getByRole('listitem').filter({ hasText: name });
    await expect(row).toBeVisible({ timeout: 20_000 });

    await page.getByRole('button', { name: `Book ${name}` }).click();
    const sheet = page.getByRole('dialog', { name: 'Confirm request' });
    await expect(sheet).toBeVisible();
    await expect.poll(() => sheet.locator('input').evaluateAll((els, n) => els.some((e) => (e as HTMLInputElement).value === n), name)).toBe(true);

    // Back out without booking. The sheet may ask before throwing prefilled details away.
    await sheet.getByRole('button', { name: 'Close', exact: true }).click();
    const discard = page.getByRole('button', { name: 'Discard' });
    if (await discard.isVisible({ timeout: 1_000 }).catch(() => false)) await discard.click();
    await expect(sheet).toBeHidden();

    // Close the enquiry (Update, Not going ahead, a reason) so the test cleans up after itself.
    await page.getByRole('button', { name: `Update ${name}` }).click();
    const update = page.getByRole('dialog', { name: `What happened with ${name}?` });
    await update.getByRole('button', { name: 'Not going ahead', exact: true }).click();
    await update.getByRole('button', { name: 'Duplicate', exact: true }).click();
    await update.getByRole('button', { name: 'Close enquiry', exact: true }).click();
    await expect(row).toBeHidden({ timeout: 20_000 });
  });
});
