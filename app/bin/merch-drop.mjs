#!/usr/bin/env node
// Merch Drop admin commands. Development store only.
//
//   node app/bin/merch-drop.mjs seed     --store dev-store.myshopify.com [--token ...]   invented products and collections
//   node app/bin/merch-drop.mjs set-drop --store dev-store.myshopify.com --at 2027-01-15T17:00:00Z [--no-schedule] [--token ...]
//
// With --token (or SHOPIFY_ADMIN_TOKEN) it calls the Admin API directly; without it, it runs `shopify app execute`
// from the app folder, which needs the app installed on the store (run `shopify app dev` once).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cliTransport, seedProducts, setDrop, tokenTransport } from '../lib/admin.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const command = args[0];
const opt = (name) => { const i = args.indexOf(`--${name}`); return i > 0 ? args[i + 1] : undefined; };
const flag = (name) => args.includes(`--${name}`);

function fail(message) { console.error(message); process.exit(2); }

const store = opt('store');
if (!['seed', 'set-drop'].includes(command)) fail('usage: merch-drop.mjs seed|set-drop --store <name>.myshopify.com [--at <ISO time>] [--token <admin token>]');
if (!store || !/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(store)) fail('--store must be a myshopify.com domain, e.g. merch-drop-dev.myshopify.com');

const token = opt('token') ?? process.env.SHOPIFY_ADMIN_TOKEN;
const request = token ? await tokenTransport({ store, token }) : cliTransport({ store, appPath: path.resolve(here, '..') });

if (command === 'seed') {
  const catalog = JSON.parse(fs.readFileSync(path.resolve(here, '..', '..', 'data', 'products.json'), 'utf8'));
  const done = await seedProducts(request, catalog);
  console.log(`products: ${done.products.join(', ')}`);
  console.log(`collections: ${done.collections.join(', ')}`);
  console.log(`published on the Online Store: ${done.published.join(', ')}`);
  console.log(`in the drop, not published yet (run set-drop to schedule them): ${done.waiting.join(', ')}`);
  console.log('Stock levels are not set by this command: set them in the admin (the XL Night Shift Hoodie stays at 0).');
  console.log('Pictures are not uploaded by this command: add data/images/*.png to each product in the admin.');
} else {
  const at = opt('at') ?? fail('--at is required, e.g. --at 2027-01-15T17:00:00Z');
  const result = await setDrop(request, { dropAt: at, tag: opt('tag') ?? 'drop', schedule: !flag('no-schedule') });
  console.log(`${result.shop}: drop time ${result.dropAt}${result.previous ? ` (was ${result.previous})` : ''}`);
  console.log(`products in the drop: ${result.products.join(', ')}`);
  console.log(result.scheduled.length ? `scheduled on the Online Store for ${result.dropAt}: ${result.scheduled.join(', ')}` : 'not scheduled (--no-schedule): the theme locks the button until the drop time');
}
