import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
const here = (p) => fileURLToPath(new URL(p, import.meta.url));

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (e) => { throw e; });
  // fake pose engine, and expose the crop so the fake can answer in crop coordinates
  await page.route('**/vendor/mediapipe/vision_bundle.mjs*', (r) => r.fulfill({ path: here('./fake-engine.mjs'), contentType: 'text/javascript' }));
  await page.route('**/js/app.js*', async (r) => {
    const res = await r.fetch(); const body = (await res.text()).replace('src = crop;', 'src = crop; window.__crop = { sx, sy, sd };');
    await r.fulfill({ response: res, body });
  });
  await page.goto('/index.html#running');
  await expect(page.locator('#engine')).toHaveText('Ready', { timeout: 120000 });
  await expect(page.locator('#ver')).toContainText('version');
});

test('landing page explains how to use and how to film', async ({ page }) => {
  await expect(page.getByRole('heading', { name: 'How to use' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'How to film the video' })).toBeVisible();
});

test('tap the runner, analyse, report, PDF and video', async ({ page }) => {
  await page.fill('#rname', 'Test Runner');
  await page.fill('#height', '172');
  await page.setInputFiles('#file', here('./fixtures/blank-1280x720-30fps.mp4'));
  await expect(page.locator('#pickBar')).toBeVisible();
  // pressing Analyse before tapping explains what to do
  await page.click('#startAn');
  await expect(page.locator('#pickHint')).toContainText('First tap on the runner');
  const box = await page.locator('#cv').boundingBox();
  await page.mouse.click(box.x + box.width * (640 / 1280), box.y + box.height * (400 / 720));
  await expect(page.locator('#pickHint')).toContainText('Runner selected');
  await page.click('#startAn');
  await expect(page.locator('#report')).toHaveClass(/on/, { timeout: 180000 });
  await expect(page.locator('#headline')).toContainText('steps/min');
  await expect(page.locator('#good li').first()).toBeVisible();
  await expect(page.locator('#cards .card').first()).toBeVisible();
  // PDF
  await page.click('#dlPdf');
  const row = page.locator('.ready[data-kind="PDF report"]');
  await expect(row).toBeVisible({ timeout: 60000 });
  const [dl] = await Promise.all([page.waitForEvent('download'), row.locator('a').click()]);
  expect(dl.suggestedFilename()).toMatch(/^Astro Test Runner running analysis \d{4}-\d{2}-\d{2}\.pdf$/);
  // video
  await page.click('#dlVideo');
  await expect(page.locator('.ready[data-kind="Video"]')).toBeVisible({ timeout: 180000 });
});

test('whole frame analysis works without tapping', async ({ page }) => {
  await page.setInputFiles('#file', here('./fixtures/blank-1280x720-30fps.mp4'));
  await page.click('#startAll');
  await expect(page.locator('#report')).toHaveClass(/on/, { timeout: 180000 });
  await expect(page.locator('#headline')).toContainText('steps/min');
});

test('home page lists every event', async ({ page }) => {
  await page.goto('/index.html');
  await expect(page.locator('.tile')).toHaveCount(21);
  await expect(page.locator('.groupH')).toHaveCount(6);
  await page.locator('.tile', { hasText: 'Shot put' }).click();
  await expect(page.locator('#evTitle')).toHaveText('Shot put');
  await expect(page.locator('#gCamera li').first()).toBeVisible();
  await page.click('#backHome');
  await expect(page.locator('#home')).toBeVisible();
});

for (const id of ['sprint-start', 'hurdles', 'long-jump', 'triple-jump', 'high-jump', 'pole-vault', 'shot-put', 'discus', 'javelin', '100m', 'steeple', 'hammer', 'explosive', 'weights', 'cricket-bat', 'cricket-bowl']) {
  test(`${id}: analysis gives a report or a clear message`, async ({ page }) => {
    await page.goto(`/index.html#${id}`);
    await page.fill('#height', '172');
    await page.setInputFiles('#file', here('./fixtures/blank-1280x720-30fps.mp4'));
    await page.click('#startAll');
    await expect(page.locator('#report')).toHaveClass(/on/, { timeout: 180000 });
    const head = await page.locator('#headline').textContent();
    expect(head.length).toBeGreaterThan(5);
    if (/to work on|within typical|steps\/min/.test(head)) {
      await expect(page.locator('#steps tbody tr').first()).toBeVisible();
      await page.click('#dlPdf');
      await expect(page.locator('.ready[data-kind="PDF report"]')).toBeVisible({ timeout: 60000 });
    }
  });
}

test('cricket: shot and delivery types, batter / bowler wording', async ({ page }) => {
  await page.goto('/index.html');
  await page.locator('.tile', { hasText: 'Cricket batting' }).click();
  await expect(page.locator('#evTitle')).toHaveText('Cricket batting');
  await expect(page.locator('#exercise option')).toHaveText(['Front-foot drive', 'Forward defence', 'Back-foot shot']);
  await expect(page.locator('#startAn')).toHaveText('Analyse this batter');
  await expect(page.locator('#gCamera li').first()).toContainText('Side-on to the pitch');
  await page.goto('/index.html#cricket-bowl');
  await expect(page.locator('#exercise option')).toHaveText(['Fast / medium pace', 'Spin']);
  await expect(page.locator('#startAn')).toHaveText('Analyse this bowler');
});

test('video still works when the phone video encoder stalls; PDF never waits on it', async ({ page }) => {
  // an encoder that accepts frames but never produces output (seen on some iPhones)
  await page.evaluate(() => {
    window.VideoEncoder = class { constructor() { this.encodeQueueSize = 0; } static async isConfigSupported(c) { return { supported: true, config: c }; }
      configure() {} encode() { this.encodeQueueSize++; } flush() { return new Promise(() => {}); } close() {} };
  });
  await page.setInputFiles('#file', here('./fixtures/blank-1280x720-30fps.mp4'));
  await expect(page.locator('#pickBar')).toBeVisible();
  await page.click('#startAll');
  await expect(page.locator('#report')).toHaveClass(/on/, { timeout: 180000 });
  await page.click('#dlVideo');
  await expect(page.locator('.ready[data-kind="Video"]')).toBeVisible({ timeout: 240000 });
  await expect(page.locator('#dlPdf')).toBeEnabled();
  await page.click('#dlPdf');
  await expect(page.locator('.ready[data-kind="PDF report"]')).toBeVisible({ timeout: 60000 });
});
