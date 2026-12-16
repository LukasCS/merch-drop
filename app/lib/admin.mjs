// The admin part of Merch Drop: Admin GraphQL API calls that create the invented products and collections,
// set the drop time, and schedule the drop's products to appear on the Online Store at that time.
//
// Every function takes a `request(query, variables)` function that returns the GraphQL `data` or throws.
// Two transports make one: `tokenTransport` (an Admin API access token, through @shopify/admin-api-client)
// and `cliTransport` (`shopify app execute`, which uses the app's own credentials on a store it is installed on).
// The tests in app/test/ give a fake one and check every request.

import { spawnSync } from 'node:child_process';
import path from 'node:path';

export const API_VERSION = '2026-10';
export const NAMESPACE = 'merch_drop';
export const DROP_KEY = 'drop_at';

export const QUERIES = {
  shopAndPublications: `#graphql
    query MerchDropContext($productQuery: String!) {
      shop { id name metafield(namespace: "merch_drop", key: "drop_at") { value } }
      publications(first: 20) { nodes { id name } }
      products(first: 100, query: $productQuery) { nodes { id handle title } }
    }`,
  definitionCreate: `#graphql
    mutation MerchDropDefinition($definition: MetafieldDefinitionInput!) {
      metafieldDefinitionCreate(definition: $definition) {
        createdDefinition { id }
        userErrors { field message code }
      }
    }`,
  metafieldsSet: `#graphql
    mutation MerchDropSetTime($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        metafields { key namespace value }
        userErrors { field message code }
      }
    }`,
  unpublish: `#graphql
    mutation MerchDropUnpublish($id: ID!, $input: [PublicationInput!]!) {
      publishableUnpublish(id: $id, input: $input) { userErrors { field message } }
    }`,
  publish: `#graphql
    mutation MerchDropSchedule($id: ID!, $input: [PublicationInput!]!) {
      publishablePublish(id: $id, input: $input) { userErrors { field message } }
    }`,
  productSet: `#graphql
    mutation MerchDropProduct($identifier: ProductSetIdentifiers, $input: ProductSetInput!) {
      productSet(synchronous: true, identifier: $identifier, input: $input) {
        product { id handle }
        userErrors { field message code }
      }
    }`,
  publications: `#graphql
    query MerchDropPublications {
      publications(first: 20) { nodes { id name } }
    }`,
  collectionByHandle: `#graphql
    query MerchDropCollection($handle: String!) {
      collectionByHandle(handle: $handle) { id handle }
    }`,
  collectionCreate: `#graphql
    mutation MerchDropCollectionCreate($input: CollectionInput!) {
      collectionCreate(input: $input) {
        collection { id handle }
        userErrors { field message }
      }
    }`,
};

export class AdminError extends Error {}

function failOn(userErrors, what, allowCodes = []) {
  const real = (userErrors ?? []).filter((e) => !allowCodes.includes(e.code));
  if (real.length) throw new AdminError(`${what}: ${real.map((e) => e.message).join('; ')}`);
}

/** Checks and normalises a drop time: an ISO 8601 date and time with a zone, in the future unless allowPast. */
export function parseDropAt(value, now = new Date(), { allowPast = false } = {}) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(value)) {
    throw new AdminError(`drop time must look like 2027-01-15T17:00:00Z, got ${JSON.stringify(value)}`);
  }
  const date = new Date(value);
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(date.getTime()) || day.getUTCMonth() !== m - 1 || day.getUTCDate() !== d) throw new AdminError(`not a real date: ${value}`);
  if (!allowPast && date <= now) throw new AdminError(`drop time ${value} is not in the future`);
  return date.toISOString().replace('.000Z', 'Z');
}

/** The productSet input for one invented product from data/products.json. */
export function productSetInput(product, vendor) {
  const input = {
    handle: product.handle,
    title: product.title,
    descriptionHtml: product.descriptionHtml,
    vendor,
    productType: product.productType,
    tags: product.tags,
    status: 'ACTIVE',
  };
  if (product.options.length) {
    input.productOptions = product.options.map((name) => ({ name, values: product.variants.map((v) => ({ name: v.title })) }));
    input.variants = product.variants.map((v) => ({
      optionValues: [{ optionName: product.options[0], name: v.title }],
      price: v.price,
      sku: v.sku,
    }));
  } else {
    input.productOptions = [{ name: 'Title', values: [{ name: 'Default Title' }] }];
    input.variants = [{ optionValues: [{ optionName: 'Title', name: 'Default Title' }], price: product.variants[0].price, sku: product.variants[0].sku }];
  }
  return { identifier: { handle: product.handle }, input };
}

/**
 * Creates or updates the invented products and their tag-based collections, and publishes the collections and the
 * products outside the drop on the Online Store. Products in the drop (tag `dropTag`) stay unpublished: set-drop
 * schedules them for the drop time. Returns what it did.
 */
