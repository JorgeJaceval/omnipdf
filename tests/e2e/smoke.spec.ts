import { expect, test } from '@playwright/test';

test('E2E smoke: API health and web shell render', async ({ page, request }) => {
  const health = await request.get('/api/health');
  expect(health.ok()).toBeTruthy();
  const body = (await health.json()) as { status: string; app: string };
  expect(body.status).toBe('ok');
  expect(body.app).toBe('OmniPDF');

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'OmniPDF' })).toBeVisible();
});
