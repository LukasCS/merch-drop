# Merch Drop

A Shopify theme and a small Shopify app for a limited merch drop: a countdown to the drop time, an Add to cart button that stays locked until then, and an app that sets the drop time and schedules the drop's products to appear on the Online Store at that moment.

The band (Ninefold Comet) and its six products are invented, and so are the product pictures (drawn as SVG shapes by `tools/make_images.py`). Everything is meant for a free Shopify development store, never a paid plan.

**See it in a browser:** https://lukascs.github.io/merch-drop/ (a local preview rendered from the theme's files with LiquidJS, labelled on every page as not the Shopify store).

## Why

A drop is a sale that opens at a set time for a limited stock. The theme has to show when it opens and stop early orders; the store has to make the products appear at the right moment. This project does both parts with the official tools: Liquid and Online Store 2.0 JSON templates for the theme, the Shopify CLI for packaging and the app, a theme app extension for the countdown block, and the Admin GraphQL API (through `@shopify/admin-api-client` or `shopify app execute`) for the drop time and publishing.

## Run it

```bash
npm ci && npx playwright install chromium && python3 tools/see_it_run.py
```

`see_it_run.py` exits 0 when every check passes and prints each check. It does not contact Shopify.

## How the drop works

| Part | File | What it does |
|---|---|---|
| Drop time | shop metafield `merch_drop.drop_at` (type `date_time`) | Set by `app/bin/merch-drop.mjs set-drop`; the theme reads it as `shop.metafields.merch_drop.drop_at.value \| date: '%s'` |
| Countdown | `theme/snippets/drop-countdown.liquid`, `theme/assets/drop.js` | Home page and each drop product; updates every second and switches to "The drop is live" |
| Locked button | `theme/sections/main-product.liquid` | Products tagged `drop` get `data-drop-gate`; `drop.js` keeps the button disabled ("Not yet") until the drop time, then unlocks it without a reload |
| Scheduled publishing | `app/lib/admin.mjs` `setDrop` | Takes each drop product off the Online Store and publishes it again with `publishDate` set to the drop time |
| App block | `app/extensions/drop-countdown/blocks/countdown.liquid` | The same countdown as a theme app extension block for any Online Store 2.0 theme |

The locked button alone does not stop someone who posts to Shopify's cart API (`/cart/add.js`) directly. That is why `set-drop` schedules publishing by default: before the drop time the products are not on the store at all. `set-drop --no-schedule` only sets the time, which shows the products early with the button locked (a teaser); a store owner who chooses it accepts that gap.

The preview shows the drop products before the drop with the button locked, as `--no-schedule` would. With the default, those products are hidden until the drop time.

## Measured numbers

All from runs on 2026-12-16; `python3 tools/prove.py` measures each one again and compares.

| Number | Command |
|---|---|
| 6 invented products, 4 of them in the drop, 1 sold-out size (XL Night Shift Hoodie) | `python3 tools/prove.py` (reads `data/products.json`) |
| 41 theme files, Theme Check reports no errors and no warnings | `npx shopify theme check --path theme --output json` |
| 19 of 19 app tests pass, with the Admin API and the Shopify CLI replaced by fakes | `npm test --prefix app` |
| 15 pages rendered from the theme with LiquidJS | `node tools/render_store.mjs` |
| 14 of 14 browser checks of the preview pass in Chromium, with a fake clock before and after the drop | `node tools/preview_checks.mjs` |
| 13 of 13 checks in the full run | `python3 tools/see_it_run.py` (log: `runs/see-it-run-2026-12-16.log`) |

The browser checks include: the countdown moves every second; before the drop the button is locked and submitting the form adds nothing; at the drop time the button unlocks without a reload; adding size M puts 1 item in the cart; the sold-out XL cannot be picked; a product outside the drop can be bought before the drop; the app block counts down and switches to live.

The app tests check the exact GraphQL requests: the metafield definition (an existing one is not an error), the `date_time` metafield on the shop, unpublish then publish with `publishDate` for each drop product, that nothing is scheduled after a failed `metafieldsSet`, that a date like 31 February is refused, the token transport's endpoint and header, and the `shopify app execute` arguments. Every GraphQL document is parsed with `graphql` 16.15.0. None of them has been checked against the Admin API schema of a real store.

## Not run yet

- The theme and the app on a Shopify development store. This needs a free Shopify Partners account, which is not set up here (laptop session, with account Shopify Partners).
- `shopify app config link`, `shopify app dev` and `shopify app deploy`. `shopify.app.toml` has a placeholder `client_id` until `config link` replaces it.
- Any real Admin API call: `seed` and `set-drop` have only run against fakes. The API version is set to `2026-10`; it has not been checked against a store.
- Product pictures and stock levels on the store: `seed` does not upload pictures or set stock. Pictures are in `data/images/`.
- The recorded run of the real store for the site (screenshots with their date, labelled as a recording).

## Laptop steps (development store)

Laptop session, with account Shopify Partners:

1. Create a development store in the Partners dashboard (free).
2. `npm ci` in this folder.
3. Upload the theme: `npx shopify theme push --path theme --store <store>.myshopify.com --unpublished`, then publish it from the admin.
4. Link and install the app: `cd app && npx shopify app config link`, then `npx shopify app dev --store <store>.myshopify.com` (this installs it on the store).
5. Create the products: `node app/bin/merch-drop.mjs seed --store <store>.myshopify.com`. Add the pictures from `data/images/` and the stock levels in the admin.
6. Set the drop: `node app/bin/merch-drop.mjs set-drop --store <store>.myshopify.com --at 2027-01-15T17:00:00Z` (any future time with a zone).
7. Optional: add the Drop countdown app block to a section in the theme editor.
8. Record the store before and after the drop time (screenshots at 1280x800 with their date) and add them to `site/` as a recording.

## Tested versions

| Tool | Version |
|---|---|
| Node.js | 22.23.5 |
| Python | 3.13.18 |
| Shopify CLI (`@shopify/cli`) | 5.2.6 |
| Theme Check (`@shopify/theme-check-node`) | 4.2.0 |
| `@shopify/admin-api-client` | 2.0.1 |
| LiquidJS | 10.31.0 |
| graphql | 16.15.0 |
| Playwright | 1.66.0 (Chromium 160.0.8195.19) |

## Files

- `theme/`: the Online Store 2.0 theme (layout, sections, snippets, JSON templates, locales, assets). `dist/` gets the zip from `shopify theme package`.
- `app/`: `shopify.app.toml`, the theme app extension `extensions/drop-countdown/`, `lib/admin.mjs` (GraphQL calls and two transports), `bin/merch-drop.mjs` (`seed`, `set-drop`) and `test/`.
- `data/products.json`, `data/images/`: the invented products and pictures.
- `site/`: the preview pages, `site/preview/` (the browser cart and drop-time buttons, never part of the theme) and `about.html`.
- `tools/`: `render_store.mjs`, `preview_checks.mjs`, `shots.mjs`, `see_it_run.py`, `prove.py`, `make_images.py`, `images_to_png.mjs`.
- `shots/`: four screenshots of the preview at 1280x800.

## License

MIT
