// Admin API calls of the Merch Drop app, with the API replaced by a fake that records every request.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parse } from 'graphql';
import { AdminError, QUERIES, parseDropAt, productSetInput, seedProducts, setDrop } from '../lib/admin.mjs';

const catalog = JSON.parse(fs.readFileSync(new URL('../../data/products.json', import.meta.url), 'utf8'));
const NOW = new Date('2026-12-16T12:00:00Z');

function fakeStore(overrides = {}) {
  const calls = [];
  const replies = {
    MerchDropContext: () => ({
      shop: { id: 'gid://shopify/Shop/1', name: 'Merch Drop dev', metafield: null },
      publications: { nodes: [{ id: 'gid://shopify/Publication/9', name: 'Point of Sale' }, { id: 'gid://shopify/Publication/7', name: 'Online Store' }] },
      products: { nodes: [{ id: 'gid://shopify/Product/11', handle: 'comet-tail-tee' }, { id: 'gid://shopify/Product/12', handle: 'orbit-cap' }] },
    }),
    MerchDropDefinition: () => ({ metafieldDefinitionCreate: { createdDefinition: { id: 'gid://shopify/MetafieldDefinition/3' }, userErrors: [] } }),
    MerchDropSetTime: (v) => ({ metafieldsSet: { metafields: v.metafields, userErrors: [] } }),
    MerchDropUnpublish: () => ({ publishableUnpublish: { userErrors: [] } }),
    MerchDropSchedule: () => ({ publishablePublish: { userErrors: [] } }),
    MerchDropProduct: (v) => ({ productSet: { product: { id: 'gid://shopify/Product/1', handle: v.identifier.handle }, userErrors: [] } }),
    MerchDropPublications: () => ({ publications: { nodes: [{ id: 'gid://shopify/Publication/7', name: 'Online Store' }] } }),
    MerchDropCollection: () => ({ collectionByHandle: null }),
    MerchDropCollectionCreate: (v) => ({ collectionCreate: { collection: { id: 'gid://shopify/Collection/1', handle: v.input.handle }, userErrors: [] } }),
    ...overrides,
  };
  const request = async (query, variables) => {
    const name = query.match(/(?:query|mutation) (\w+)/)[1];
    calls.push({ name, variables });
    return replies[name](variables);
  };
  return { calls, request };
}

test('every GraphQL document parses', () => {
  for (const [key, doc] of Object.entries(QUERIES)) assert.doesNotThrow(() => parse(doc), key);
});

test('parseDropAt takes a future ISO time with a zone and refuses the rest', () => {
  assert.equal(parseDropAt('2027-01-15T17:00:00Z', NOW), '2027-01-15T17:00:00Z');
  assert.equal(parseDropAt('2027-01-15T14:00:00-03:00', NOW), '2027-01-15T17:00:00Z');
  assert.throws(() => parseDropAt('2027-01-15 17:00', NOW), AdminError);
  assert.throws(() => parseDropAt('2027-01-15T17:00:00', NOW), /zone|look like/);
  assert.throws(() => parseDropAt('2026-12-01T00:00:00Z', NOW), /not in the future/);
  assert.throws(() => parseDropAt('2027-02-31T00:00:00Z', NOW), AdminError);
});

test('set-drop sets the shop metafield and schedules each drop product on the Online Store', async () => {
  const { calls, request } = fakeStore();
  const result = await setDrop(request, { dropAt: '2027-01-15T17:00:00Z', now: NOW });
  assert.deepEqual(calls.map((c) => c.name), [
    'MerchDropContext', 'MerchDropDefinition', 'MerchDropSetTime',
    'MerchDropUnpublish', 'MerchDropSchedule', 'MerchDropUnpublish', 'MerchDropSchedule',
  ]);
  assert.equal(calls[0].variables.productQuery, 'tag:drop');
  assert.deepEqual(calls[2].variables.metafields, [{ ownerId: 'gid://shopify/Shop/1', namespace: 'merch_drop', key: 'drop_at', type: 'date_time', value: '2027-01-15T17:00:00Z' }]);
  assert.deepEqual(calls[4].variables, { id: 'gid://shopify/Product/11', input: [{ publicationId: 'gid://shopify/Publication/7', publishDate: '2027-01-15T17:00:00Z' }] });
  assert.equal(calls[1].variables.definition.access.storefront, 'PUBLIC_READ');
  assert.deepEqual(result.scheduled, ['comet-tail-tee', 'orbit-cap']);
});

