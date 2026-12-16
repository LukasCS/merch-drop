// Opens the rendered preview (site/) in Chromium through a local static server and checks what a shopper sees,
// with Playwright's fake clock set before and after the drop time. Prints one line per check.
//
//   node tools/preview_checks.mjs [--json runs/preview-checks.json]
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = path.join(ROOT, 'site');
const DROP = Date.parse('2027-01-15T17:00:00Z');
const BEFORE = DROP - ((26 * 60 + 5) * 60 + 7) * 1000; // 1 day 2 hours 5 minutes 7 seconds before
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.json': 'application/json' };

function serve() {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(SITE, url.endsWith('/') ? url + 'index.html' : url);
    if (!file.startsWith(SITE) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

const server = await serve();
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
const problems = [];

async function open(url, time) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  page.on('pageerror', (e) => problems.push(`${url}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`${url}: ${m.text()}`); });
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`${url}: ${r.status()} ${r.url()}`); });
  await page.clock.install({ time });
  await page.goto(base + url);
  await page.clock.runFor(1100);
  return { page, context };
}

try {
  const pages = fs.readdirSync(SITE).filter((f) => f.endsWith('.html') && f !== 'about.html');
  for (const url of pages) {
    const { page, context } = await open(url, BEFORE);
    const bar = await page.locator('[data-preview-bar]').innerText();
    if (!/not the Shopify store/.test(bar)) problems.push(`${url}: preview bar missing`);
    await context.close();
  }
  check(`all ${pages.length} rendered pages load with the preview bar, no script errors and no missing files`, problems.length === 0, problems.slice(0, 3).join('; '));

  // Home page before the drop: countdown runs.
  {
    const { page, context } = await open('index.html', BEFORE);
    const label = await page.locator('.drop-hero [data-drop-label]').textContent();
    const time = await page.locator('.drop-hero [data-drop-time]').innerText();
    check('home page counts down to the drop', label === 'Drops in' && /^1d 02h 05m 0[56]s$/.test(time), `${label} ${time}`);
    await page.clock.runFor(3000);
    const later = await page.locator('.drop-hero [data-drop-time]').innerText();
    check('countdown moves every second', later !== time, `${time} -> ${later}`);
    const cards = await page.locator('.featured .card').count();
    const dropBadges = await page.locator('.badge--drop').count();
    check('home page shows 4 drop products and 2 always-in-stock products', cards === 6 && dropBadges === 4, `${cards} cards, ${dropBadges} drop badges`);
    await context.close();
  }

  // A drop product before and after the drop.
  {
    const { page, context } = await open('product-comet-tail-tee.html', BEFORE);
    const button = page.locator('[data-add-button]');
    check('before the drop the Add to cart button is locked', await button.isDisabled() && (await button.innerText()) === 'Not yet', await button.innerText());
    await page.locator('[data-product-form]').evaluate((f) => f.requestSubmit());
    await page.waitForTimeout(200);
    check('submitting the locked form adds nothing', (await page.locator('[data-cart-count]').innerText()) === '0');
    await page.clock.setSystemTime(DROP);
    await page.clock.runFor(1100);
    check('at the drop time the button unlocks without a reload', !(await button.isDisabled()) && (await button.innerText()) === 'Add to cart');
    check('at the drop time the countdown says the drop is live', (await page.locator('[data-drop-label]').textContent()) === 'The drop is live');
    await page.locator('label.size', { hasText: 'M' }).click();
    await button.click();
    await page.locator('[data-cart-note]').waitFor({ state: 'visible' });
    check('adding size M puts 1 item in the cart and shows a note', (await page.locator('[data-cart-count]').innerText()) === '1' && (await page.locator('[data-cart-note]').innerText()) === 'Added to your cart');
    await page.goto(base + 'cart.html');
    const row = await page.locator('.cart__table tbody tr').first().innerText();
    const subtotal = await page.locator('.cart__subtotal').innerText();
    check('the cart page lists Comet Tail Tee (M) at $28.00', /Comet Tail Tee \(M\)/.test(row) && subtotal === 'Subtotal: $28.00', `${row.replace(/\s+/g, ' ')} | ${subtotal}`);
    await context.close();
  }

  // Sold-out size and an always-available product.
  {
    const { page, context } = await open('product-night-shift-hoodie.html', DROP + 5000);
    const xl = page.locator('label.size', { hasText: 'XL' }).locator('input');
    check('the sold-out XL hoodie cannot be picked', await xl.isDisabled());
    await context.close();
    const pin = await open('product-ninefold-pin.html', BEFORE);
    const b = pin.page.locator('[data-add-button]');
    check('a product outside the drop can be bought before the drop', !(await b.isDisabled()) && (await pin.page.locator('[data-drop-countdown]').count()) === 0);
    await pin.context.close();
  }

  // The preview bar's buttons move the drop time.
  {
    const { page, context } = await open('product-orbit-cap.html', DROP + 60_000);
    const button = page.locator('[data-add-button]');
    const liveAtStart = !(await button.isDisabled());
    await page.getByRole('button', { name: 'Drop in 1 minute' }).click();
    const lockedAfterMove = await button.isDisabled();
    await page.clock.runFor(61_000);
    check('preview button "Drop in 1 minute" locks the product, and it unlocks a minute later', liveAtStart && lockedAfterMove && !(await button.isDisabled()));
    await page.getByRole('button', { name: 'Store time' }).click();
    await context.close();
  }

  // The app's block.
  {
    const { page, context } = await open('app-block.html', BEFORE);
    const block = page.locator('.merch-drop-block');
    const t1 = await block.locator('[data-drop-time]').innerText();
    await page.clock.setSystemTime(DROP + 1000);
    await page.clock.runFor(1100);
    check('the app block counts down, then switches to live', /^1d 02h/.test(t1) && (await block.getAttribute('data-drop-state')) === 'live', t1);
    await context.close();
  }
} finally {
  await browser.close();
  server.close();
}

const passed = results.filter((r) => r.ok).length;
console.log(`${passed} of ${results.length} preview checks passed`);
const i = process.argv.indexOf('--json');
if (i > 0) fs.writeFileSync(process.argv[i + 1], JSON.stringify({ date: new Date().toISOString(), passed, total: results.length, results }, null, 1) + '\n');
process.exit(passed === results.length ? 0 : 1);
