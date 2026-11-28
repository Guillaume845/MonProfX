/*
 * MonProfX demo mode: course offers, weekly availability, course requests
 * and the time slot negotiation between a student and a tutor.
 *
 * Request lifecycle (table prof-courses-students in production):
 *
 *   en_attente --(the other side accepts a proposed slot)--> approuve --(payment)--> paye
 *   en_attente / approuve --(student cancels)--> annule
 *   en_attente --(tutor rejects)--> rejete
 *   approuve --(accepted slot passed without payment)--> en_attente
 *   en_attente or approuve for 14 days --> rejete
 *
 * Both sides can counter-propose up to 3 one-hour slots; only the other
 * side's slots can be accepted.
 */
(function () {
  "use strict";

  var M = window.MockApi;
  var H = window.MonProfXHandlers;
  var R = M.reply;
  var route = M.route;
  var same = H.same, lc = H.lc;
  var TOKEN_EN = H.TOKEN_EN, TOKEN_FR = H.TOKEN_FR;

  function db() { return M.db; }

  function course(id) {
    return db().prof_courses.find(function (c) { return String(c.id) === String(id); });
  }

  function requestRow(id) {
    return db().requests.find(function (r) { return String(r.id) === String(id); });
  }

  function slotsOf(requestId) {
    return db().slots.filter(function (s) { return String(s.request_id) === String(requestId); });
  }

  function slotStart(s) {
    return M.parseSqlDate(s.slot_date + " " + s.slot_time);
  }

  function slotEnded(dateStr, timeStr) {
    var d = M.parseSqlDate(dateStr + " " + timeStr);
    return !d || d.getTime() + 3600 * 1000 <= M.now().getTime();
  }

  function hasHeldOrCompleted(student, prof) {
    return H.paymentsBetween(student, prof, ["held", "completed"]).length > 0;
  }

  function frDate(dateStr) {
    var d = M.parseSqlDate(dateStr);
    if (!d) return "";
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return H.FR_DAYS[d.getDay()] + " " + p(d.getDate()) + "/" + p(d.getMonth() + 1) + "/" + d.getFullYear();
  }

  function acceptedSlot(requestId) {
    var acc = slotsOf(requestId).filter(function (s) { return Number(s.is_accepted) === 1; });
    acc.sort(function (a, b) { return Number(b.id) - Number(a.id); });
    return acc[0] || null;
  }

  // Lazy maintenance that production ran whenever a request list was opened
  // (enforceApprovedSlotsFreshness + enforceDemandeDelays). The demo also
  // runs it when the clock is moved forward.
  function enforceDelays() {
    var now = M.now().getTime();
    db().requests.forEach(function (r) {
      if (r.status === "approuve") {
        var s = acceptedSlot(r.id);
        if (s && slotStart(s).getTime() + 3600 * 1000 <= now) {
          r.status = "en_attente";
          r.negotiation_status = "expired";
          r.approved_at = null;
          r.notif_seen = 0;
          s.is_accepted = 0;
        }
      }
      var c = course(r.prof_course_id);
      var fourteen = 14 * 86400 * 1000;
      if (r.status === "en_attente" && M.parseSqlDate(r.created_at).getTime() + fourteen < now) {
        r.status = "rejete";
        r.notif_seen = 0;
      }
      if (r.status === "approuve" && r.approved_at && M.parseSqlDate(r.approved_at).getTime() + fourteen < now &&
          !(c && hasHeldOrCompleted(r.username, c.username))) {
        r.status = "rejete";
        r.notif_seen = 0;
      }
    });
  }
  H.enforceDelays = enforceDelays;

  // ------------------------------------------------------ tutor's offers

  route("pMesCoursEtPlanning.php", function (ctx) {
    if (!ctx.user) return { error: TOKEN_EN };
    if (ctx.params.username && !same(ctx.params.username, ctx.user.username)) return { error: "Sender mismatch (unauthorized)" };
    var u = ctx.user;
    var courses = H.profCourses(u.username).map(function (c) {
      var forme = c.forme_cours || "présentiel";
      return { id: String(c.id), course: c.course, tarif: String(c.tarif), forme_cours: forme, is_distanciel: forme === "distanciel" };
    });
    var planning = H.planningOf(u.username).map(function (p) {
      return { id: String(p.id), day_of_week: p.day_of_week, start_time: p.start_time, end_time: p.end_time, is_available: "1" };
    });
    return {
      prof: [{
        username: u.username,
        first_name: courses.length ? u.first_name : "",
        last_name: courses.length ? u.last_name : "",
        courses: courses,
        planning: planning,
      }],
    };
  });

  route("ajouterCours.php", function (ctx) {
    if (!ctx.user) return { error: TOKEN_EN };
    var p = ctx.params;
    if (p.username && !same(p.username, ctx.user.username)) return { error: "Sender mismatch (unauthorized)" };
    if (!p.course) return { error: "ID du cours manquant" };
    if (p.tarif === "" || p.tarif === undefined || isNaN(Number(p.tarif))) return { error: "Tarif invalide" };
    var forme = p.forme_cours || "présentiel";
    if (forme !== "présentiel" && forme !== "distanciel") return { error: "Forme de cours invalide" };
    if (db().courses.indexOf(p.course) < 0) return { error: "Matière invalide. Veuillez choisir une matière dans la liste proposée." };
    var dup = H.profCourses(ctx.user.username).some(function (c) { return c.course === p.course && (c.forme_cours || "présentiel") === forme; });
    if (dup) return { error: "Vous proposez déjà ce cours dans cette modalité. Vous pouvez le modifier ou proposer ce cours dans une autre modalité." };
    db().prof_courses.push({ id: M.nextId("prof_courses"), username: lc(ctx.user.username), course: p.course, tarif: String(p.tarif), forme_cours: forme });
    return { success: true, message: "Cours ajouté avec succès" };
  });

  route("supprimerCours.php", function (ctx) {
    if (!ctx.user) return { error: TOKEN_EN };
    var p = ctx.params;
    if (p.username && !same(p.username, ctx.user.username)) return { error: "Sender mismatch (unauthorized)" };
    if (!p.coursID) return { error: "ID du cours manquant" };
    if (isNaN(Number(p.coursID))) return { error: "ID du cours invalide" };
    var before = db().prof_courses.length;
    db().prof_courses = db().prof_courses.filter(function (c) { return String(c.id) !== String(p.coursID); });
    if (db().prof_courses.length === before) return { error: "Aucun cours trouvé avec cet ID" };
    return { success: true, message: "Cours supprimé avec succès" };
  });

  // ------------------------------------------------- weekly availability

  function hms(t) {
    t = String(t || "");
    return /^\d{2}:\d{2}$/.test(t) ? t + ":00" : t;
  }

  route("ajouterDisponibilite.php", function (ctx) {
    if (!ctx.user) return { error: TOKEN_EN };
    var p = ctx.params;
    if (p.username && !same(p.username, ctx.user.username)) return { error: "Sender mismatch (unauthorized)" };
    if (!p.jour) return { error: "Jour manquant" };
    if (!p.heureDebut) return { error: "Heure de début manquante" };
    if (!p.heureFin) return { error: "Heure de fin manquante" };
    var row = { username: lc(ctx.user.username), day_of_week: p.jour, start_time: hms(p.heureDebut), end_time: hms(p.heureFin), is_available: 1 };
    var dup = db().planning.some(function (x) {
      return same(x.username, row.username) && x.day_of_week === row.day_of_week && x.start_time === row.start_time && x.end_time === row.end_time;
    });
    if (dup) return { error: "Vous avez déjà ajouté cette disponibilité." };
    row.id = M.nextId("planning");
    db().planning.push(row);
    return { success: true, message: "Disponibilité ajoutée avec succès" };
  });

  route("modifierDisponibilite.php", function (ctx) {
    if (!ctx.user) return { error: TOKEN_EN };
    var p = ctx.params;
    if (!p.planningID) return { error: "ID de la disponibilité manquant" };
    if (!p.jour) return { error: "Jour manquant" };
    if (!p.heureDebut) return { error: "Heure de début manquante" };
    if (!p.heureFin) return { error: "Heure de fin manquante" };
    var row = db().planning.find(function (x) { return String(x.id) === String(p.planningID); });
    if (!row) return { error: "Aucune disponibilité trouvée avec cet ID" };
    row.day_of_week = p.jour;
    row.start_time = hms(p.heureDebut);
    row.end_time = hms(p.heureFin);
    return { success: true, message: "Disponibilité modifiée avec succès" };
  });

  route("supprimerDisponibilite.php", function (ctx) {
    if (!ctx.user) return { error: TOKEN_EN };
    var id = ctx.params.planningID;
    if (!id) return { error: "ID de la disponibilité manquant" };
    if (isNaN(Number(id))) return { error: "ID de la disponibilité invalide" };
    var before = db().planning.length;
    db().planning = db().planning.filter(function (x) { return String(x.id) !== String(id); });
    if (db().planning.length === before) return { error: "Aucune disponibilité trouvée avec cet ID" };
    return { success: true, message: "Disponibilité supprimée avec succès" };
  });

  // ---------------------------------------------- student's subjects

  route("sMesMatieresEtPlanning.php", function (ctx) {
    if (!ctx.user) return { error: TOKEN_EN };
    if (ctx.params.username && !same(ctx.params.username, ctx.user.username)) return { error: "Sender mismatch (unauthorized)" };
    var u = ctx.user.username;
    var matieres = db().eleve_matieres
      .filter(function (m) { return same(m.username, u); })
      .sort(function (a, b) { return a.course.localeCompare(b.course, "fr"); })
      .map(function (m) {
        return {
          id: String(m.id), username: m.username, course: m.course, description: m.description,
          forme_cours: m.forme_cours, is_distanciel: m.forme_cours === "distanciel",
        };
      });
    var planning = H.planningOf(u).map(function (p) {
      return { id: String(p.id), day_of_week: p.day_of_week, start_time: p.start_time, end_time: p.end_time, is_available: "1" };
    });
    return { "élève": [{ "matières": matieres, planning: planning }] };
  });

  route("AjouterMatiere.php", function (ctx) {
    if (!ctx.user) return { error: TOKEN_EN };
    var p = ctx.params;
    if (!p.username) return { error: "Username manquant" };
    if (!p.course) return { error: "Matière manquante" };
    if (!same(p.username, ctx.user.username)) return { error: "Sender mismatch (unauthorized)" };
    var forme = p.forme_cours || "présentiel";
    var dup = db().eleve_matieres.some(function (m) { return same(m.username, p.username) && m.course === p.course && m.forme_cours === forme; });
    if (dup) return { error: "Vous avez déjà ajouté cette matière." };
    db().eleve_matieres.push({ id: M.nextId("eleve_matieres"), username: lc(p.username), course: p.course, description: p.description || "", forme_cours: forme });
    return { success: true, message: "Matière ajoutée avec succès" };
  });

  // In production this endpoint rejected every call (the token ended up in
  // both the body and a header). The demo implements what it was meant to do.
  route("ModifierMatiere.php", function (ctx) {
    if (!ctx.user) return { error: TOKEN_EN };
    var p = ctx.params;
    if (!p.username) return { error: "Username manquant" };
    if (!p.course) return { error: "Matière manquante" };
    if (!same(p.username, ctx.user.username)) return { error: "Sender mismatch (unauthorized)" };
    var rows = db().eleve_matieres.filter(function (m) { return same(m.username, p.username) && m.course === p.course; });
    if (!rows.length) return { error: "Aucune matière trouvée pour cet utilisateur" };
    rows.forEach(function (m) {
      m.description = p.description || "";
      if (p.forme_cours) m.forme_cours = p.forme_cours;
    });
    return { success: true, message: "Matière modifiée avec succès" };
  });

  route("SupprimerMatiere.php", function (ctx) {
    if (!ctx.user) return { error: TOKEN_EN };
    var p = ctx.params;
    if (!p.username) return { error: "Username manquant" };
    if (!p.course) return { error: "Matière manquante" };
    if (!same(p.username, ctx.user.username)) return { error: "Sender mismatch (unauthorized)" };
    var forme = lc(p.forme_cours || "présentiel");
    var before = db().eleve_matieres.length;
    db().eleve_matieres = db().eleve_matieres.filter(function (m) {
      return !(same(m.username, p.username) && m.course === p.course && lc(m.forme_cours) === forme);
    });
    if (db().eleve_matieres.length === before) return { error: "Aucune matière trouvée avec cet ID pour cet utilisateur" };
    return { success: true, message: "Matière supprimée avec succès" };
  });

  // ------------------------------------------------------- new request

  function parseSlots(raw) {
    var list;
    try { list = typeof raw === "string" ? JSON.parse(raw) : raw; } catch (e) { list = null; }
    return Array.isArray(list) ? list : null;
  }

  route("sDemanderCoursAvecCreneaux.php", function (ctx) {
    if (!ctx.user) return R(401, { error: "Token invalide ou expiré" });
    var p = ctx.params;
    if (p.username && !same(p.username, ctx.user.username)) return { error: "Utilisateur non autorisé" };
    if (ctx.user.role !== "student") return { error: "Seuls les étudiants peuvent faire des demandes de cours" };
    if (!(Number(p.prof_course_id) > 0)) return { error: "ID du cours invalide" };
    var slots = parseSlots(p.time_slots);
    if (!slots || slots.length < 1 || slots.length > 3) return { error: "Vous devez sélectionner entre 1 et 3 créneaux horaires" };
    for (var i = 0; i < slots.length; i++) {
      if (!slots[i].date || !slots[i].time) return { error: "Format de créneau invalide" };
      if (!M.parseSqlDate(slots[i].date + " " + slots[i].time)) return { error: "Date/heure de créneau invalide" };
      if (slotEnded(slots[i].date, slots[i].time)) return { error: "Le créneau est expiré. Proposez un créneau qui n'est pas entièrement passé." };
    }
    var closed = ["annule", "rejete", "annule_supprime_par_eleve", "annule_supprime_par_prof", "rejete_supprime_par_eleve", "rejete_supprime_par_prof"];
    var open = db().requests.some(function (r) {
      return same(r.username, ctx.user.username) && String(r.prof_course_id) === String(p.prof_course_id) && r.status && closed.indexOf(r.status) < 0;
    });
    if (open) return { error: "Vous avez déjà une demande en cours pour ce cours" };
    var c = course(p.prof_course_id);
    if (!c) return { error: "Cours introuvable" };
    if (H.paymentsBetween(ctx.user.username, c.username).length) {
      return { error: "Vous avez déjà été mis en relation avec ce professeur (même si remboursé ou annulé). Vous pouvez organiser vos créneaux directement avec lui." };
    }
    var rid = M.nextId("requests");
    db().requests.push({
      id: rid, prof_course_id: Number(c.id), username: lc(ctx.user.username), status: "en_attente",
      created_at: M.sqlDate(), approved_at: null, notif_seen: 0, negotiation_status: "student_proposed", last_proposer: "student",
    });
    slots.forEach(function (s) {
      db().slots.push({
        id: M.nextId("slots"), request_id: rid, proposed_by: "student", slot_date: s.date, slot_time: s.time,
        created_at: M.sqlDate(), is_accepted: 0, is_read_by_prof: 0, is_read_by_student: 0,
      });
    });
    var n = slots.length;
    if (H.scheduleTutorReply) H.scheduleTutorReply(rid);
    return {
      success: true,
      message: "Demande envoyée avec " + n + " créneau" + (n > 1 ? "x proposés" : " proposé") + " pour le cours: " + c.course,
      request_id: rid,
      professor_username: c.username,
    };
  });

  // --------------------------------------------------- student's list

  route("sDemandesCours.php", function (ctx) {
    if (!ctx.user) return R(401, { error: TOKEN_EN });
    if (ctx.params.username && !same(ctx.params.username, ctx.user.username)) return { error: "Sender mismatch (unauthorized)" };
    enforceDelays();
    var me = ctx.user.username;
    var mine = [], rejected = [], cancelled = [];
    var any = false;
    db().requests.forEach(function (r) {
      if (!same(r.username, me) || !r.status || r.status === "paye" || r.status.indexOf("supprime_par_eleve") >= 0) return;
      var c = course(r.prof_course_id);
      if (!c || hasHeldOrCompleted(me, c.username)) return;
      any = true;
      var prof = M.findUser(c.username) || {};
      var acc = acceptedSlot(r.id);
      var row = {
        id: String(r.id),
        prof_course_id: String(c.id),
        course: c.course,
        tarif: String(c.tarif),
        prof_username: c.username,
        prof_first_name: prof.first_name,
        prof_last_name: prof.last_name,
        prof_image: prof.image || "",
        contact_visible: false,
        status: r.status,
        status_equals_en_attente: r.status === "en_attente",
        status_equals_approuve: r.status === "approuve",
        status_equals_rejete: r.status === "rejete" || r.status === "rejete_supprime_par_prof",
        status_equals_annule: r.status === "annule",
        approved_date: acc ? frDate(acc.slot_date) : "",
        approved_time: acc ? String(acc.slot_time).slice(0, 5) : "",
        approved_date_raw: acc ? acc.slot_date : "",
        approved_time_raw: acc ? acc.slot_time : "",
        has_unread_proposals: slotsOf(r.id).some(function (s) { return s.proposed_by === "professor" && !Number(s.is_read_by_student); }),
      };
      if (r.status === "rejete" || r.status === "rejete_supprime_par_prof") rejected.push(row);
      else if (r.status === "annule" || r.status === "annule_supprime_par_prof") cancelled.push(row);
      else mine.push(row);
    });
    return {
      student: any ? [{ username: me, courses: mine }] : [],
      rejected_courses: rejected,
      cancelled_courses: cancelled,
    };
  });

  route("sAnnulerDemande.php", function (ctx) {
    if (!ctx.user) return R(401, { error: "Token invalide ou expiré" });
    var p = ctx.params;
    if (p.username && !same(p.username, ctx.user.username)) return R(401, { error: "Utilisateur non autorisé" });
    if (ctx.user.role !== "student") return R(403, { error: "Seuls les étudiants peuvent annuler des demandes de cours. Votre rôle: " + ctx.user.role });
    if (!p.inscription_id) return R(400, { error: "ID de l'inscription manquant" });
    var r = requestRow(p.inscription_id);
    if (!r || !same(r.username, ctx.user.username)) return R(400, { error: "Inscription introuvable ou non autorisée" });
    var c = course(r.prof_course_id) || {};
    var prof = M.findUser(c.username) || {};
    db().slots = db().slots.filter(function (s) { return String(s.request_id) !== String(r.id); });
    var label = "Votre demande pour le cours \"" + c.course + "\" avec " + prof.first_name + " " + prof.last_name;
    if (r.status === "rejete_supprime_par_prof" || r.status === "annule_supprime_par_prof") {
      db().requests = db().requests.filter(function (x) { return x !== r; });
      return { success: true, message: label + " a été supprimée" };
    }
    if (r.status === "rejete") { r.status = "rejete_supprime_par_eleve"; return { success: true, message: label + " a été supprimée" }; }
    if (r.status === "annule") { r.status = "annule_supprime_par_eleve"; return { success: true, message: label + " a été supprimée" }; }
    r.status = "annule";
    return { success: true, message: label + " a été annulée" };
  });

  // ---------------------------------------------------- tutor's list

  route("pDemandesCours.php", function (ctx) {
    if (!ctx.user) return R(401, { error: TOKEN_FR });
    if (ctx.user.role !== "professor") return R(403, { error: "Accès non autorisé - rôle professeur requis" });
    var me = ctx.user.username;
    var p = ctx.params;

    if (p.action) {
      if (!p.inscription_id || !p.action) return R(400, { error: "Données manquantes (inscription_id ou action)" });
      if (p.action !== "approve" && p.action !== "reject") return R(400, { error: "Action invalide (approve ou reject attendu)" });
      var r = requestRow(p.inscription_id);
      var rc = r && course(r.prof_course_id);
      if (!r || !rc || !same(rc.username, me)) return R(400, { error: "Demande introuvable ou non autorisée" });
      r.status = p.action === "approve" ? "approuve" : "rejete";
      if (p.action === "approve") r.approved_at = M.sqlDate();
      return {
        success: true,
        message: "Demande " + (p.action === "approve" ? "approuvée" : "rejetée") + " avec succès pour " + r.username + " - " + rc.course,
        student_username: r.username,
        course_title: rc.course,
        email_notification: { success: true, message: "Démo : aucun email n'est envoyé." },
      };
    }

    enforceDelays();
    var byStudent = {}, order = [];
    var keep = ["en_attente", "approuve", "rejete", "rejete_supprime_par_eleve", "annule", "annule_supprime_par_eleve"];
    db().requests.forEach(function (r) {
      var c = course(r.prof_course_id);
      if (!c || !same(c.username, me)) return;
      if (r.status && keep.indexOf(r.status) < 0) return;
      if (hasHeldOrCompleted(r.username, me)) return;
      var s = M.findUser(r.username) || {};
      if (!byStudent[r.username]) {
        byStudent[r.username] = {
          username: r.username, student_first_name: s.first_name, student_last_name: s.last_name,
          student_image: s.image || "", contact_visible: false, courses: [],
        };
        order.push(r.username);
      }
      var m = db().eleve_matieres.find(function (x) { return same(x.username, r.username) && x.course === c.course && x.forme_cours === (c.forme_cours || "présentiel"); });
      var acc = acceptedSlot(r.id);
      var st = r.status || "";
      byStudent[r.username].courses.push({
        id: String(r.id),
        prof_course_id: String(c.id),
        course: c.course,
        tarif: String(c.tarif),
        status: st,
        is_approved: st === "approuve",
        is_rejected: st === "rejete" || st === "rejete_supprime_par_eleve",
        is_cancelled: st === "annule" || st === "annule_supprime_par_eleve",
        is_pending: st === "en_attente" || st === "",
        status_equals_rejete: st === "rejete" || st === "rejete_supprime_par_eleve",
        status_equals_annule: st === "annule" || st === "annule_supprime_par_eleve",
        matiere_description: m ? m.description : "",
        approved_date: acc ? frDate(acc.slot_date) : "",
        approved_time: acc ? String(acc.slot_time).slice(0, 5) : "",
        has_unread_proposals: slotsOf(r.id).some(function (x) { return x.proposed_by === "student" && !Number(x.is_read_by_prof); }),
      });
    });
    order.sort();
    return { student: order.map(function (k) { return byStudent[k]; }).filter(function (s) { return s.courses.length; }) };
  });

  route("pSupprimerDemandeRejetee.php", function (ctx) {
    if (!ctx.user) return R(401, { error: TOKEN_EN });
    var p = ctx.params;
    if (!p.inscription_id || !p.username) return R(400, { error: "Paramètres manquants" });
    var r = requestRow(p.inscription_id);
    var ok = ["rejete", "annule", "rejete_supprime_par_eleve", "annule_supprime_par_eleve"];
    if (!r || ok.indexOf(r.status) < 0) return R(404, { error: "Demande non trouvée ou non rejetée/annulée" });
    var c = course(r.prof_course_id);
    if (!c || !same(c.username, ctx.user.username)) return R(403, { error: "Vous n'êtes pas autorisé à supprimer cette demande" });
    if (r.status.indexOf("supprime_par_eleve") >= 0) {
      db().requests = db().requests.filter(function (x) { return x !== r; });
      db().slots = db().slots.filter(function (s) { return String(s.request_id) !== String(r.id); });
    } else {
      r.status = r.status + "_supprime_par_prof";
    }
    return { success: true, message: "Demande supprimée avec succès" };
  });

  // ------------------------------------------------ slot negotiation

  route("negotiateTimeSlots.php", function (ctx) {
    if (!ctx.user) return R(401, { error: "Token invalide ou expiré" });
    var me = ctx.user.username;
    var role = lc(ctx.user.role);
    var isProf = ["professor", "professeur", "prof"].indexOf(role) >= 0;
    var p = ctx.params;
    var rid = Number(p.request_id);

    // GET: no action parameter
    if (!p.action) {
      if (!(rid > 0)) return { error: "ID de demande invalide" };
      var r0 = requestRow(rid);
      var c0 = r0 && course(r0.prof_course_id);
      if (!r0 || !c0) return { error: "Demande introuvable" };
      var allowed = (role === "student" && same(r0.username, me)) || (isProf && same(c0.username, me));
      if (!allowed) return { error: "Accès non autorisé" };
      var s0 = M.findUser(r0.username) || {};
      var slots = slotsOf(rid).slice().sort(function (a, b) {
        return String(b.created_at).localeCompare(String(a.created_at)) || Number(b.id) - Number(a.id);
      }).map(function (s) {
        return {
          id: String(s.id), proposed_by: s.proposed_by, slot_date: s.slot_date, slot_time: s.slot_time,
          is_accepted: String(Number(s.is_accepted) ? 1 : 0), created_at: s.created_at,
        };
      });
      return {
        success: true,
        request: {
          id: String(r0.id), "prof-courses-id": String(r0.prof_course_id), username: r0.username, status: r0.status,
          created_at: r0.created_at, approved_at: r0.approved_at, notif_seen: String(r0.notif_seen || 0),
          negotiation_status: r0.negotiation_status, last_proposer: r0.last_proposer,
          course: c0.course, professor_username: c0.username,
          student_first_name: s0.first_name, student_last_name: s0.last_name,
        },
        slots: slots,
      };
    }

    // The tutor's "accepted slots seen" call carried no request id in
    // production and always failed; the demo marks them as read.
    if (p.action === "mark_accepted_slots_read") {
      if (role !== "professor") return { error: "Action réservée aux professeurs" };
      db().slots.forEach(function (s) {
        var r = requestRow(s.request_id);
        var c = r && course(r.prof_course_id);
        if (c && same(c.username, me) && s.proposed_by === "professor" && Number(s.is_accepted) === 1) s.is_read_by_prof = 1;
      });
      return { success: true, message: "Créneaux acceptés marqués comme lus" };
    }

    if (!(rid > 0)) return { error: "ID de demande invalide" };

    // Not implemented in production (so badges never cleared); the demo
    // implements the intended behaviour.
    if (p.action === "mark_proposals_read") {
      slotsOf(rid).forEach(function (s) {
        if (isProf && s.proposed_by === "student") s.is_read_by_prof = 1;
        if (!isProf && s.proposed_by === "professor") s.is_read_by_student = 1;
      });
      return { success: true };
    }

    if (p.action === "accept_slot") {
      var sid = Number(p.slot_id);
      if (!(sid > 0)) return { error: "ID de créneau invalide" };
      var slot = db().slots.find(function (s) { return Number(s.id) === sid; });
      if (!slot) return { error: "Créneau introuvable" };
      if (Number(slot.request_id) !== rid) return { error: "Créneau/demande incohérents" };
      if (slotEnded(slot.slot_date, slot.slot_time)) return { error: "Créneau expiré. Veuillez proposer de nouveaux créneaux." };
      var r1 = requestRow(rid);
      var c1 = r1 && course(r1.prof_course_id);
      var canAccept = r1 && c1 && (
        (role === "student" && same(r1.username, me) && slot.proposed_by === "professor") ||
        (isProf && same(c1.username, me) && slot.proposed_by === "student")
      );
      if (!canAccept) return { error: "Vous ne pouvez pas accepter ce créneau" };
      slot.is_accepted = 1;
      Object.assign(r1, { status: "approuve", negotiation_status: "accepted", approved_at: M.sqlDate(), notif_seen: 0 });
      return {
        success: true,
        message: "Créneau accepté! L'étudiant doit maintenant effectuer le paiement.",
        slot_date: slot.slot_date,
        slot_time: slot.slot_time,
      };
    }

    if (p.action === "counter_propose") {
      var list = parseSlots(p.new_slots);
      if (!list || list.length < 1 || list.length > 3) return { error: "Vous devez proposer entre 1 et 3 créneaux" };
      for (var i = 0; i < list.length; i++) {
        if (!list[i].date || !list[i].time) return { error: "Format de créneau invalide" };
        if (!M.parseSqlDate(list[i].date + " " + list[i].time)) return { error: "Date/heure de créneau invalide" };
        if (slotEnded(list[i].date, list[i].time)) return { error: "Le créneau proposé est entièrement expiré" };
      }
      var by = isProf ? "professor" : "student";
      var r2 = requestRow(rid);
      var c2 = r2 && course(r2.prof_course_id);
      var owns = r2 && c2 && (isProf ? same(c2.username, me) : same(r2.username, me));
      if (!owns) return { error: "Demande introuvable ou non autorisée" };
      db().slots = db().slots.filter(function (s) {
        return !(String(s.request_id) === String(rid) && s.proposed_by === by && !Number(s.is_accepted));
      });
      list.forEach(function (s) {
        db().slots.push({
          id: M.nextId("slots"), request_id: rid, proposed_by: by, slot_date: s.date, slot_time: s.time,
          created_at: M.sqlDate(), is_accepted: 0, is_read_by_prof: 0, is_read_by_student: 0,
        });
      });
      r2.negotiation_status = by + "_proposed";
      r2.last_proposer = by;
      r2.notif_seen = 0;
      return { success: true, message: "Créneaux modifiés avec succès" };
    }

    return { error: "Action invalide" };
  });

  // --------------------------------------------------- nav badges

  route("getRequestCounts.php", function (ctx) {
    if (!ctx.user) return R(401, { error: TOKEN_FR });
    var me = ctx.user.username;
    if (ctx.user.role === "professor") {
      var pending = 0, slotsUnread = {}, accepted = {};
      db().requests.forEach(function (r) {
        var c = course(r.prof_course_id);
        if (!c || !same(c.username, me)) return;
        if ((!r.status || r.status === "en_attente") && !Number(r.notif_seen)) pending++;
        if (["paye", "rejete_supprime_par_prof", "annule_supprime_par_prof"].indexOf(r.status) >= 0) return;
        slotsOf(r.id).forEach(function (s) {
          if (s.proposed_by === "student" && !Number(s.is_read_by_prof)) slotsUnread[r.id] = 1;
          if (s.proposed_by === "professor" && Number(s.is_accepted) === 1 && !Number(s.is_read_by_prof)) accepted[r.id] = 1;
        });
      });
      return {
        success: true,
        professor_pending: pending,
        professor_slots_unread: Object.keys(slotsUnread).length,
        professor_student_accepted: Object.keys(accepted).length,
      };
    }
    if (ctx.user.role === "student") {
      var notif = 0, unread = {};
      db().requests.forEach(function (r) {
        if (!same(r.username, me)) return;
        if ((r.status === "approuve" || r.status === "rejete") && !Number(r.notif_seen)) notif++;
        if (["paye", "rejete_supprime_par_eleve", "annule_supprime_par_eleve"].indexOf(r.status) >= 0) return;
        slotsOf(r.id).forEach(function (s) {
          if (s.proposed_by === "professor" && !Number(s.is_read_by_student)) unread[r.id] = 1;
        });
      });
      return { success: true, student_notifications: notif, student_slots_unread: Object.keys(unread).length };
    }
    return { success: true, professor_pending: 0, student_notifications: 0, professor_slots_unread: 0, student_slots_unread: 0 };
  });

  route("clearRequestNotifications.php", function (ctx) {
    if (!ctx.user) return R(401, { error: TOKEN_FR });
    var me = ctx.user.username, n = 0;
    db().requests.forEach(function (r) {
      if (ctx.user.role === "student" && same(r.username, me) && (r.status === "approuve" || r.status === "rejete") && !Number(r.notif_seen)) {
        r.notif_seen = 1; n++;
      }
      if (ctx.user.role === "professor") {
        var c = course(r.prof_course_id);
        if (c && same(c.username, me) && (!r.status || r.status === "en_attente") && !Number(r.notif_seen)) { r.notif_seen = 1; n++; }
      }
    });
    if (ctx.user.role !== "student" && ctx.user.role !== "professor") return { success: false, message: "Rôle inconnu" };
    return { success: true, updated: n };
  });
})();