test('an existing metafield definition (TAKEN) is not an error', async () => {
  const { request } = fakeStore({
    MerchDropDefinition: () => ({ metafieldDefinitionCreate: { createdDefinition: null, userErrors: [{ field: ['definition', 'key'], message: 'Key is in use', code: 'TAKEN' }] } }),
  });
  const result = await setDrop(request, { dropAt: '2027-01-15T17:00:00Z', now: NOW });
  assert.equal(result.dropAt, '2027-01-15T17:00:00Z');
});

test('other user errors stop the command with the message', async () => {
  const { calls, request } = fakeStore({
    MerchDropSetTime: () => ({ metafieldsSet: { metafields: [], userErrors: [{ field: ['metafields', '0', 'value'], message: 'Value is invalid', code: 'INVALID_VALUE' }] } }),
  });
  await assert.rejects(setDrop(request, { dropAt: '2027-01-15T17:00:00Z', now: NOW }), /metafieldsSet: Value is invalid/);
  assert.ok(!calls.some((c) => c.name === 'MerchDropSchedule'), 'nothing is scheduled after a failed metafieldsSet');
});

test('--no-schedule only sets the time', async () => {
  const { calls, request } = fakeStore();
  const result = await setDrop(request, { dropAt: '2027-01-15T17:00:00Z', schedule: false, now: NOW });
  assert.deepEqual(calls.map((c) => c.name), ['MerchDropContext', 'MerchDropDefinition', 'MerchDropSetTime']);
  assert.deepEqual(result.scheduled, []);
});

test('no drop products, or no Online Store, is an error before anything changes', async () => {
  const empty = fakeStore({ MerchDropContext: () => ({ shop: { id: 's', name: 'x', metafield: null }, publications: { nodes: [] }, products: { nodes: [] } }) });
  await assert.rejects(setDrop(empty.request, { dropAt: '2027-01-15T17:00:00Z', now: NOW }), /no products with the tag "drop"/);
  assert.equal(empty.calls.length, 1);
  const noStore = fakeStore({ MerchDropContext: () => ({ shop: { id: 's', name: 'x', metafield: null }, publications: { nodes: [] }, products: { nodes: [{ id: 'p', handle: 'h' }] } }) });
  await assert.rejects(setDrop(noStore.request, { dropAt: '2027-01-15T17:00:00Z', now: NOW }), /no Online Store/);
});

test('productSetInput: sized product gets one variant per size, single product gets the default variant', () => {
  const tee = productSetInput(catalog.products.find((p) => p.handle === 'comet-tail-tee'), catalog.vendor);
  assert.deepEqual(tee.identifier, { handle: 'comet-tail-tee' });
  assert.deepEqual(tee.input.productOptions[0].values.map((v) => v.name), ['S', 'M', 'L', 'XL']);
  assert.deepEqual(tee.input.variants[3], { optionValues: [{ optionName: 'Size', name: 'XL' }], price: '28.00', sku: 'NC-TEE-XL' });
  assert.deepEqual(tee.input.tags, ['drop', 'apparel']);
  const pin = productSetInput(catalog.products.find((p) => p.options.length === 0), catalog.vendor);
  assert.equal(pin.input.variants.length, 1);
  assert.equal(pin.input.variants[0].optionValues[0].name, 'Default Title');
  assert.equal(pin.input.vendor, 'Ninefold Comet');
});

test('seed creates every invented product, publishes the rest, and leaves the drop products for set-drop', async () => {
  const { calls, request } = fakeStore({
    MerchDropCollection: (v) => ({ collectionByHandle: v.handle === 'drop' ? { id: 'gid://shopify/Collection/5', handle: 'drop' } : null }),
  });
  const done = await seedProducts(request, catalog);
  assert.equal(done.products.length, catalog.products.length);
  assert.deepEqual(done.collections, ['drop (already there)', 'always-in-stock']);
  assert.deepEqual(done.waiting, ['comet-tail-tee', 'night-shift-hoodie', 'orbit-cap', 'tour-poster-2027']);
  assert.deepEqual(done.published, ['sticker-pack', 'ninefold-pin', 'collection drop', 'collection always-in-stock']);
  const publishes = calls.filter((c) => c.name === 'MerchDropSchedule');
  assert.ok(publishes.every((c) => c.variables.input[0].publicationId === 'gid://shopify/Publication/7' && !('publishDate' in c.variables.input[0])));
  assert.equal(publishes[2].variables.id, 'gid://shopify/Collection/5');
  const create = calls.find((c) => c.name === 'MerchDropCollectionCreate');
  assert.deepEqual(create.variables.input.ruleSet, { appliedDisjunctively: false, rules: [{ column: 'TAG', relation: 'EQUALS', condition: 'always' }] });
});
