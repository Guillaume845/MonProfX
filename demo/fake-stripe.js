/*
 * MonProfX demo mode: stand-in for Stripe.js.
 *
 * In production the app loads https://js.stripe.com/v3/, mounts a Stripe
 * Payment Element and calls stripe.confirmPayment(). The PaymentIntent is
 * created with capture_method=manual, so the money is only authorized
 * (held) and captured later, after the lesson.
 *
 * The demo replaces Stripe.js with this object, which exposes the same
 * calls the app uses, draws a clearly fake card form and never contacts
 * Stripe. The mock backend then walks the payment through the same
 * escrow states as production.
 */
(function () {
  "use strict";

  function FakeElements() {}

  FakeElements.prototype.create = function () {
    return {
      mount: function (selector) {
        var el = typeof selector === "string" ? document.querySelector(selector) : selector;
        if (!el) return;
        el.innerHTML =
          '<div class="demo-card-form">' +
          '  <div class="demo-card-note">Demo card: no money moves, nothing is sent to Stripe.</div>' +
          '  <label>Card number<input value="4242 4242 4242 4242" readonly></label>' +
          '  <div class="demo-card-row">' +
          '    <label>Expiry<input value="12 / 34" readonly></label>' +
          '    <label>CVC<input value="123" readonly></label>' +
          "  </div>" +
          "</div>";
      },
    };
  };

  window.Stripe = function () {
    return {
      elements: function () {
        return new FakeElements();
      },
      confirmPayment: function () {
        return new Promise(function (resolve) {
          setTimeout(function () {
            resolve({
              paymentIntent: {
                id: "pi_demo_" + Math.random().toString(36).slice(2, 12),
                status: "requires_capture",
              },
            });
          }, 600);
        });
      },
    };
  };
})();
