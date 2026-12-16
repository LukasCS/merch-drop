// Screenshots of the local preview (site/) at 1280x800, with the clock fixed so the countdown shows the same numbers.
//   node tools/shots.mjs   writes shots/merch-drop-1..4.png
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DROP = Date.parse('2027-01-15T17:00:00Z');
const BEFORE = DROP - ((26 * 60 + 5) * 60 + 7) * 1000;
const url = (f) => pathToFileURL(path.join(ROOT, 'site', f)).href;
fs.mkdirSync(path.join(ROOT, 'shots'), { recursive: true });

const browser = await chromium.launch();
async function shot(name, file, time, act) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await page.clock.install({ time });
  await page.goto(url(file));
  await page.clock.runFor(1100);
  if (act) await act(page);
  await page.screenshot({ path: path.join(ROOT, 'shots', name) });
  await context.close();
  console.log(`shots/${name}  ${file}`);
}
await shot('merch-drop-1.png', 'index.html', BEFORE);
await shot('merch-drop-2.png', 'product-comet-tail-tee.html', BEFORE);
await shot('merch-drop-3.png', 'product-comet-tail-tee.html', BEFORE, async (page) => {
  await page.clock.setSystemTime(DROP + 2000);
  await page.clock.runFor(1100);
  await page.locator('label.size', { hasText: 'M' }).click();
  await page.locator('[data-add-button]').click();
  await page.locator('[data-cart-note]').waitFor({ state: 'visible' });
});
await shot('merch-drop-4.png', 'app-block.html', BEFORE);
await browser.close();