export async function seedProducts(request, catalog, { dropTag = 'drop' } = {}) {
  const done = { products: [], collections: [], published: [], waiting: [] };
  const pubs = await request(QUERIES.publications, {});
  const store = pubs.publications.nodes.find((p) => p.name === 'Online Store');
  if (!store) throw new AdminError('the store has no Online Store sales channel');
  const publish = async (id, what) => {
    const on = await request(QUERIES.publish, { id, input: [{ publicationId: store.id }] });
    failOn(on.publishablePublish.userErrors, `publishablePublish ${what}`);
    done.published.push(what);
  };
  for (const product of catalog.products) {
    const data = await request(QUERIES.productSet, productSetInput(product, catalog.vendor));
    failOn(data.productSet.userErrors, `productSet ${product.handle}`);
    done.products.push(product.handle);
    if (product.tags.includes(dropTag)) done.waiting.push(product.handle);
    else await publish(data.productSet.product.id, product.handle);
  }
  for (const c of catalog.collections) {
    const found = await request(QUERIES.collectionByHandle, { handle: c.handle });
    let id = found.collectionByHandle?.id;
    if (id) done.collections.push(`${c.handle} (already there)`);
    else {
      const data = await request(QUERIES.collectionCreate, {
        input: { handle: c.handle, title: c.title, ruleSet: { appliedDisjunctively: false, rules: [c.rule] } },
      });
      failOn(data.collectionCreate.userErrors, `collectionCreate ${c.handle}`);
      id = data.collectionCreate.collection.id;
      done.collections.push(c.handle);
    }
    await publish(id, `collection ${c.handle}`);
  }
  return done;
}

/**
 * Sets the drop time and, unless schedule is false, takes the drop's products (tag `tag`) off the Online Store
 * and schedules them to be published there at the drop time. Returns a summary.
 */
export async function setDrop(request, { dropAt, tag = 'drop', schedule = true, now = new Date() }) {
  const at = parseDropAt(dropAt, now);
  const ctx = await request(QUERIES.shopAndPublications, { productQuery: `tag:${tag}` });
  const products = ctx.products.nodes;
  if (!products.length) throw new AdminError(`no products with the tag "${tag}"`);

  const def = await request(QUERIES.definitionCreate, {
    definition: {
      name: 'Drop time', namespace: NAMESPACE, key: DROP_KEY, type: 'date_time', ownerType: 'SHOP',
      description: 'When the merch drop opens. Set by the Merch Drop app.', access: { storefront: 'PUBLIC_READ' },
    },
  });
  failOn(def.metafieldDefinitionCreate.userErrors, 'metafieldDefinitionCreate', ['TAKEN']);

  const set = await request(QUERIES.metafieldsSet, {
    metafields: [{ ownerId: ctx.shop.id, namespace: NAMESPACE, key: DROP_KEY, type: 'date_time', value: at }],
  });
  failOn(set.metafieldsSet.userErrors, 'metafieldsSet');

  const scheduled = [];
  if (schedule) {
    const store = ctx.publications.nodes.find((p) => p.name === 'Online Store');
    if (!store) throw new AdminError('the store has no Online Store sales channel');
    for (const p of products) {
      const off = await request(QUERIES.unpublish, { id: p.id, input: [{ publicationId: store.id }] });
      failOn(off.publishableUnpublish.userErrors, `publishableUnpublish ${p.handle}`);
      const on = await request(QUERIES.publish, { id: p.id, input: [{ publicationId: store.id, publishDate: at }] });
      failOn(on.publishablePublish.userErrors, `publishablePublish ${p.handle}`);
      scheduled.push(p.handle);
    }
  }
  return { shop: ctx.shop.name, dropAt: at, previous: ctx.shop.metafield?.value ?? null, products: products.map((p) => p.handle), scheduled };
}

function unwrap(body, what) {
  if (body?.errors?.length || body?.errors?.graphQLErrors?.length) {
    const list = body.errors.graphQLErrors ?? body.errors;
    throw new AdminError(`${what}: ${list.map((e) => e.message).join('; ')}`);
  }
  if (body?.errors?.message) throw new AdminError(`${what}: ${body.errors.message}`);
  return body?.data ?? body;
}

/** A transport that uses an Admin API access token. */
export async function tokenTransport({ store, token, fetchApi }) {
  const { createAdminApiClient } = await import('@shopify/admin-api-client');
  const client = createAdminApiClient({ storeDomain: store, apiVersion: API_VERSION, accessToken: token, ...(fetchApi ? { customFetchApi: fetchApi } : {}) });
  return async (query, variables) => unwrap(await client.request(query, { variables }), 'Admin API');
}

/** A transport that runs `shopify app execute` (the app must be installed on the store, e.g. by `shopify app dev`). */
export function cliTransport({ store, appPath, run = spawnSync }) {
  return async (query, variables) => {
    const args = ['shopify', 'app', 'execute', '--store', store, '--path', appPath, '--json', '--no-input', '--version', API_VERSION,
      '--query', query.replace('#graphql', '').trim(), '--variables', JSON.stringify(variables ?? {})];
    const out = run('npx', args, { encoding: 'utf8', cwd: path.resolve(appPath, '..') });
    if (out.status !== 0) throw new AdminError(`shopify app execute failed: ${(out.stderr || out.stdout || '').trim().slice(0, 400)}`);
    return unwrap(JSON.parse(out.stdout), 'shopify app execute');
  };
}
