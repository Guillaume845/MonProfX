/*
 * MonProfX demo mode: core of the in-browser fake backend.
 *
 * The real frontend talks to a PHP API at https://api.monprofx.fr through
 * $.ajax / $.post / $.get and fetch(). In demo mode this file is loaded right
 * after jQuery and before the app scripts. It intercepts every request whose
 * URL ends in ".php" and answers it in JavaScript, from a small database kept
 * in the visitor's localStorage. Nothing is ever sent over the network.
 *
 * Endpoint handlers live in handlers.js and register themselves with
 * MockApi.route(name, fn). Seed data lives in seed.js.
 */
(function () {
  "use strict";

  var STORAGE_KEY = "monprofx_demo_db_v1";
  var LATENCY_MS = 120; // small delay so loaders and spinners behave as in production

  // ---------------------------------------------------------------- database

  var db = null;

  function loadDb() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        db = JSON.parse(raw);
        return;
      }
    } catch (e) {
      console.warn("[demo] could not read saved demo data, starting fresh", e);
    }
    db = window.MonProfXSeed.build();
    saveDb();
  }

  function saveDb() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    } catch (e) {
      console.warn("[demo] could not save demo data", e);
    }
  }

  function resetDb() {
    localStorage.removeItem(STORAGE_KEY);
    db = window.MonProfXSeed.build();
    saveDb();
  }

  function nextId(table) {
    db._seq = db._seq || {};
    var rows = db[table] || [];
    var max = db._seq[table] || 0;
    rows.forEach(function (r) {
      if (Number(r.id) > max) max = Number(r.id);
    });
    db._seq[table] = max + 1;
    return max + 1;
  }

  // ------------------------------------------------------------------- clock
  // The demo has its own clock so a visitor can fast-forward through the
  // 24 hour escrow window instead of waiting a day.

  function now() {
    return new Date(Date.now() + (db.clockOffsetMs || 0));
  }

  function pad(n) {
    return (n < 10 ? "0" : "") + n;
  }

  // "YYYY-MM-DD HH:MM:SS" in local time, the format MariaDB returns
  function sqlDate(d) {
    d = d || now();
    return (
      d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) +
      " " + pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds())
    );
  }

  function parseSqlDate(s) {
    if (!s) return null;
    var m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
    if (!m) return null;
    return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  }

  var clockListeners = [];

  function advanceClock(ms) {
    db.clockOffsetMs = (db.clockOffsetMs || 0) + ms;
    if (window.MonProfXCron) window.MonProfXCron(api);
    saveDb();
    clockListeners.forEach(function (fn) {
      try { fn(); } catch (e) { console.warn(e); }
    });
  }

  // ---------------------------------------------------------------- sessions
  // access_token -> username. Tokens are random strings, like the real
  // OAuth2 bearer tokens, and are stored with the demo data.

  function issueToken(username) {
    var t = "demo_" + Math.random().toString(36).slice(2) + Date.now().toString(36);
    db.tokens = db.tokens || {};
    db.tokens[t] = username;
    saveDb();
    return t;
  }

  function userFromToken(token) {
    if (!token || !db.tokens) return null;
    var username = db.tokens[token];
    if (!username) return null;
    return findUser(username);
  }

  function findUser(username) {
    if (!username) return null;
    var u = String(username).toLowerCase();
    return (db.users || []).find(function (x) {
      return String(x.username).toLowerCase() === u;
    }) || null;
  }

  // ------------------------------------------------------------ request parsing

  function parseQuery(str, out) {
    out = out || {};
    if (!str) return out;
    String(str).replace(/^\?/, "").split("&").forEach(function (pair) {
      if (!pair) return;
      var i = pair.indexOf("=");
      var k = decodeURIComponent((i < 0 ? pair : pair.slice(0, i)).replace(/\+/g, " "));
      var v = i < 0 ? "" : decodeURIComponent(pair.slice(i + 1).replace(/\+/g, " "));
      addParam(out, k, v);
    });
    return out;
  }

  // PHP style: "a[]=1&a[]=2" becomes a = ["1","2"]; "a[x]=1" becomes a = {x:"1"}
  function addParam(out, k, v) {
    var m = k.match(/^([^\[]+)\[([^\]]*)\](.*)$/);
    if (!m) {
      out[k] = v;
      return;
    }
    var base = m[1], key = m[2], rest = m[3];
    if (key === "" && !rest) {
      if (!Array.isArray(out[base])) out[base] = [];
      out[base].push(v);
      return;
    }
    if (typeof out[base] !== "object" || out[base] === null) out[base] = {};
    if (rest) {
      var inner = out[base][key] || {};
      addParam(inner, key + rest, v);
      out[base][key] = inner[key];
    } else {
      out[base][key] = v;
    }
  }

  function readBody(body, out) {
    out = out || {};
    if (body == null) return out;
    if (typeof body === "string") {
      var trimmed = body.trim();
      if (trimmed.charAt(0) === "{") {
        try {
          var j = JSON.parse(trimmed);
          Object.keys(j).forEach(function (k) { out[k] = j[k]; });
          return out;
        } catch (e) { /* fall through */ }
      }
      return parseQuery(body, out);
    }
    if (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) {
      return parseQuery(body.toString(), out);
    }
    if (typeof FormData !== "undefined" && body instanceof FormData) {
      body.forEach(function (v, k) {
        addParam(out, k, v); // File objects are kept as is
      });
      return out;
    }
    if (typeof body === "object") {
      Object.keys(body).forEach(function (k) { out[k] = body[k]; });
    }
    return out;
  }

  function endpointName(u) {
    var m = String(u || "").match(/([A-Za-z0-9_]+\.php)(\?|#|$)/);
    return m ? m[1] : null;
  }

  // ----------------------------------------------------------------- routing

  var routes = {};

  function route(name, fn) {
    routes[name] = fn;
  }

  // Handlers return either a plain object (sent as 200 JSON) or
  // reply(status, body) for errors.
  function reply(status, body) {
    return { __reply: true, status: status, body: body };
  }

  function dispatch(name, params, headers) {
    var fn = routes[name];
    var token = params.access_token;
    if (!token && headers) {
      var auth = headers.Authorization || headers.authorization || "";
      var m = String(auth).match(/Bearer\s+(.+)/i);
      if (m) token = m[1];
    }
    var ctx = {
      params: params,
      token: token,
      user: userFromToken(token),
    };
    var result;
    if (!fn) {
      console.info("[demo] no mock for " + name + ", answering success");
      result = { success: true, demo: true };
    } else {
      try {
        result = fn(ctx, api);
      } catch (e) {
        console.error("[demo] mock for " + name + " failed", e);
        result = reply(500, { success: false, error: "Erreur interne (démo)" });
      }
    }
    saveDb();
    if (result && result.__reply) return { status: result.status, body: result.body };
    return { status: 200, body: result === undefined ? { success: true } : result };
  }

  // ------------------------------------------------- jQuery transport hook

  function installJqueryTransport($) {
    $.ajaxTransport("+*", function (options) {
      var name = endpointName(options.url);
      if (!name) return; // templates, svg, app.env: let jQuery load them normally
      return {
        send: function (headers, complete) {
          var params = {};
          var q = String(options.url).split("?")[1];
          if (q) parseQuery(q.split("#")[0], params);
          readBody(options.data, params);
          setTimeout(function () {
            var res = dispatch(name, params, headers);
            var text = typeof res.body === "string" ? res.body : JSON.stringify(res.body);
            complete(
              res.status,
              res.status >= 400 ? "error" : "success",
              { text: text },
              "Content-Type: application/json; charset=utf-8"
            );
          }, LATENCY_MS);
        },
        abort: function () {},
      };
    });
  }

  // --------------------------------------------------------- fetch hook

  var realFetch = window.fetch ? window.fetch.bind(window) : null;

  window.fetch = function (input, init) {
    var u = typeof input === "string" ? input : input && input.url;
    var name = endpointName(u);
    if (!name) return realFetch(input, init);
    init = init || {};
    var params = {};
    var q = String(u).split("?")[1];
    if (q) parseQuery(q.split("#")[0], params);
    readBody(init.body, params);
    var headers = {};
    if (init.headers) {
      if (typeof Headers !== "undefined" && init.headers instanceof Headers) {
        init.headers.forEach(function (v, k) { headers[k] = v; });
      } else {
        headers = init.headers;
      }
    }
    return new Promise(function (resolve) {
      setTimeout(function () {
        var res = dispatch(name, params, headers);
        resolve(
          new Response(JSON.stringify(res.body), {
            status: res.status,
            headers: { "Content-Type": "application/json; charset=utf-8" },
          })
        );
      }, LATENCY_MS);
    });
  };

  if (navigator.sendBeacon) {
    var realBeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function (u, data) {
      var name = endpointName(u);
      if (!name) return realBeacon(u, data);
      var params = {};
      if (typeof Blob !== "undefined" && data instanceof Blob) {
        data.text().then(function (t) { dispatch(name, readBody(t, params), {}); });
      } else {
        dispatch(name, readBody(data, params), {});
      }
      return true;
    };
  }

  // ------------------------------------------------------------ public api

  var api = {
    get db() { return db; },
    save: saveDb,
    reset: resetDb,
    nextId: nextId,
    now: now,
    sqlDate: sqlDate,
    parseSqlDate: parseSqlDate,
    advanceClock: advanceClock,
    onClockChange: function (fn) { clockListeners.push(fn); },
    issueToken: issueToken,
    findUser: findUser,
    route: route,
    reply: reply,
  };

  window.MockApi = api;

  loadDb();
  if (window.jQuery) installJqueryTransport(window.jQuery);
  else console.error("[demo] mock-core.js must be loaded after jQuery");
})();
