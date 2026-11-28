/*
 * MonProfX demo mode: endpoint handlers.
 *
 * Each handler reproduces what the matching PHP endpoint returned in
 * production (same keys, same French messages, same HTTP status codes),
 * reading and writing the in-browser database instead of MariaDB.
 * Emails, push notifications and real Stripe calls are skipped.
 */
(function () {
  "use strict";

  var M = window.MockApi;
  var R = M.reply;
  var route = M.route;

  // ------------------------------------------------------------- helpers

  function db() { return M.db; }
  function lc(s) { return String(s == null ? "" : s).toLowerCase(); }
  function same(a, b) { return lc(a) === lc(b); }
  function str(v) { return v == null ? null : String(v); }

  function isAdmin(username) {
    return (db().administrateurs || []).some(function (a) { return same(a, username); });
  }

  // The real endpoints disagree on how they report a bad token; each
  // handler passes the exact status and message its PHP file used.
  function needUser(ctx, status, message) {
    if (ctx.user) return null;
    return R(status, { success: false, error: message });
  }

  var TOKEN_FR = "Token d'accès invalide ou expiré";
  var TOKEN_EN = "Invalid or expired token";

  function profCourses(username) {
    return db().prof_courses.filter(function (c) { return same(c.username, username); });
  }

  function payments() { return db().payments; }

  function paymentsBetween(student, prof, statuses) {
    return payments().filter(function (p) {
      return same(p.student_username, student) && same(p.professor_username, prof) &&
        (!statuses || statuses.indexOf(lc(p.status)) >= 0);
    });
  }

  function profStats(username) {
    var likes = 0, dislikes = 0;
    db().professor_ratings.forEach(function (r) {
      if (!same(r.professor_username, username)) return;
      if (Number(r.rating) === 1) likes++;
      if (Number(r.rating) === -1) dislikes++;
    });
    var lapins = 0, given = 0;
    payments().forEach(function (p) {
      if (!same(p.professor_username, username)) return;
      if (p.status === "refunded" || p.status === "partial_refund") lapins++;
      if (p.status === "completed") given++;
    });
    return {
      likes_count: likes,
      dislikes_count: dislikes,
      lapins_count: lapins,
      courses_given_count: given,
      hidden_score: given + 2 * likes - 4 * dislikes,
    };
  }

  var FR_DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
  var DAY_ORDER = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];

  function frDateAvecJour(sql) {
    var d = M.parseSqlDate(sql);
    if (!d) return sql;
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return FR_DAYS[d.getDay()] + " " + p(d.getDate()) + "/" + p(d.getMonth() + 1) + "/" + d.getFullYear();
  }

  function planningOf(username) {
    return db().planning
      .filter(function (p) { return same(p.username, username) && Number(p.is_available) === 1; })
      .sort(function (a, b) {
        return DAY_ORDER.indexOf(a.day_of_week) - DAY_ORDER.indexOf(b.day_of_week) ||
          String(a.start_time).localeCompare(String(b.start_time));
      });
  }

  function addAdminTask(actor, payload) {
    db().admin_tasks.push({
      id: M.nextId("admin_tasks"),
      actor_username: actor,
      type: "professor_profile_update",
      payload: JSON.stringify(payload),
      status: "pending",
      created_at: M.sqlDate(),
      decided_at: null,
    });
  }

  function isProfRole(role) {
    return ["professor", "professeur", "prof"].indexOf(lc(role)) >= 0;
  }

  // ------------------------------------------------------- auth & signup

  route("token.php", function (ctx) {
    var p = ctx.params;
    var login = String(p.username || "").trim();
    if (!login || !p.password) {
      return { error: "invalid_request", error_description: 'Missing parameters: "username" and "password" required' };
    }
    var u = null;
    if (login.indexOf("@") >= 0) {
      u = db().users.find(function (x) { return same(x.email, login); });
    } else {
      u = M.findUser(login);
    }
    if (!u || u.password !== p.password) {
      return { error: "invalid_grant", error_description: "Invalid username and password combination" };
    }
    return {
      access_token: M.issueToken(u.username),
      expires_in: 86400,
      token_type: "Bearer",
      scope: null,
      refresh_token: "demo_refresh_" + Math.random().toString(36).slice(2),
      role: u.role,
      username: u.username,
      first_name: u.first_name,
      last_name: u.last_name,
      image: u.image,
      description: u.description,
      is_admin: isAdmin(u.username),
    };
  });

  route("userExists.php", function (ctx) {
    var name = String(ctx.params.username || "").trim();
    if (!name) return R(400, { success: false, error: "username manquant" });
    var exists = db().users.some(function (u) { return same(u.username, name) || same(u.email, name); });
    return { success: true, exists: exists };
  });

  route("getUsernameByEmail.php", function (ctx) {
    var email = String(ctx.params.email || "").trim();
    if (!email) return R(400, { success: false, error: "email manquant" });
    var u = db().users.find(function (x) { return same(x.email, email); });
    return { success: true, username: u ? u.username : null };
  });

  route("checkProfessorEmail.php", function (ctx) {
    var email = String(ctx.params.email || "").trim();
    if (!email) return { error: "Vous n'avez pas mis d'email" };
    // Production checked a whitelist of Polytechnique addresses. The demo
    // accepts any @polytechnique.edu address.
    return { allowed: /@polytechnique\.edu$/i.test(email) };
  });

  // Two steps, like production: form check then a 6 digit code sent by
  // email. In the demo the code is shown on screen instead of emailed.
  route("register.php", function (ctx) {
    var p = ctx.params;
    var login = lc(String(p.login || "").trim());
    if (!login) return { error: "Vous n'avez pas mis de login" };
    db().email_verification = db().email_verification || [];

    if (p.verification_code) {
      var v = db().email_verification.find(function (x) { return same(x.username, login); });
      if (!v || String(v.code) !== String(p.verification_code).trim()) {
        if (v) {
          v.attempts = (v.attempts || 0) + 1;
          if (v.attempts >= 5) {
            db().email_verification = db().email_verification.filter(function (x) { return x !== v; });
            return { error: "Trop de tentatives. Veuillez recommencer votre inscription.", too_many_attempts: true };
          }
        }
        return { error: "Code invalide ou expiré" };
      }
      if (db().users.some(function (u) { return same(u.email, v.email); })) {
        return { error: "Cette adresse email est déjà utilisée par un compte existant" };
      }
      db().users.push({
        username: v.username,
        password: v.password,
        role: v.role,
        first_name: v.prenom,
        last_name: v.nom,
        email: v.email,
        phone: v.phone || "",
        location: "",
        image: "svg/avatar-default.svg",
        description: null,
      });
      db().email_verification = db().email_verification.filter(function (x) { return x !== v; });
      return { success: "Compte créé avec succès", login: v.username, username_changed: false };
    }

    var fields = [["mdp1", "mot de passe"], ["mdp2", "confirmation du mot de passe"], ["nom", "nom"], ["prénom", "prénom"], ["email", "email"], ["role", "role"]];
    for (var i = 0; i < fields.length; i++) {
      if (!String(p[fields[i][0]] || "").trim()) return { error: "Vous n'avez pas mis de " + fields[i][1] };
    }
    if (String(p.mdp1).length < 8) return { error: "Le mot de passe doit contenir au minimum 8 caractères" };
    if (p.mdp1 !== p.mdp2) return { error: "Les mots de passe ne correspondent pas" };
    var role = lc(p.role) === "professeur" ? "professor" : lc(p.role);
    if (role !== "student" && role !== "professor") return { error: "Rôle invalide" };
    if (role === "professor" && !/@polytechnique\.edu$/i.test(p.email)) {
      return { error: "Seuls les polytechniciens peuvent s'inscrire comme professeurs. Veuillez saisir une adresse email autorisée." };
    }
    if (db().users.some(function (u) { return same(u.email, p.email); })) {
      return { error: "Un compte existe déjà avec cette adresse email" };
    }
    var original = login, n = 0;
    while (M.findUser(login)) { n++; login = original + n; }
    var code = String(Math.floor(100000 + Math.random() * 900000));
    db().email_verification = db().email_verification.filter(function (x) { return !same(x.username, login); });
    db().email_verification.push({
      username: login, email: p.email, code: code, password: p.mdp1,
      nom: p.nom, prenom: p["prénom"], phone: p.phone, role: role, attempts: 0,
    });
    if (window.MonProfXDemo && window.MonProfXDemo.toast) {
      window.MonProfXDemo.toast("Demo: no email is sent. Your verification code is <b>" + code + "</b>.");
    }
    return {
      verification_sent: true,
      message: "Code de vérification envoyé",
      ttl_seconds: 600,
      login: login,
      original_login: original,
      username_changed: login !== original,
    };
  });

  route("forgotPassword.php", function (ctx) {
    var u = M.findUser(String(ctx.params.username || "").trim());
    if (!ctx.params.username || !ctx.params.email) return R(400, { success: false, error: "Nom d'utilisateur et email requis" });
    if (!u || !same(u.email, String(ctx.params.email).trim())) return R(404, { success: false, error: "Utilisateur ou email non trouvé" });
    var code = String(Math.floor(100000 + Math.random() * 900000));
    db().password_reset = [{ username: u.username, reset_code: code, used: 0 }];
    if (window.MonProfXDemo && window.MonProfXDemo.toast) {
      window.MonProfXDemo.toast("Demo: no email is sent. Your reset code is <b>" + code + "</b>.");
    }
    return { success: true, message: "Code de réinitialisation envoyé à votre email" };
  });

  route("resetPassword.php", function (ctx) {
    var p = ctx.params;
    if (!p.username || !p.reset_code || !p.new_password) return R(400, { success: false, error: "Paramètres manquants" });
    if (String(p.new_password).length < 8) return R(400, { success: false, error: "Le mot de passe doit contenir au moins 8 caractères" });
    var r = (db().password_reset || []).find(function (x) { return same(x.username, p.username) && x.reset_code === String(p.reset_code).trim() && !x.used; });
    if (!r) return R(400, { success: false, error: "Code invalide ou expiré" });
    M.findUser(p.username).password = p.new_password;
    r.used = 1;
    return { success: true, message: "Mot de passe réinitialisé avec succès" };
  });

  route("deleteAccount.php", function (ctx) {
    var e = needUser(ctx, 401, TOKEN_FR); if (e) return e;
    var u = lc(ctx.user.username);
    var d = db();
    var mine = function (field) { return function (r) { return !same(r[field], u); }; };
    d.messages = d.messages.filter(function (m) { return !same(m.sender_username, u) && !same(m.receiver_username, u); });
    d.conversations = d.conversations.filter(function (c) { return !same(c.prof_username, u) && !same(c.student_username, u); });
    d.payments = d.payments.filter(function (p) { return !same(p.professor_username, u) && !same(p.student_username, u); });
    ["professor_ratings", "professor_comments", "professor_reports"].forEach(function (t) {
      d[t] = d[t].filter(function (r) { return !same(r.professor_username, u) && !same(r.student_username, u); });
    });
    d.requests = d.requests.filter(mine("username"));
    d.prof_courses = d.prof_courses.filter(mine("username"));
    d.eleve_matieres = d.eleve_matieres.filter(mine("username"));
    d.users = d.users.filter(mine("username"));
    return { success: true };
  });

  route("storeFirebaseToken.php", function () {
    return { success: "Token stocké avec succès" };
  });

  route("trackVisit.php", function (ctx) {
    var p = ctx.params;
    db().site_visits.push({
      visited_at: M.sqlDate(),
      path: p.path || "#index",
      referrer: p.referrer || null,
      utm_source: p.utm_source || null,
      utm_medium: p.utm_medium || null,
      utm_campaign: p.utm_campaign || null,
    });
    // keep the demo database small
    if (db().site_visits.length > 3000) db().site_visits.splice(0, db().site_visits.length - 3000);
    return { success: true };
  });

  // ------------------------------------------------- catalogue & profiles

  route("matieres.php", function () {
    return db().courses.slice().sort(function (a, b) { return a.localeCompare(b, "fr"); });
  });

  route("offresCours.php", function () {
    var byProf = {};
    var order = [];
    db().prof_courses.forEach(function (c) {
      var key = lc(c.username);
      if (!byProf[key]) {
        var u = M.findUser(c.username) || {};
        byProf[key] = Object.assign(
          {
            username: c.username,
            first_name: u.first_name,
            last_name: u.last_name,
            image: u.image,
            location: u.location,
            email: u.email,
            courses: [],
          },
          profStats(c.username)
        );
        order.push(key);
      }
      var forme = c.forme_cours || "présentiel";
      byProf[key].courses.push({
        id: String(c.id),
        course: c.course,
        tarif: String(c.tarif),
        forme_cours: forme,
        is_distanciel: forme === "distanciel",
      });
    });
    var profs = order.map(function (k) {
      var p = byProf[k];
      // The template's request buttons use {{../username}} and friends.
      // mustache.js has no "../" syntax, so it looks these up as literal
      // keys; providing them keeps the buttons filled in.
      p["../username"] = p.username;
      p["../first_name"] = p.first_name;
      p["../email"] = p.email;
      p["../location"] = p.location;
      return p;
    });
    profs.sort(function (a, b) {
      return b.hidden_score - a.hidden_score || String(a.first_name).localeCompare(String(b.first_name), "fr");
    });
    return { prof: profs };
  });

  route("profilDetails.php", function (ctx) {
    var target = ctx.params.target_username || ctx.params.username;
    var viewer = ctx.user ? ctx.user.username : null;
    var viewerAdmin = viewer ? isAdmin(viewer) : false;
    var meta = { isSelf: !!viewer && same(viewer, target), viewer_is_admin: viewerAdmin };
    if (!target) return { error: "Paramètres manquants" };
    var u = M.findUser(target);
    if (!u) return Object.assign({ error: "Utilisateur introuvable", hasPaymentAccess: false }, meta);

    var info = {
      username: u.username,
      first_name: u.first_name,
      last_name: u.last_name,
      email: u.email,
      role: u.role,
      image: u.image,
      description: u.description,
      location: u.location,
      phone: u.phone,
    };
    if (u.role === "professor") {
      info.courses = profCourses(u.username).map(function (c) { return c.course; });
      Object.assign(info, profStats(u.username));
      var comments = db().professor_comments
        .filter(function (c) { return same(c.professor_username, u.username); })
        .sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); })
        .slice(0, 20)
        .map(function (c) {
          var s = M.findUser(c.student_username) || {};
          return {
            comment_id: Number(c.id),
            comment: c.comment,
            created_at: frDateAvecJour(c.created_at),
            student_first_name: s.first_name || c.student_username || "Élève",
            student_image: s.image || null,
            viewer_is_admin: viewerAdmin,
            professor_username: target,
          };
        });
      info.comments = comments;
      info.has_comments = comments.length > 0;
    } else {
      info.courses = db().eleve_matieres.filter(function (m) { return same(m.username, u.username); }).map(function (m) { return m.course; });
      info.courses_validated_count = payments().filter(function (p) { return same(p.student_username, u.username) && p.status === "completed"; }).length;
      info.cancelled_courses_count = payments().filter(function (p) { return same(p.student_username, u.username) && (p.status === "refunded" || p.status === "partial_refund"); }).length;
    }
    info.planning = planningOf(u.username).map(function (p) {
      return { day_of_week: p.day_of_week, start_time: String(p.start_time).slice(0, 5), end_time: String(p.end_time).slice(0, 5) };
    });
    info.viewer_is_admin = viewerAdmin;

    var paid = !!viewer && payments().some(function (p) {
      return (p.status === "held" || p.status === "completed") &&
        ((same(p.student_username, viewer) && same(p.professor_username, target)) ||
         (same(p.student_username, target) && same(p.professor_username, viewer)));
    });
    // Production meant to strip private fields here (the template hides them
    // too). The demo does strip them for viewers without access.
    var access = viewerAdmin || meta.isSelf || paid;
    if (!access) {
      info.email = "";
      info.phone = "";
    }
    return Object.assign({ detailUser: [info], hasPaymentAccess: access }, meta);
  });

  route("getAvailability.php", function (ctx) {
    var e = needUser(ctx, 401, "Token invalide ou expiré"); if (e) return e;
    var name = ctx.params.professor_username;
    if (!name) return { error: "Nom d'utilisateur du professeur requis" };
    var u = M.findUser(name);
    if (!u) return { error: "Utilisateur introuvable" };
    var slots = db().planning
      .filter(function (p) { return same(p.username, name) && Number(p.is_available) === 1; })
      .sort(function (a, b) { return a.day_of_week.localeCompare(b.day_of_week) || a.start_time.localeCompare(b.start_time); })
      .map(function (p) { return { day_of_week: p.day_of_week, start_time: p.start_time, end_time: p.end_time, is_available: "1" }; });
    return { success: true, availability: slots, professor_name: u.first_name + " " + u.last_name };
  });

  route("galerie.php", function () {
    return { galerie: [] };
  });

  // ------------------------------------------------------ profile editing

  route("upload.php", function (ctx) {
    if (!ctx.user) return { error: TOKEN_EN };
    if (ctx.params.username && !same(ctx.params.username, ctx.user.username)) return { error: "Sender mismatch (unauthorized)" };
    var img = ctx.params.image;
    if (isProfRole(ctx.user.role)) {
      addAdminTask(ctx.user.username, {
        field: "image", old_image: ctx.user.image, new_image: img,
        old_len: String(ctx.user.image || "").length, new_len: String(img || "").length,
      });
      return { success: "Image soumise pour validation par un administrateur." };
    }
    ctx.user.image = img;
    return { success: "Image uploadée avec succès !" };
  });

  route("uploadCV.php", function () {
    return { success: true, message: "CV téléversé avec succès ! (démo : le fichier n'est pas conservé)" };
  });

  route("ModifierDescription.php", function (ctx) {
    if (!ctx.user) return { error: TOKEN_EN };
    var desc = String(ctx.params.description || "");
    if (desc.length > 2000) return { error: "Données incorrectes ou description trop longue (max 2000 caractères)" };
    if (isProfRole(ctx.user.role)) {
      addAdminTask(ctx.user.username, { field: "description", old: ctx.user.description, new: desc, length: desc.length });
      return { success: "Description soumise pour validation par un administrateur." };
    }
    ctx.user.description = desc;
    return { success: "Description mise à jour avec succès !" };
  });

  function locationHandler(ctx, proModeration, tokenStatus) {
    if (!ctx.user) return tokenStatus === 200 ? { error: TOKEN_EN } : R(401, { error: TOKEN_EN });
    if (!same(ctx.params.username, ctx.user.username)) return R(403, { error: "Utilisateur non autorisé" });
    var loc = String(ctx.params.location || "");
    if (loc.length > 255) return R(400, { error: "Localisation trop longue (255 caractères max)." });
    if (proModeration && isProfRole(ctx.user.role)) {
      addAdminTask(ctx.user.username, { field: "location", old: ctx.user.location, new: loc, length: loc.length });
      return { success: "Localisation soumise pour validation par un administrateur." };
    }
    if (ctx.user.location === loc) return { error: "Aucune mise à jour effectuée (utilisateur introuvable ou valeur identique)." };
    ctx.user.location = loc;
    return { success: true, message: "Localisation mise à jour." };
  }

  route("ModifierLocation.php", function (ctx) { return locationHandler(ctx, true, 200); });
  route("updateLocation.php", function (ctx) { return locationHandler(ctx, false, 401); });

  route("updatePhone.php", function (ctx) {
    if (!ctx.user) return R(401, { error: TOKEN_EN });
    if (!same(ctx.params.username, ctx.user.username)) return R(403, { error: "Utilisateur non autorisé" });
    var phone = String(ctx.params.phone || "");
    if (!/^\d{8,15}$/.test(phone)) return R(400, { error: "Numéro invalide (8-15 chiffres requis)" });
    ctx.user.phone = phone;
    return { success: true, message: "Numéro de téléphone mis à jour." };
  });

  route("getPendingProfileEdit.php", function (ctx) {
    if (!ctx.user) return R(401, { error: TOKEN_EN });
    var field = ctx.params.field;
    if (!ctx.params.username || (field !== "location" && field !== "description")) return R(400, { error: "Paramètres manquants ou invalides" });
    var tasks = db().admin_tasks.filter(function (t) {
      if (t.status !== "pending" || !same(t.actor_username, ctx.params.username)) return false;
      try { return JSON.parse(t.payload).field === field; } catch (e) { return false; }
    });
    if (!tasks.length) return { pending: false };
    var pl = JSON.parse(tasks[tasks.length - 1].payload);
    return { pending: true, proposed: pl.new, old: pl.old, length: pl.length };
  });

  route("modifierTarif.php", function (ctx) {
    if (!ctx.user) return { error: TOKEN_EN };
    var p = ctx.params;
    if (p.username && !same(p.username, ctx.user.username)) return { error: "Sender mismatch (unauthorized)" };
    if (!p.coursID) return { error: "ID du cours manquant" };
    if (p.tarif === "" || isNaN(Number(p.tarif))) return { error: "Tarif invalide" };
    if (p.forme_cours && p.forme_cours !== "présentiel" && p.forme_cours !== "distanciel") return { error: "Forme de cours invalide" };
    var c = db().prof_courses.find(function (x) { return String(x.id) === String(p.coursID); });
    if (!c) return { error: "Aucun cours trouvé avec l'ID: " + p.coursID };
    c.tarif = String(p.tarif);
    if (p.forme_cours) c.forme_cours = p.forme_cours;
    return { success: true, message: "Cours mis à jour avec succès" };
  });

  // ------------------------------------------------------------ feedback

  function studentPaid(student, prof, statuses) {
    return paymentsBetween(student, prof, statuses).length > 0;
  }

  route("rateProfessor.php", function (ctx) {
    var e = needUser(ctx, 401, TOKEN_FR); if (e) return e;
    var p = ctx.params;
    var rating = Number(p.rating);
    if (!p.professor_username || p.rating === undefined) return R(400, { error: "Paramètres manquants" });
    if ([-1, 0, 1].indexOf(rating) < 0) return R(400, { error: "Valeur rating invalide" });
    if (ctx.user.role !== "student") return R(403, { error: "Seuls les élèves peuvent noter un professeur" });
    if (rating === 1 && !studentPaid(ctx.user.username, p.professor_username, ["completed"])) {
      return R(403, { error: "Vous devez d'abord finaliser le cours avec le professeur pour pouvoir le liker." });
    }
    var list = db().professor_ratings;
    var existing = list.find(function (r) { return same(r.professor_username, p.professor_username) && same(r.student_username, ctx.user.username); });
    if (rating === 0) {
      db().professor_ratings = list.filter(function (r) { return r !== existing; });
    } else if (existing) {
      existing.rating = rating;
    } else {
      list.push({ professor_username: lc(p.professor_username), student_username: ctx.user.username, rating: rating });
    }
    return { success: true, rating: rating };
  });

  route("commentProfessor.php", function (ctx) {
    var e = needUser(ctx, 401, TOKEN_FR); if (e) return e;
    var p = ctx.params;
    if (!p.professor_username) return R(400, { error: "Paramètres manquants" });
    if (!studentPaid(ctx.user.username, p.professor_username, ["held", "completed"])) return R(403, { error: "Action non autorisée (paiement requis)" });
    if (ctx.user.role !== "student") return R(403, { error: "Seuls les élèves peuvent commenter un professeur" });
    var list = db().professor_comments;
    var mine = list.find(function (c) { return same(c.professor_username, p.professor_username) && same(c.student_username, ctx.user.username); });
    if (p.comment === undefined) {
      return { success: true, has_comment: !!mine, comment: mine ? mine.comment : "", created_at: mine ? mine.created_at : null };
    }
    var text = String(p.comment).trim();
    if (!text) return R(400, { error: "Paramètres manquants" });
    if (text.length > 1000) return R(400, { error: "Commentaire trop long (1000 caractères max)" });
    db().professor_comments = list.filter(function (c) { return c !== mine; });
    db().professor_comments.push({
      id: M.nextId("professor_comments"),
      professor_username: lc(p.professor_username),
      student_username: ctx.user.username,
      comment: text,
      created_at: M.sqlDate(),
    });
    return { success: true, replaced: !!mine };
  });

  route("reportProfessor.php", function (ctx) {
    var e = needUser(ctx, 401, TOKEN_FR); if (e) return e;
    var p = ctx.params;
    if (!p.professor_username || !p.category || !String(p.description || "").trim()) return R(400, { error: "Paramètres manquants" });
    if (["free_course_contract", "inappropriate_behavior", "other"].indexOf(p.category) < 0) return R(400, { error: "Motif invalide" });
    if (String(p.description).length > 2000) return R(400, { error: "Signalement trop long (2000 caractères max)" });
    if (!studentPaid(ctx.user.username, p.professor_username, ["held", "completed"])) return R(403, { error: "Action non autorisée (paiement requis)" });
    if (ctx.user.role !== "student") return R(403, { error: "Seuls les élèves peuvent signaler un professeur" });
    db().professor_reports.push({
      id: M.nextId("professor_reports"),
      professor_username: lc(p.professor_username),
      student_username: ctx.user.username,
      category: p.category,
      description: p.description,
      status: "open",
      created_at: M.sqlDate(),
      archived_at: null,
    });
    return { success: true };
  });

  // ------------------------------------------------- payments (escrow)

  route("create_payment_intent.php", function (ctx) {
    var e = needUser(ctx, 401, TOKEN_FR); if (e) return e;
    var prof = lc(String(ctx.params.professor_username || "").trim());
    if (!prof) return R(400, { success: false, error: "professor_username manquant" });
    if (paymentsBetween(ctx.user.username, prof, ["held", "completed", "refunded", "partial_refund"]).length) {
      return R(400, { success: false, error: "Un paiement existe déjà pour ce professeur." });
    }
    db().pending_intents = db().pending_intents || {};
    var secret = "pi_demo_secret_" + Math.random().toString(36).slice(2, 10);
    db().pending_intents[secret] = { student: ctx.user.username, prof: prof, prof_course_id: Number(ctx.params.prof_course_id) || 0 };
    // Remember the latest intent per student so stripe_confirm can find it
    db().last_intent_by_student = db().last_intent_by_student || {};
    db().last_intent_by_student[ctx.user.username] = secret;
    return { success: true, client_secret: secret, publishable_key: "pk_demo_not_a_real_key" };
  });

  route("stripe_confirm_payment.php", function (ctx) {
    var e = needUser(ctx, 401, TOKEN_FR); if (e) return e;
    var p = ctx.params;
    if (!p.payment_intent_id) return R(400, { error: "payment_intent_id manquant" });
    var secret = (db().last_intent_by_student || {})[ctx.user.username];
    var intent = secret && db().pending_intents[secret];
    if (!intent) return R(403, { error: "Paiement non autorisé" });
    delete db().pending_intents[secret];

    var courseDt = M.parseSqlDate(p.course_datetime);
    var releaseAt = courseDt ? M.sqlDate(new Date(courseDt.getTime() + 24 * 3600 * 1000)) : null;
    var code = String(Math.floor(Math.random() * 10000));
    while (code.length < 4) code = "0" + code;
    var existing = paymentsBetween(ctx.user.username, intent.prof)[0];
    var row = existing || { id: M.nextId("payments") };
    Object.assign(row, {
      student_username: ctx.user.username,
      professor_username: intent.prof,
      prof_course_id: intent.prof_course_id,
      amount: "10.00",
      status: "held",
      payment_method: "stripe",
      stripe_payment_intent_id: p.payment_intent_id,
      transaction_id: p.payment_intent_id,
      paid_at: M.sqlDate(),
      course_datetime: courseDt ? M.sqlDate(courseDt) : null,
      course_validation_code: code,
      release_at: releaseAt,
      dispute_status: "none",
      course_validated_at: null,
      refund_requested_at: null,
      released_at: null,
    });
    if (!existing) payments().push(row);

    if (Number(p.demande_id) > 0) {
      var d = db().requests.find(function (r) { return String(r.id) === String(p.demande_id) && same(r.username, ctx.user.username); });
      if (d) { d.status = "paye"; d.notif_seen = 1; }
    }
    var conv = db().conversations.find(function (c) { return same(c.prof_username, intent.prof) && same(c.student_username, ctx.user.username); });
    if (!conv) {
      db().conversations.push({ id: M.nextId("conversations"), prof_username: intent.prof, student_username: ctx.user.username, created_at: M.sqlDate() });
    }
    return { success: true, payment_id: row.id, status: "held", release_at: releaseAt, course_validation_code: code };
  });

  function refundWindow(p) {
    var c = M.parseSqlDate(p.course_datetime);
    if (!c) return null;
    return { start: c, end: new Date(c.getTime() + 25 * 3600 * 1000) };
  }

  route("stripe_refund_payment.php", function (ctx) {
    var e = needUser(ctx, 401, TOKEN_FR); if (e) return e;
    var p = ctx.params;
    if (!p.payment_id || !p.reason) return R(400, { success: false, error: "Paramètres manquants" });
    var pay = payments().find(function (x) { return String(x.id) === String(p.payment_id) && same(x.student_username, ctx.user.username); });
    if (!pay) return R(404, { success: false, error: "Paiement introuvable" });
    if (pay.status !== "held") return R(400, { success: false, error: "Ce paiement ne peut plus être remboursé (statut: " + pay.status + ")" });
    if (pay.refund_requested_at) return R(400, { success: false, error: "Un remboursement a déjà été demandé pour ce paiement" });
    if (pay.course_validated_at) return R(400, { success: false, error: "Le cours a été validé, le remboursement n'est pas possible." });
    var w = refundWindow(pay);
    if (!w) return R(400, { success: false, error: "Date du cours non définie" });
    var now = M.now();
    if (now < w.start) return R(400, { success: false, error: "Vous ne pouvez demander un remboursement qu'à partir du début du cours." });
    if (now > w.end) return R(400, { success: false, error: "Le délai de remboursement est dépassé (24h après la fin du cours)." });
    Object.assign(pay, {
      status: "refunded",
      dispute_status: "refunded",
      refund_requested_at: M.sqlDate(),
      refund_reason: p.reason,
      released_at: M.sqlDate(),
    });
    db().payment_disputes.push({
      id: M.nextId("payment_disputes"),
      payment_id: Number(pay.id),
      student_username: pay.student_username,
      professor_username: pay.professor_username,
      reason: p.reason,
      description: p.description || "",
      status: "decided",
      created_at: M.sqlDate(),
      archived_at: null,
    });
    return { success: true, message: "Remboursement effectué. L'argent sera recrédité sous 5 à 10 jours ouvrés.", action: "cancelled" };
  });

  function captureMessage(pay) {
    var conv = db().conversations.find(function (c) { return same(c.prof_username, pay.professor_username) && same(c.student_username, pay.student_username); });
    if (!conv) {
      conv = { id: M.nextId("conversations"), prof_username: pay.professor_username, student_username: pay.student_username, created_at: M.sqlDate() };
      db().conversations.push(conv);
    }
    var s = M.findUser(pay.student_username) || {};
    db().messages.push({
      id: M.nextId("messages"),
      conversation_id: conv.id,
      sender_username: pay.professor_username,
      receiver_username: null,
      content: "Bonjour " + (s.first_name || "") + ", je viens d'accepter ta demande de cours. Nous pouvons communiquer sur cette messagerie.",
      sent_at: M.sqlDate(),
      is_read: 0,
    });
  }

  route("validateCourseCode.php", function (ctx) {
    var e = needUser(ctx, 401, TOKEN_FR); if (e) return e;
    var id = Number(ctx.params.payment_id);
    var code = String(ctx.params.code || "").replace(/\D/g, "");
    if (!(id > 0) || code.length !== 4) return R(400, { success: false, error: "Paramètres invalides" });
    var pay = payments().find(function (x) { return Number(x.id) === id; });
    if (!pay) return R(404, { success: false, error: "Paiement introuvable" });
    if (!same(pay.professor_username, ctx.user.username)) return R(403, { success: false, error: "Accès non autorisé" });
    if (pay.status !== "held") {
      if (pay.status === "refunded" || pay.dispute_status === "refunded") {
        return R(400, { success: false, error: "L'élève a signalé un lapin et le remboursement a été effectué. Vous ne pouvez plus saisir le code." });
      }
      return R(400, { success: false, error: "Paiement non éligible (statut: " + pay.status + ")" });
    }
    if (pay.dispute_status !== "none") return R(400, { success: false, error: "L'élève a signalé un lapin / remboursement en cours. Vous ne pouvez plus saisir le code." });
    if (pay.course_validated_at) return { success: true, message: "Déjà validé" };
    if (pay.course_validation_code !== code) return R(400, { success: false, error: "Code invalide" });
    pay.course_validated_at = M.sqlDate();
    pay.course_validated_by = ctx.user.username;
    pay.status = "completed";
    pay.released_at = M.sqlDate();
    captureMessage(pay);
    return {
      success: true,
      message: "Cours validé et paiement capturé.",
      captured: true,
      capture_attempted: true,
      capture_id: null,
      capture_error: null,
      status: "completed",
    };
  });

  route("paidContacts.php", function (ctx) {
    var e = needUser(ctx, 401, TOKEN_FR); if (e) return e;
    var me = ctx.user;
    var role = me.role;
    if (role !== "student" && role !== "professor") return R(400, { error: "Rôle non supporté pour les contacts payés" });
    var isStudent = role === "student";
    var now = M.now();
    var rows = payments().filter(function (p) {
      return same(isStudent ? p.student_username : p.professor_username, me.username) &&
        ["held", "completed", "refunded"].indexOf(p.status) >= 0;
    });
    var contacts = rows.map(function (p) {
      var other = isStudent ? p.professor_username : p.student_username;
      var u = M.findUser(other) || {};
      var conv = db().conversations.find(function (c) { return same(c.prof_username, p.professor_username) && same(c.student_username, p.student_username); });
      var unread = conv ? db().messages.filter(function (m) { return m.conversation_id === conv.id && same(m.receiver_username, me.username) && Number(m.is_read) === 0; }).length : 0;
      var course = db().prof_courses.find(function (c) { return Number(c.id) === Number(p.prof_course_id); });
      var rating = isStudent ? db().professor_ratings.find(function (r) { return same(r.professor_username, p.professor_username) && same(r.student_username, p.student_username); }) : null;
      var validated = !!p.course_validated_at;
      var ds = lc(p.dispute_status || "none");
      var base = p.status === "held" && !validated && !p.refund_requested_at && ds === "none";
      var w = refundWindow(p);
      return {
        username: other,
        first_name: u.first_name || "",
        last_name: u.last_name || "",
        image: u.image || "",
        phone: u.phone || "",
        email: u.email || "",
        paid_at: p.paid_at,
        unread_count: unread,
        payment_id: Number(p.id),
        payment_status: lc(p.status),
        course_datetime: p.course_datetime,
        course_name: course ? course.course : null,
        release_at: p.release_at,
        course_validated_at: p.course_validated_at,
        is_validated: validated,
        course_validation_code: isStudent ? p.course_validation_code : null,
        refund_available_until: w ? M.sqlDate(w.end) : null,
        can_request_refund: !!(base && w && now >= w.start && now <= w.end),
        can_show_refund: base,
        test_mode_refund: false,
        dispute_status: p.dispute_status,
        refund_requested_at: p.refund_requested_at,
        my_rating: rating ? Number(rating.rating) : 0,
        contact_visible: true,
      };
    });
    contacts.sort(function (a, b) {
      return String(a.first_name).localeCompare(String(b.first_name), "fr") || String(a.last_name).localeCompare(String(b.last_name), "fr");
    });
    return { success: true, role: role, contacts: contacts, count: contacts.length };
  });

  // The hourly cron of production (releaseEscrowPayments.php): capture every
  // held payment whose release time has passed and that is not disputed.
  window.MonProfXCron = function () {
    var now = M.now();
    payments().forEach(function (p) {
      if (p.status !== "held" || lc(p.dispute_status || "none") !== "none" || !p.release_at) return;
      var r = M.parseSqlDate(p.release_at);
      if (r && r <= now) {
        p.status = "completed";
        p.released_at = M.sqlDate();
      }
    });
    if (window.MonProfXHandlers && window.MonProfXHandlers.enforceDelays) window.MonProfXHandlers.enforceDelays();
  };

  // ------------------------------------------------------------ messaging

  function conversationsOf(username) {
    return db().conversations.filter(function (c) { return same(c.prof_username, username) || same(c.student_username, username); });
  }

  route("messagerie.php", function (ctx) {
    if (!ctx.user) return { error: TOKEN_EN };
    var me = ctx.user.username;
    var rows = conversationsOf(me).map(function (c) {
      var other = same(c.prof_username, me) ? c.student_username : c.prof_username;
      var u = M.findUser(other) || {};
      var msgs = db().messages.filter(function (m) { return m.conversation_id === c.id; })
        .sort(function (a, b) { return String(a.sent_at).localeCompare(String(b.sent_at)); });
      var last = msgs[msgs.length - 1];
      var unread = msgs.filter(function (m) { return same(m.receiver_username, me) && Number(m.is_read) === 0; }).length;
      var row = {
        conversation_id: String(c.id),
        other_user: other,
        other_user_image: u.image || "svg/avatar-default.svg",
        lastTime: last ? last.sent_at : null,
        lastMessage: last ? last.content : null,
      };
      if (unread) row.unreadCount = String(unread);
      return row;
    });
    rows.sort(function (a, b) { return String(b.lastTime || "").localeCompare(String(a.lastTime || "")); });
    return { conversations: rows };
  });

  function messageRow(m) {
    return {
      id: String(m.id),
      sender: m.sender_username,
      receiver: m.receiver_username,
      content: m.content,
      time: m.sent_at,
      is_read: String(Number(m.is_read) ? 1 : 0),
    };
  }

  route("getMessages.php", function (ctx) {
    if (!ctx.user) return { error: TOKEN_EN };
    var id = Number(ctx.params.conversationId);
    if (!(id > 0)) return { error: "conversationId must be a positive integer" };
    var msgs = db().messages.filter(function (m) { return Number(m.conversation_id) === id; })
      .sort(function (a, b) { return String(a.sent_at).localeCompare(String(b.sent_at)); });
    var out = msgs.map(messageRow);
    msgs.forEach(function (m) { if (same(m.receiver_username, ctx.user.username)) m.is_read = 1; });
    return out;
  });

  route("sendMessage.php", function (ctx) {
    if (!ctx.user) return R(401, { error: TOKEN_EN });
    var p = ctx.params;
    var id = Number(p.conversationId);
    if (!(id > 0)) return R(400, { error: "conversationId must be a positive integer" });
    if (!same(p.sender, ctx.user.username)) return R(403, { error: "Sender mismatch (unauthorized)" });
    var c = db().conversations.find(function (x) { return Number(x.id) === id; });
    if (!c) return R(400, { error: "Conversation introuvable" });
    var me = ctx.user.username;
    if (!same(c.prof_username, me) && !same(c.student_username, me)) return R(403, { error: "Accès non autorisé à cette conversation" });
    if (same(c.student_username, me) && !studentPaid(me, c.prof_username, ["held", "completed"])) {
      return R(403, { error: "Vous devez d'abord effectuer le paiement de 10€ pour communiquer avec ce professeur" });
    }
    var content = String(p.content || "").trim();
    if (!content) return R(400, { error: "Impossible d'envoyer le message" });
    var m = {
      id: M.nextId("messages"),
      conversation_id: id,
      sender_username: me,
      receiver_username: same(c.prof_username, me) ? c.student_username : c.prof_username,
      content: content,
      sent_at: M.sqlDate(),
      is_read: 0,
    };
    db().messages.push(m);
    var row = messageRow(m);
    row.conversation_id = String(id);
    if (window.MonProfXHandlers && window.MonProfXHandlers.autoReply) window.MonProfXHandlers.autoReply(c, m);
    return [row];
  });

  // ---------------------------------------------------------------- admin

  function needAdmin(ctx, tokenMsg, adminMsg) {
    if (!ctx.user) return R(401, { error: tokenMsg || TOKEN_EN });
    if (!isAdmin(ctx.user.username)) return R(403, { error: adminMsg || "Accès administrateur requis" });
    return null;
  }

  route("adminTasks.php", function (ctx) {
    var e = needAdmin(ctx); if (e) return e;
    var p = ctx.params;
    if (!p.action) {
      var tasks = db().admin_tasks.filter(function (t) { return t.status === "pending"; })
        .sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); })
        .map(function (t) { return Object.assign({}, t, { id: String(t.id) }); });
      return { tasks: tasks };
    }
    if (!p.task_id || (p.action !== "approve" && p.action !== "reject")) return R(400, { error: "Paramètres invalides" });
    var t = db().admin_tasks.find(function (x) { return String(x.id) === String(p.task_id) && x.status === "pending"; });
    if (!t) return { error: "Tâche introuvable ou déjà traitée" };
    if (p.action === "approve") {
      var pl = JSON.parse(t.payload);
      var u = M.findUser(t.actor_username);
      if (u) {
        if (pl.field === "description") u.description = pl.new;
        if (pl.field === "location") u.location = pl.new;
        if (pl.field === "image") u.image = pl.new_image;
      }
    }
    t.status = p.action === "approve" ? "approved" : "rejected";
    t.decided_at = M.sqlDate();
    return { success: true };
  });

  route("adminReports.php", function (ctx) {
    var e = needAdmin(ctx); if (e) return e;
    var p = ctx.params;
    if (p.action) {
      if (!p.id || ["archive", "delete"].indexOf(p.action) < 0 || ["professor_report", "payment_dispute"].indexOf(p.report_type) < 0) {
        return R(400, { error: "Paramètres invalides" });
      }
      var table = p.report_type === "professor_report" ? "professor_reports" : "payment_disputes";
      if (p.action === "delete") {
        db()[table] = db()[table].filter(function (r) { return String(r.id) !== String(p.id); });
      } else {
        var r = db()[table].find(function (x) { return String(x.id) === String(p.id); });
        if (r) { r.archived_at = M.sqlDate(); if (table === "professor_reports") r.status = "archived"; }
      }
      return { success: true };
    }
    var items = db().professor_reports.map(function (r) {
      return {
        id: Number(r.id), report_type: "professor_report", professor_username: r.professor_username,
        student_username: r.student_username, category: r.category, description: r.description,
        created_at: r.created_at, archived_at: r.archived_at,
      };
    }).concat(db().payment_disputes.map(function (d) {
      return {
        id: Number(d.id), report_type: "payment_dispute", payment_id: Number(d.payment_id),
        professor_username: d.professor_username, student_username: d.student_username,
        category: "lapin", reason: d.reason, description: d.description,
        created_at: d.created_at, archived_at: d.archived_at,
      };
    }));
    items.sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); });
    return {
      success: true,
      open: items.filter(function (i) { return !i.archived_at; }),
      archived: items.filter(function (i) { return !!i.archived_at; }),
    };
  });

  route("adminVisitStats.php", function (ctx) {
    var e = needAdmin(ctx); if (e) return e;
    var visits = db().site_visits;
    function count(keyFn, filter) {
      var m = {};
      visits.forEach(function (v) {
        if (filter && !filter(v)) return;
        var k = keyFn(v);
        m[k] = (m[k] || 0) + 1;
      });
      return Object.keys(m).map(function (k) { return [k, m[k]]; }).sort(function (a, b) { return b[1] - a[1]; });
    }
    var since = new Date(M.now().getTime() - 30 * 86400000);
    var byDay = count(function (v) { return String(v.visited_at).slice(0, 10); }, function (v) { return M.parseSqlDate(v.visited_at) >= since; })
      .sort(function (a, b) { return a[0].localeCompare(b[0]); });
    return {
      success: true,
      total: visits.length,
      by_day: byDay.map(function (x) { return { day: x[0], visits: String(x[1]) }; }),
      by_source: count(function (v) { return v.utm_source || "(direct/sans utm)"; }).map(function (x) { return { utm_source: x[0], visits: String(x[1]) }; }),
      by_campaign: count(function (v) { return v.utm_campaign; }, function (v) { return !!v.utm_campaign; }).map(function (x) { return { utm_campaign: x[0], visits: String(x[1]) }; }),
      top_referrers: count(function (v) { return v.referrer; }, function (v) { return !!v.referrer; }).slice(0, 10).map(function (x) { return { referrer: x[0], visits: String(x[1]) }; }),
      by_page: count(function (v) { return v.path || "#index"; }).slice(0, 30).map(function (x) { return { path: x[0], visits: String(x[1]) }; }),
    };
  });

  route("adminClearProfessorDescription.php", function (ctx) {
    var e = needAdmin(ctx, "Token invalide ou expiré", "Accès refusé (admin requis)"); if (e) return e;
    var name = ctx.params.professor_username || ctx.params.username;
    if (!name) return R(400, { error: "Paramètres manquants" });
    var u = M.findUser(name);
    if (u) u.description = null;
    return { success: true };
  });

  route("adminDeleteProfessorComment.php", function (ctx) {
    var e = needAdmin(ctx, "Token invalide ou expiré", "Accès refusé (admin requis)"); if (e) return e;
    var id = Number(ctx.params.comment_id);
    if (!(id > 0)) return R(400, { error: "Paramètres manquants" });
    db().professor_comments = db().professor_comments.filter(function (c) { return Number(c.id) !== id; });
    return { success: true };
  });

  route("testEmail.php", function (ctx) {
    var e = needAdmin(ctx); if (e) return e;
    return { error: "Démo : aucun email n'est envoyé." };
  });

  route("debug_email_log.php", function (ctx) {
    var e = needAdmin(ctx); if (e) return e;
    return { exists: false, lines: [] };
  });

  // Shared with handlers-requests.js
  window.MonProfXHandlers = window.MonProfXHandlers || {};
  Object.assign(window.MonProfXHandlers, {
    same: same,
    lc: lc,
    isAdmin: isAdmin,
    needUser: needUser,
    TOKEN_FR: TOKEN_FR,
    TOKEN_EN: TOKEN_EN,
    profCourses: profCourses,
    planningOf: planningOf,
    paymentsBetween: paymentsBetween,
    FR_DAYS: FR_DAYS,
    DAY_ORDER: DAY_ORDER,
  });
})();
