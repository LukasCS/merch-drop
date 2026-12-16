/*
 * Adds to the cart without leaving the product page, through Shopify's Ajax cart API
 * (POST {cart_add_url}.js), then updates the count in the header.
 */
(function () {
  'use strict';
  var routes = window.merchDropRoutes || { cart_add_url: '/cart/add' };

  function note(text) {
    var el = document.querySelector('[data-cart-note]');
    if (!el) return;
    el.textContent = text;
    el.hidden = false;
    clearTimeout(note.timer);
    note.timer = setTimeout(function () { el.hidden = true; }, 3500);
  }

  document.addEventListener('submit', function (event) {
    var form = event.target.closest('[data-product-form]');
    if (!form) return;
    event.preventDefault();
    var button = form.querySelector('[data-add-button]');
    if (button && button.disabled) return;
    var data = new FormData(form);
    fetch(routes.cart_add_url + '.js', { method: 'POST', headers: { Accept: 'application/json' }, body: data })
      .then(function (r) { return r.json().then(function (body) { return { ok: r.ok, body: body }; }); })
      .then(function (res) {
        if (!res.ok) { note(res.body.description || res.body.message || 'Could not add to the cart'); return null; }
        note((button && button.getAttribute('data-label-added')) || 'Added to your cart');
        return fetch(routes.cart_url + '.js', { headers: { Accept: 'application/json' } }).then(function (r) { return r.json(); });
      })
      .then(function (cart) {
        if (!cart) return;
        var count = document.querySelector('[data-cart-count]');
        if (count) count.textContent = cart.item_count;
      })
      .catch(function () { note('Could not add to the cart'); });
  });
})();
