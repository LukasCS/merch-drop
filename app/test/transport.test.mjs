// The two ways the app reaches a store, with the network and the Shopify CLI replaced by fakes.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { AdminError, QUERIES, cliTransport, tokenTransport } from '../lib/admin.mjs';

test('token transport posts to the Admin GraphQL endpoint of the pinned API version with the token header', async () => {
  const seen = [];
  const fetchApi = async (url, init) => {
    seen.push({ url: String(url), init });
    return new Response(JSON.stringify({ data: { shop: { id: 'gid://shopify/Shop/1' } } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const request = await tokenTransport({ store: 'merch-drop-dev.myshopify.com', token: 'shpat_test_only', fetchApi });
  const data = await request(QUERIES.shopAndPublications, { productQuery: 'tag:drop' });
  assert.deepEqual(data, { shop: { id: 'gid://shopify/Shop/1' } });
  assert.equal(seen[0].url, 'https://merch-drop-dev.myshopify.com/admin/api/2026-10/graphql.json');
  const headers = new Headers(seen[0].init.headers);
  assert.equal(headers.get('X-Shopify-Access-Token'), 'shpat_test_only');
  const body = JSON.parse(seen[0].init.body);
  assert.match(body.query, /query MerchDropContext/);
  assert.deepEqual(body.variables, { productQuery: 'tag:drop' });
});

test('token transport turns GraphQL errors into an AdminError', async () => {
  const fetchApi = async () => new Response(JSON.stringify({ errors: [{ message: 'Access denied for metafieldsSet field.' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  const request = await tokenTransport({ store: 'merch-drop-dev.myshopify.com', token: 't', fetchApi });
  await assert.rejects(request(QUERIES.metafieldsSet, { metafields: [] }), (e) => e instanceof AdminError && /Access denied/.test(e.message));
});

test('CLI transport runs shopify app execute with the store, query and variables, and reads its JSON', async () => {
  const runs = [];
  const run = (cmd, args, opts) => { runs.push({ cmd, args, opts }); return { status: 0, stdout: JSON.stringify({ data: { shop: { name: 'Merch Drop dev' } } }), stderr: '' }; };
  const request = cliTransport({ store: 'merch-drop-dev.myshopify.com', appPath: '/work/merch-drop/app', run });
  const data = await request(QUERIES.shopAndPublications, { productQuery: 'tag:drop' });
  assert.deepEqual(data, { shop: { name: 'Merch Drop dev' } });
  const { cmd, args, opts } = runs[0];
  assert.equal(cmd, 'npx');
  assert.deepEqual(args.slice(0, 3), ['shopify', 'app', 'execute']);
  const flag = (f) => args[args.indexOf(f) + 1];
  assert.equal(flag('--store'), 'merch-drop-dev.myshopify.com');
  assert.equal(flag('--path'), '/work/merch-drop/app');
  assert.equal(flag('--version'), '2026-10');
  assert.ok(args.includes('--json') && args.includes('--no-input'));
  assert.ok(!flag('--query').includes('#graphql'));
  assert.deepEqual(JSON.parse(flag('--variables')), { productQuery: 'tag:drop' });
  assert.equal(opts.cwd, path.resolve('/work/merch-drop/app', '..'));
});

test('CLI transport also accepts output without a data wrapper, and reports a failed run', async () => {
  const ok = cliTransport({ store: 's.myshopify.com', appPath: '/a/app', run: () => ({ status: 0, stdout: '{"shop":{"name":"x"}}', stderr: '' }) });
  assert.deepEqual(await ok(QUERIES.shopAndPublications, {}), { shop: { name: 'x' } });
  const bad = cliTransport({ store: 's.myshopify.com', appPath: '/a/app', run: () => ({ status: 1, stdout: '', stderr: 'The app is not installed on s.myshopify.com' }) });
  await assert.rejects(bad(QUERIES.shopAndPublications, {}), /not installed/);
});
