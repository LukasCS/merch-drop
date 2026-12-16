/*
 * Local preview only; never part of the theme. It stands in for two things a static page cannot do:
 *  1. Shopify's Ajax cart API (POST /cart/add.js, GET /cart.js): the cart is kept in this browser's localStorage.
 *  2. Changing the drop time: the buttons in the preview bar move it for this browser only
 *     (drop.js reads the key merch-drop-preview-drop-at; a real store never sets it).
 */
(function () {
  'use strict';
  var data = window.MERCH_DROP_PREVIEW;
  var CART_KEY = 'merch-drop-preview-cart';
  var DROP_KEY = 'merch-drop-preview-drop-at';
  var realFetch = window.fetch ? window.fetch.bind(window) : null;

  function money(c) { return '$' + (c / 100).toFixed(2); }
  function loadItems() { try { return JSON.parse(localStorage.getItem(CART_KEY)) || []; } catch (e) { return []; } }
  function saveItems(items) { localStorage.setItem(CART_KEY, JSON.stringify(items)); }

  function cartJson() {
    var items = loadItems().map(function (it) {
      var v = data.variants[it.id];
      return { id: Number(it.id), quantity: it.quantity, product_title: v.product, variant_title: v.variant, url: v.url,
        final_price: v.price, final_line_price: v.price * it.quantity };
    });
    return {
      item_count: items.reduce(function (n, it) { return n + it.quantity; }, 0),
      total_price: items.reduce(function (n, it) { return n + it.final_line_price; }, 0),
      currency: 'USD', items: items
    };
  }

  function reply(status, body) {
    return Promise.resolve(new Response(JSON.stringify(body), { status: status, headers: { 'Content-Type': 'application/json' } }));
  }

  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : input.url;
    if (url === data.routes.cart_add_url + '.js') {
      var form = init && init.body;
      var id = String(form.get('id'));
      var qty = Math.max(1, parseInt(form.get('quantity') || '1', 10));
      var v = data.variants[id];
      if (!v) return reply(404, { status: 404, message: 'Cart Error', description: 'Cannot find variant' });
      if (!v.available) return reply(422, { status: 422, message: 'Cart Error', description: 'The product ‘' + v.product + ' - ' + v.variant + '’ is already sold out.' });
      var items = loadItems();
      var line = items.filter(function (it) { return String(it.id) === id; })[0];
      if (line) line.quantity += qty; else items.push({ id: id, quantity: qty });
      saveItems(items);
      return reply(200, { id: Number(id), quantity: line ? line.quantity : qty, product_title: v.product, variant_title: v.variant });
    }
    if (url === data.routes.cart_url + '.js') return reply(200, cartJson());
    return realFetch(input, init);
  };

  function renderCart(section) {
    var cart = cartJson();
    var t = data.text;
    if (!cart.item_count) return;
    var rows = cart.items.map(function (it, i) {
      return '<tr><td><a href="' + it.url + '"></a></td><td>' + money(it.final_price) + '</td>'
        + '<td><input type="number" name="updates[]" value="' + it.quantity + '" min="0" data-line="' + i + '" aria-label="' + t.quantity + '"></td>'
        + '<td>' + money(it.final_line_price) + '</td></tr>';
    }).join('');
    section.innerHTML = '<h1>' + t.title + '</h1><form id="cart-form" data-preview-cart-form>'
      + '<table class="cart__table"><thead><tr><th scope="col">' + t.item + '</th><th scope="col">' + t.price + '</th><th scope="col">'
      + t.quantity + '</th><th scope="col">' + t.total + '</th></tr></thead><tbody>' + rows + '</tbody></table>'
      + '<p class="cart__subtotal">' + t.subtotal + ': ' + money(cart.total_price) + '</p>'
      + '<button type="submit" name="checkout" class="button">' + t.checkout + '</button></form>';
    var links = section.querySelectorAll('tbody a');
    cart.items.forEach(function (it, i) { links[i].textContent = it.product_title + (it.variant_title === 'Default Title' ? '' : ' (' + it.variant_title + ')'); });
    section.querySelector('form').addEventListener('change', function (e) {
      var i = Number(e.target.getAttribute('data-line'));
      var items = loadItems();
      var q = Math.max(0, parseInt(e.target.value || '0', 10));
      if (q === 0) items.splice(i, 1); else items[i].quantity = q;
      saveItems(items);
      location.reload();
    });
    section.querySelector('form').addEventListener('submit', function (e) {
      e.preventDefault();
      var note = document.querySelector('[data-cart-note]');
      note.textContent = 'Checkout is not part of this preview. On the development store it is Shopify’s own checkout.';
      note.hidden = false;
    });
  }

  function dropLabel() {
    var el = document.querySelector('[data-preview-drop-label]');
    if (!el) return;
    var override = Number(localStorage.getItem(DROP_KEY));
    var at = override || data.dropAt;
    el.textContent = 'Drop time' + (override ? ' (moved in this preview)' : '') + ': '
      + new Date(at).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  }

  document.addEventListener('DOMContentLoaded', function () {
    var count = document.querySelector('[data-cart-count]');
    if (count) count.textContent = cartJson().item_count;
    var section = document.querySelector('[data-cart]');
    if (section) renderCart(section);
    dropLabel();
    var buttons = document.querySelectorAll('[data-preview-drop]');
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].addEventListener('click', function (e) {
        var what = e.currentTarget.getAttribute('data-preview-drop');
        if (what === 'store') localStorage.removeItem(DROP_KEY);
        else localStorage.setItem(DROP_KEY, String(what === 'live' ? Date.now() - 1000 : Date.now() + Number(what) * 1000));
        dropLabel();
        if (window.MerchDrop) window.MerchDrop.update(document, Date.now());
      });
    }
  });
})();
