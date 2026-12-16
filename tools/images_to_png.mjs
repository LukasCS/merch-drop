// Renders data/images/*.svg to 1200x1200 PNG in Chromium (the store upload and the preview use the PNG files).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'images');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 600, height: 600 }, deviceScaleFactor: 2 });
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.svg')).sort()) {
  await page.setContent(`<style>body{margin:0}</style>${fs.readFileSync(path.join(dir, file), 'utf8')}`);
  await page.screenshot({ path: path.join(dir, file.replace('.svg', '.png')) });
  console.log(file.replace('.svg', '.png'));
}
await browser.close();
