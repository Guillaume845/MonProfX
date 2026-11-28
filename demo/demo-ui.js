/*
 * MonProfX demo mode: the bar at the bottom of the page.
 *
 * - one click login as a student, a tutor or an admin (fictional accounts)
 * - a demo clock with a "+24 h" button, to watch escrowed payments get
 *   released without waiting a day
 * - a reset button that restores the seed data
 */
(function () {
  "use strict";

  var api = window.MockApi;
  var personas = window.MonProfXSeed.personas;

  function loginAs(username) {
    var u = api.findUser(username);
    if (!u) return;
    // Same keys the real login (Connexion() in app.js) stores after /token.php
    localStorage.setItem("access_token", api.issueToken(u.username));
    localStorage.setItem("role", u.role);
    localStorage.setItem("username", u.username.toLowerCase());
    localStorage.setItem("first_name", u.first_name || "");
    localStorage.setItem("image", u.image || "");
    localStorage.setItem("last_name", u.last_name || "");
    localStorage.setItem("email", u.email || "");
    localStorage.setItem("is_admin", (api.db.administrateurs || []).indexOf(u.username) >= 0 ? "true" : "false");
    if (window.updateConnectedMenu) window.updateConnectedMenu();
    history.pushState(null, "", window.location.pathname);
    if (window.route) window.route();
    render();
  }

  function logout() {
    window.location.hash = "#disconnected";
  }

  function fmtClock(d) {
    var days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return days[d.getDay()] + " " + p(d.getDate()) + "/" + p(d.getMonth() + 1) + " " + p(d.getHours()) + ":" + p(d.getMinutes());
  }

  function currentLabel() {
    var username = localStorage.getItem("username");
    if (!username || !localStorage.getItem("access_token")) return "not logged in";
    var u = api.findUser(username);
    if (!u) return username;
    var role = (api.db.administrateurs || []).indexOf(u.username) >= 0 ? "admin" : u.role === "professor" ? "tutor" : "student";
    return (u.first_name || u.username) + " (" + role + ")";
  }

  var bar;

  function render() {
    if (!bar) return;
    bar.querySelector("[data-who]").textContent = currentLabel();
    bar.querySelector("[data-clock]").textContent = fmtClock(api.now());
    var offsetDays = Math.round((api.db.clockOffsetMs || 0) / 86400000);
    bar.querySelector("[data-offset]").textContent = offsetDays ? "(+" + offsetDays + " d)" : "";
  }

  function build() {
    bar = document.createElement("div");
    bar.id = "demo-bar";
    bar.innerHTML =
      '<div class="demo-bar-title"><strong>Demo mode</strong> <span class="demo-bar-sub">fake data, fake payments, nothing leaves your browser</span></div>' +
      '<div class="demo-bar-group"><span class="demo-bar-label">Log in as</span>' +
      '<button type="button" data-login="student">Student</button>' +
      '<button type="button" data-login="professor">Tutor</button>' +
      '<button type="button" data-login="admin">Admin</button>' +
      '<button type="button" data-logout class="demo-ghost">Log out</button>' +
      '<span class="demo-bar-who" data-who></span></div>' +
      '<div class="demo-bar-group"><span class="demo-bar-label">Clock</span>' +
      '<span class="demo-bar-clock" data-clock></span> <span class="demo-bar-offset" data-offset></span>' +
      '<button type="button" data-ff title="Move the demo clock forward by one day (runs the escrow release job)">+24 h</button>' +
      '<button type="button" data-reset class="demo-ghost" title="Restore the original demo data">Reset</button></div>' +
      '<button type="button" class="demo-bar-toggle" data-toggle aria-label="Collapse demo bar">&#9662;</button>';
    document.body.appendChild(bar);
    document.body.classList.add("has-demo-bar");

    bar.addEventListener("click", function (e) {
      var t = e.target.closest("button");
      if (!t) return;
      if (t.hasAttribute("data-login")) loginAs(personas[t.getAttribute("data-login")]);
      else if (t.hasAttribute("data-logout")) logout();
      else if (t.hasAttribute("data-ff")) {
        api.advanceClock(24 * 3600 * 1000);
        if (window.route) window.route();
      } else if (t.hasAttribute("data-reset")) {
        api.reset();
        ["access_token", "role", "username", "first_name", "last_name", "email", "image", "description", "is_admin"].forEach(function (k) {
          localStorage.removeItem(k);
        });
        window.location.hash = "";
        window.location.reload();
      } else if (t.hasAttribute("data-toggle")) {
        bar.classList.toggle("collapsed");
      }
    });

    api.onClockChange(render);
    window.addEventListener("hashchange", render);
    window.addEventListener("popstate", render);
    setInterval(render, 20000);
    render();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build);
  else build();

  // Small notice used where production would have sent an email (codes).
  function toast(html) {
    var t = document.createElement("div");
    t.className = "demo-toast";
    t.innerHTML = html + ' <button type="button" aria-label="Close">&times;</button>';
    t.querySelector("button").addEventListener("click", function () { t.remove(); });
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 15000);
  }

  window.MonProfXDemo = { loginAs: loginAs, render: render, toast: toast };
})();
