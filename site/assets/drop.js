/*
 * Merch Drop countdown. Used by the theme (assets/drop.js) and by the app's theme app extension
 * (extensions/drop-countdown/assets/drop.js); the two files are the same.
 *
 * [data-drop-countdown][data-drop-at]  shows the time left, then "The drop is live".
 * [data-drop-gate][data-drop-at]       a button that stays disabled with the locked label until the drop time.
 * data-drop-at holds Unix seconds (Liquid: metafield value | date: '%s'); empty means no drop time is set.
 */
(function (root) {
  'use strict';

  function parts(ms) {
    var s = Math.max(0, Math.floor(ms / 1000));
    return { days: Math.floor(s / 86400), hours: Math.floor((s % 86400) / 3600), minutes: Math.floor((s % 3600) / 60), seconds: s % 60 };
  }

  function dropTime(value) {
    if (value === undefined || value === null || String(value).trim() === '') return null;
    var n = Number(value);
    return isFinite(n) && n > 0 ? n * 1000 : null;
  }

  function state(nowMs, dropAtMs) {
    if (dropAtMs === null) return 'unset';
    return nowMs >= dropAtMs ? 'live' : 'before';
  }

  function pad(n) { return n < 10 ? '0' + n : String(n); }

  function label(p, units) {
    var u = units || ['d', 'h', 'm', 's'];
    var text = pad(p.hours) + u[1] + ' ' + pad(p.minutes) + u[2] + ' ' + pad(p.seconds) + u[3];
    return p.days > 0 ? p.days + u[0] + ' ' + text : text;
  }

  function override(el) {
    // The local preview page can move the drop time (see preview/preview.js); a store never sets this.
    try { var v = root.localStorage && root.localStorage.getItem('merch-drop-preview-drop-at'); return v ? Number(v) : null; } catch (e) { return null; }
  }

  function update(doc, nowMs) {
    var countdowns = doc.querySelectorAll('[data-drop-countdown]');
    for (var i = 0; i < countdowns.length; i++) {
      var el = countdowns[i];
      var at = override(el) || dropTime(el.getAttribute('data-drop-at'));
      var st = state(nowMs, at);
      el.setAttribute('data-drop-state', st);
      var labelEl = el.querySelector('[data-drop-label]');
      var timeEl = el.querySelector('[data-drop-time]');
      var units = (el.getAttribute('data-units') || 'd,h,m,s').split(',');
      if (labelEl) labelEl.textContent = el.getAttribute('data-text-' + (st === 'before' ? 'before' : st)) || labelEl.textContent;
      if (timeEl) timeEl.textContent = st === 'before' ? label(parts(at - nowMs), units) : '';
    }
    var gates = doc.querySelectorAll('[data-drop-gate]');
    for (var j = 0; j < gates.length; j++) {
      var b = gates[j];
      var gateAt = override(b) || dropTime(b.getAttribute('data-drop-at'));
      var soldOut = b.hasAttribute('data-sold-out');
      var locked = state(nowMs, gateAt) === 'before';
      if (!b.hasAttribute('data-drop-initial')) b.setAttribute('data-drop-initial', b.disabled ? 'disabled' : 'enabled');
      if (b.getAttribute('data-drop-initial') === 'disabled' || soldOut) continue; // sold out stays as the theme drew it
      b.disabled = locked;
      b.setAttribute('data-drop-state', locked ? 'before' : 'live');
      var text = b.getAttribute(locked ? 'data-label-locked' : 'data-label-ready');
      if (text) b.textContent = text;
    }
  }

  function start(doc) {
    update(doc, Date.now());
    root.setInterval(function () { update(doc, Date.now()); }, 1000);
  }

  var api = { parts: parts, dropTime: dropTime, state: state, label: label, update: update, start: start };
  root.MerchDrop = api;
  if (root.document && !root.__merchDropNoStart) {
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', function () { start(root.document); });
    else start(root.document);
  }
})(typeof window !== 'undefined' ? window : globalThis);
