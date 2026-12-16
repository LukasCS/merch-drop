// Renders the theme in theme/ into static pages in site/, with LiquidJS and the invented products in data/products.json.
// This is a local preview, not Shopify: it implements only the Liquid objects, filters and tags this theme uses,
// and every page carries a bar that says so. The Online Store render on a development store is a laptop step.
//
//   node tools/render_store.mjs            writes site/*.html, site/assets/, site/images/, site/preview/catalog.js
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Liquid } from 'liquidjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const THEME = path.join(ROOT, 'theme');
const EXT = path.join(ROOT, 'app', 'extensions', 'drop-countdown');
const SITE = path.join(ROOT, 'site');
export const DROP_AT = '2027-01-15T17:00:00Z'; // the drop time this preview's store "has" in its metafield

const read = (p) => fs.readFileSync(p, 'utf8');
const json = (p) => JSON.parse(read(p));
const catalog = json(path.join(ROOT, 'data', 'products.json'));
const settings = json(path.join(THEME, 'config', 'settings_data.json')).current;
const themeLocale = json(path.join(THEME, 'locales', 'en.default.json'));
const extLocale = json(path.join(EXT, 'locales', 'en.default.json'));

// ---- the invented store as Liquid objects --------------------------------------------------------------
const cents = (price) => Math.round(Number(price) * 100);
const routes = {
  root_url: 'index.html', cart_url: 'cart.html', cart_add_url: 'cart/add', cart_change_url: 'cart/change',
  all_products_collection_url: 'collection-all.html', search_url: 'search.html',
};

let nextId = 4410000001;
const products = catalog.products.map((p) => {
  const image = { src: `images/${p.image}.png`, alt: p.imageAlt, width: 1200, height: 1200 };
  const variants = p.variants.map((v) => ({
    id: nextId++, title: p.options.length ? v.title : 'Default Title', sku: v.sku,
    price: cents(v.price), available: v.inventory > 0, inventory_quantity: v.inventory,
  }));
  const prices = variants.map((v) => v.price);
  const product = {
    object_type: 'product', id: nextId++, handle: p.handle, title: p.title, url: `product-${p.handle}.html`,
    description: p.descriptionHtml, type: p.productType, vendor: catalog.vendor, tags: p.tags,
    featured_image: image, images: [image], variants,
    price: Math.min(...prices), price_min: Math.min(...prices), price_max: Math.max(...prices),
    price_varies: Math.min(...prices) !== Math.max(...prices),
    available: variants.some((v) => v.available), has_only_default_variant: p.options.length === 0,
  };
  product.selected_or_first_available_variant = variants.find((v) => v.available) ?? variants[0];
  return product;
});

const makeCollection = (handle, title, list, description = '') => ({
  handle, title, description, url: `collection-${handle}.html`, products: list, products_count: list.length,
});
const collections = catalog.collections.map((c) =>
  makeCollection(c.handle, c.title, products.filter((p) => p.tags.includes(c.rule.condition))));
const allCollection = makeCollection('all', 'All products', products);
const collectionBy = (handle) => (handle === 'all' ? allCollection : collections.find((c) => c.handle === handle) ?? null);

const shop = {
  name: 'Ninefold Comet Merch', currency: 'USD', url: 'index.html',
  metafields: { merch_drop: { drop_at: { value: DROP_AT, type: 'date_time' } } },
};
const menu = (current) => ({
  handle: 'main-menu', title: 'Main menu',
  links: [
    { title: 'Home', url: 'index.html' },
    { title: 'The drop', url: 'collection-drop.html' },
    { title: 'Always in stock', url: 'collection-always-in-stock.html' },
    { title: 'All products', url: 'collection-all.html' },
  ].map((l) => ({ ...l, current: l.url === current })),
});
const emptyCart = { item_count: 0, items: [], total_price: 0 };

// ---- Liquid: the filters and tags this theme uses ------------------------------------------------------
const named = (args) => Object.fromEntries(args.filter(Array.isArray));
const escapeAttr = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const lookup = (locale, key) => key.split('.').reduce((o, k) => (o == null ? o : o[k]), locale);

function sectionSchema(file) {
  const m = read(file).match(/{%-?\s*schema\s*-?%}([\s\S]*?){%-?\s*endschema\s*-?%}/);
  return m ? JSON.parse(m[1]) : { settings: [] };
}

function resolveSettings(schema, given, page) {
  const out = {};
  for (const s of schema.settings ?? []) {
    if (!s.id) continue;
    let v = given?.[s.id] ?? s.default;
    if (s.type === 'collection') v = v ? collectionBy(v) : null;
    if (s.type === 'link_list') v = v === 'main-menu' ? menu(page.url) : null;
    out[s.id] = v ?? '';
  }
  return out;
}

