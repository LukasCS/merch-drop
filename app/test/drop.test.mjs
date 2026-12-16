// The countdown and button lock in assets/drop.js, run against a small fake page.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const themeCopy = fs.readFileSync(new URL('../../theme/assets/drop.js', import.meta.url), 'utf8');
const appCopy = fs.readFileSync(new URL('../extensions/drop-countdown/assets/drop.js', import.meta.url), 'utf8');

function load(storage = {}) {
  const root = { __merchDropNoStart: true, localStorage: { getItem: (k) => storage[k] ?? null } };
  vm.runInNewContext(themeCopy, { window: root, globalThis: root });
  return root.MerchDrop;
}

class El {
  constructor(attrs = {}, children = []) { this.attrs = { ...attrs }; this.children = children; this.disabled = 'disabled' in attrs; this.textContent = ''; }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  hasAttribute(k) { return k in this.attrs; }
  querySelector(sel) { return this.children.find((c) => c.hasAttribute(sel.slice(1, -1))) ?? null; }
}
const doc = (els) => ({ querySelectorAll: (sel) => els.filter((e) => e.hasAttribute(sel.slice(1, -1))) });

const DROP = 1800000000; // 2027-01-15T08:00:00Z in Unix seconds
const countdown = () => new El({ 'data-drop-countdown': '', 'data-drop-at': String(DROP), 'data-text-before': 'Drops in', 'data-text-live': 'The drop is live' },
  [new El({ 'data-drop-label': '' }), new El({ 'data-drop-time': '' })]);
const gate = (extra = {}) => new El({ 'data-drop-gate': '', 'data-drop-at': String(DROP), 'data-label-locked': 'Locked until the drop', 'data-label-ready': 'Add to cart', ...extra });

test('the theme and the app extension ship the same drop.js', () => assert.equal(appCopy, themeCopy));

test('time parts and label', () => {
  const D = load();
  assert.deepEqual({ ...D.parts(((2 * 24 + 3) * 3600 + 4 * 60 + 5) * 1000) }, { days: 2, hours: 3, minutes: 4, seconds: 5 });
  assert.equal(D.label(D.parts(3_725_000)), '01h 02m 05s');
  assert.equal(D.label(D.parts(90_061_000)), '1d 01h 01m 01s');
  assert.deepEqual({ ...D.parts(-5000) }, { days: 0, hours: 0, minutes: 0, seconds: 0 });
});

test('an empty or bad drop time means no drop is set', () => {
  const D = load();
  for (const v of ['', '  ', null, undefined, 'abc', '0', '-5']) assert.equal(D.dropTime(v), null, String(v));
  assert.equal(D.dropTime(String(DROP)), DROP * 1000);
  assert.equal(D.state(0, null), 'unset');
});

test('before the drop: countdown runs and the button is locked; at the drop time both switch', () => {
  const D = load();
  const c = countdown(); const b = gate();
  D.update(doc([c, b]), DROP * 1000 - 3_725_000);
  assert.equal(c.getAttribute('data-drop-state'), 'before');
  assert.equal(c.children[0].textContent, 'Drops in');
  assert.equal(c.children[1].textContent, '01h 02m 05s');
  assert.equal(b.disabled, true);
  assert.equal(b.textContent, 'Locked until the drop');
  D.update(doc([c, b]), DROP * 1000);
  assert.equal(c.getAttribute('data-drop-state'), 'live');
  assert.equal(c.children[0].textContent, 'The drop is live');
  assert.equal(c.children[1].textContent, '');
  assert.equal(b.disabled, false);
  assert.equal(b.textContent, 'Add to cart');
});

test('a sold-out button stays as the theme drew it, before and after the drop', () => {
  const D = load();
  const b = gate({ disabled: '', 'data-sold-out': '' });
  b.textContent = 'Sold out';
  D.update(doc([b]), DROP * 1000 + 1);
  assert.equal(b.disabled, true);
  assert.equal(b.textContent, 'Sold out');
});

test('the preview override in localStorage replaces the store time', () => {
  const D = load({ 'merch-drop-preview-drop-at': String((DROP + 3600) * 1000) });
  const b = gate();
  D.update(doc([b]), DROP * 1000 + 10);
  assert.equal(b.disabled, true, 'still locked: the preview moved the drop an hour later');
});
