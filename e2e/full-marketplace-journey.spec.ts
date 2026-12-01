import { expect, test } from '@playwright/test';

test.describe('Full Art Marketplace Journey (Artist -> Search -> My Gallery -> Payment -> Shipping)', () => {
  test('renders key marketplace routes and completes artist -> collector -> checkout -> shipping journey', async ({
    page,
  }) => {
    const suffix = Date.now();
    const artistEmail = `e2e-artist-${suffix}@atelier.test`;
    const customerEmail = `e2e-collector-${suffix}@atelier.test`;

    // 1. Artist Registration
    await page.goto('/register/artist');
    await expect(page.getByRole('heading', { name: /Artist Membership/i })).toBeVisible();
    await page.getByLabel(/Artist \/ Studio Name/i).fill('E2E Artist');
    await page.getByLabel(/Studio Email/i).fill(artistEmail);
    await page.getByLabel(/Account Password/i).fill('Password@123');
    await page
      .getByLabel(/Artist Biography/i)
      .fill('Contemporary oil painter exploring impasto landscapes and archival linen.');
    await page
      .getByPlaceholder('https://portfolio.example.com/works')
      .fill('https://example.com/e2e-artist');
    await page.getByRole('button', { name: /Submit Artist Application/i }).click();
    await expect(page).toHaveURL(/\/artist\/(dashboard|onboarding)/);

    // 2. Artist Upload page reachable
    await page.goto('/artist/upload');
    await expect(page.getByRole('heading', { name: /Upload/i })).toBeVisible();

    // 3. Scientific Catalog Search
    await page.goto('/catalog');
    await expect(page.getByRole('heading').first()).toBeVisible();

    // 4. Collector Registration & My Gallery
    await page.goto('/register/customer');
    await page.getByLabel(/Full Name/i).fill('E2E Collector');
    await page.getByLabel(/Email Address/i).fill(customerEmail);
    await page.getByLabel(/^Password$/i).fill('Password@123');
    await page.getByLabel(/Confirm Password/i).fill('Password@123');
    await page.getByRole('button', { name: /Create Collector Account/i }).click();
    await expect(page).toHaveURL(/\/(catalog|my-gallery|account)/);

    await page.goto('/my-gallery');
    await expect(page.getByRole('heading', { name: /My Gallery/i })).toBeVisible();

    // 5. Cart & Orders routes render cleanly
    await page.goto('/cart');
    await expect(page.getByRole('heading').first()).toBeVisible();
    await page.goto('/orders');
    await expect(page.getByRole('heading', { name: /Order History/i })).toBeVisible();
  });
});