function blockTag(engine, name, { renderInner = true, open }) {
  engine.registerTag(name, {
    parse(token, remain) {
      this.args = token.args;
      this.tpls = [];
      const stream = this.liquid.parser.parseStream(remain)
        .on(`tag:end${name}`, () => stream.stop())
        .on('template', (tpl) => this.tpls.push(tpl))
        .on('end', () => { throw new Error(`{% ${name} %} not closed`); });
      stream.start();
    },
    * render(ctx, emitter) {
      if (!renderInner) return;
      const inner = yield this.liquid.renderer.renderTemplates(this.tpls, ctx);
      emitter.write(open ? (yield open(this.args, ctx, this.liquid)) + inner + '</form>' : inner);
    },
  });
}

function makeEngine({ locale, page }) {
  const engine = new Liquid({
    root: [path.join(THEME, 'sections'), path.join(THEME, 'snippets'), path.join(EXT, 'blocks')],
    extname: '.liquid', strictFilters: true, jsTruthy: false,
    globals: { shop, settings, routes, cart: emptyCart, request: { locale: { iso_code: 'en' } }, collections, linklists: { 'main-menu': menu(page.url) } },
  });
  engine.registerFilter('t', (key, ...args) => {
    let s = lookup(locale, key);
    if (typeof s !== 'string') return `translation missing: en.${key}`;
    for (const [k, v] of Object.entries(named(args))) s = s.replaceAll(`{{ ${k} }}`, String(v));
    return s;
  });
  engine.registerFilter('money', (c) => `$${(Number(c || 0) / 100).toFixed(2)}`);
  engine.registerFilter('asset_url', (name) => `assets/${name}`);
  engine.registerFilter('stylesheet_tag', (url) => `<link href="${url}" rel="stylesheet" type="text/css" media="all" />`);
  engine.registerFilter('image_url', (image) => (typeof image === 'string' ? image : image?.src ?? ''));
  engine.registerFilter('image_tag', (url, ...args) => {
    const a = { width: 1200, height: 1200, ...named(args) };
    const attrs = Object.entries(a).map(([k, v]) => ` ${k}="${escapeAttr(v)}"`).join('');
    return `<img src="${escapeAttr(url)}"${attrs}>`;
  });
  blockTag(engine, 'schema', { renderInner: false });
  blockTag(engine, 'paginate', {});
  blockTag(engine, 'form', {
    open: async (args, ctx, liquid) => {
      const type = args.match(/^'([^']+)'/)[1];
      const product = await liquid.evalValue(args.split(',')[1].trim(), ctx);
      const attrs = [...args.matchAll(/([\w-]+):\s*'([^']*)'/g)].map(([, k, v]) => ` ${k}="${escapeAttr(v)}"`).join('');
      return `<form method="post" action="${routes.cart_add_url}" id="product-form-${product.id}" accept-charset="UTF-8" enctype="multipart/form-data"${attrs}>`
        + `<input type="hidden" name="form_type" value="${type}" /><input type="hidden" name="utf8" value="✓" />`;
    },
  });
  engine.registerTag('sections', {
    parse(token) { this.group = token.args.replace(/['"]/g, '').trim(); },
    * render(ctx, emitter) {
      const group = json(path.join(THEME, 'sections', `${this.group}.json`));
      for (const id of group.order) {
        const s = group.sections[id];
        emitter.write(yield renderSection(engine, page, `sections--${this.group}__${id}`, s.type, s.settings, ctx.getAll()));
      }
    },
  });
  return engine;
}

async function renderSection(engine, page, id, type, given, scope) {
  const file = path.join(THEME, 'sections', `${type}.liquid`);
  const section = { id, type, settings: resolveSettings(sectionSchema(file), given, page) };
  const html = await engine.parseAndRender(read(file), { ...scope, section });
  return `<div id="shopify-section-${id}" class="shopify-section">${html}</div>`;
}

const PREVIEW_HEAD = '<link href="preview/preview.css" rel="stylesheet" type="text/css" media="all" />'
  + '<script src="preview/catalog.js"></script><script src="preview/preview.js"></script>';

const PREVIEW_BAR = `<div class="preview-bar" data-preview-bar>
  <p class="preview-bar__label"><strong>Local preview</strong>, rendered from this theme's files with LiquidJS, not the Shopify store.
    The run on a development store has not been done yet. <a href="about.html">About this project</a> · <a href="app-block.html">App block</a></p>
  <p class="preview-bar__controls" role="group" aria-label="Drop time in this preview">
    <span data-preview-drop-label>Drop time: ${DROP_AT.replace('T', ' ').replace(':00Z', ' UTC')}</span>
    <button type="button" data-preview-drop="60">Drop in 1 minute</button>
    <button type="button" data-preview-drop="live">Drop is live</button>
    <button type="button" data-preview-drop="store">Store time</button>
  </p>
</div>`;

async function renderPage(page) {
  const engine = makeEngine({ locale: themeLocale, page });
  const scope = { ...page.scope, page_title: page.title, page_description: page.description ?? '', content_for_header: PREVIEW_HEAD + (page.head ?? '') };
  let content;
  if (page.content) content = await page.content(engine, scope);
  else {
    const tpl = json(path.join(THEME, 'templates', `${page.template}.json`));
    const parts = [];
    for (const id of tpl.order) parts.push(await renderSection(engine, page, `template--${page.template}__${id}`, tpl.sections[id].type, tpl.sections[id].settings, scope));
    content = parts.join('\n');
  }
  let html = await engine.parseAndRender(read(path.join(THEME, 'layout', 'theme.liquid')), { ...scope, content_for_layout: content });
  html = html.replace(/<body>/, `<body class="is-preview">\n${PREVIEW_BAR}`);
  fs.writeFileSync(path.join(SITE, page.url), html);
  return page.url;
}

async function appBlockContent(_engine, scope) {
  // The app's theme app extension block, rendered the way a merchant would add it to a section.
  const file = path.join(EXT, 'blocks', 'countdown.liquid');
  const schema = sectionSchema(file);
  const engine = makeEngine({ locale: extLocale, page: { url: 'app-block.html' } });
  const block = { id: 'app-countdown', type: 'shopify://apps/merch-drop/blocks/countdown', settings: resolveSettings(schema, {}, {}), shopify_attributes: 'data-shopify-editor-block="{}"' };
  const html = await engine.parseAndRender(read(file), { ...scope, block });
  return `<div id="shopify-section-app-block" class="shopify-section"><section class="page">
  <h1>Drop countdown app block</h1>
  <p>This box is the app's block (app/extensions/drop-countdown/blocks/countdown.liquid), rendered with its default settings.
  A merchant adds it to any section of an Online Store 2.0 theme from the theme editor. It reads the same drop time as the theme.</p>
  ${html}
</section></div>`;
}

export async function build() {
  fs.mkdirSync(path.join(SITE, 'assets', 'app'), { recursive: true });
  fs.mkdirSync(path.join(SITE, 'images'), { recursive: true });
  fs.mkdirSync(path.join(SITE, 'preview'), { recursive: true });
  for (const f of fs.readdirSync(path.join(THEME, 'assets'))) fs.copyFileSync(path.join(THEME, 'assets', f), path.join(SITE, 'assets', f));
  for (const f of fs.readdirSync(path.join(EXT, 'assets'))) fs.copyFileSync(path.join(EXT, 'assets', f), path.join(SITE, 'assets', 'app', f));
  for (const p of catalog.products) fs.copyFileSync(path.join(ROOT, 'data', 'images', `${p.image}.png`), path.join(SITE, 'images', `${p.image}.png`));

  const preview = {
    dropAt: Date.parse(DROP_AT),
    routes,
    text: { ...themeLocale.cart, sold_out: themeLocale.products.sold_out },
    variants: Object.fromEntries(products.flatMap((p) => p.variants.map((v) => [v.id, {
      product: p.title, handle: p.handle, url: p.url, variant: v.title, price: v.price, available: v.available, inDrop: p.tags.includes(settings.drop_tag),
    }]))),
  };
  fs.writeFileSync(path.join(SITE, 'preview', 'catalog.js'), `// Written by tools/render_store.mjs from data/products.json.\nwindow.MERCH_DROP_PREVIEW = ${JSON.stringify(preview, null, 1)};\n`);

  const pages = [
    { url: 'index.html', template: 'index', title: shop.name, scope: {} },
    ...[...collections, allCollection].map((c) => ({ url: c.url, template: 'collection', title: c.title, scope: { collection: c } })),
    { url: 'collections.html', template: 'list-collections', title: 'Collections', scope: {} },
    ...products.map((p) => ({ url: p.url, template: 'product', title: p.title, description: p.description.replace(/<[^>]+>/g, ''), scope: { product: p } })),
    { url: 'cart.html', template: 'cart', title: 'Your cart', scope: {} },
    { url: 'search.html', template: 'search', title: 'Search', scope: { search: { performed: false, terms: '', results: [], results_count: 0 } } },
    { url: '404.html', template: '404', title: 'Page not found', scope: {} },
    { url: 'app-block.html', title: 'Drop countdown app block', scope: {}, head: '<link href="assets/app/countdown.css" rel="stylesheet" type="text/css" media="all" />', content: appBlockContent },
  ];
  const written = [];
  for (const page of pages) written.push(await renderPage(page));
  return written;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const written = await build();
  console.log(`rendered ${written.length} pages into site/: ${written.join(', ')}`);
}
