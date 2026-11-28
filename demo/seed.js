/*
 * MonProfX demo mode: seed data.
 *
 * Every person here is fictional: invented names, generated avatars, fake
 * emails on example.com. Dates are computed relative to the moment the
 * visitor first opens the demo, so the scenario always makes sense:
 *
 *  Camille (student persona)
 *   - a request to Inès where Inès has counter-proposed two slots (accept one, then pay)
 *   - a request to Hugo already approved: "Payer maintenant" is available
 *   - a paid lesson with Antoine that started two hours ago: the money is
 *     held in escrow, the 4 digit code is visible, a refund can be requested,
 *     and "+24 h" on the demo clock releases the payment
 *   - a finished lesson with Clara (validated, liked, commented)
 *
 *  Antoine (tutor persona)
 *   - Camille's held payment, waiting for the validation code
 *   - a new request from Lucas with three proposed slots
 *
 *  Admin persona: pending profile edits to moderate, one report, visit stats.
 */
(function () {
  "use strict";

  var PASSWORD = "demo1234";

  var PALETTE = ["#2563eb", "#0891b2", "#7c3aed", "#db2777", "#ea580c", "#16a34a", "#ca8a04", "#4f46e5", "#0d9488", "#be123c", "#9333ea", "#0369a1"];

  function avatar(first, last, i) {
    var initials = (first.charAt(0) + last.charAt(0)).toUpperCase();
    var bg = PALETTE[i % PALETTE.length];
    var svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160">' +
      '<rect width="160" height="160" fill="' + bg + '"/>' +
      '<circle cx="80" cy="64" r="30" fill="rgba(255,255,255,0.22)"/>' +
      '<path d="M28 160c4-34 26-52 52-52s48 18 52 52z" fill="rgba(255,255,255,0.22)"/>' +
      '<text x="80" y="92" font-family="Segoe UI,Helvetica,Arial,sans-serif" font-size="56" font-weight="700" fill="#fff" text-anchor="middle">' + initials + "</text>" +
      "</svg>";
    return "data:image/svg+xml;base64," + btoa(svg);
  }

  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function ymd(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function sql(d) { return ymd(d) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds()); }

  // a Date at `days` from today, at hour h (local time)
  function at(days, h, m) {
    var d = new Date();
    d.setDate(d.getDate() + days);
    d.setHours(h, m || 0, 0, 0);
    return d;
  }

  function hoursAgo(h) {
    return new Date(Date.now() - h * 3600 * 1000);
  }

  var TUTORS = [
    ["antoine.leroy", "Antoine", "Leroy", "Palaiseau (91) ou en visio",
      "Élève en deuxième année à l'X. J'ai donné des cours de maths et de physique pendant toute ma prépa, du collège à la terminale. J'aime bien commencer par refaire un exercice que l'élève a raté, pour voir où ça coince."],
    ["ines.benali", "Inès", "Benali", "Paris 15e",
      "Passionnée de maths et d'informatique. Je prépare aux épreuves du bac et aux oraux de prépa, avec beaucoup d'exercices et des fiches de méthode."],
    ["hugo.marchand", "Hugo", "Marchand", "Massy (91)",
      "Physique-chimie du collège à la prépa. Patient, j'insiste sur la compréhension avant le calcul."],
    ["clara.nguyen", "Clara", "Nguyen", "Paris 5e",
      "Bilingue anglais, année d'échange à Toronto. Cours de conversation, préparation au TOEFL et maths niveau lycée."],
    ["theo.garnier", "Théo", "Garnier", "Palaiseau (91)",
      "Python, algorithmique et maths pour la prépa. J'ai été colleur bénévole en MPSI."],
    ["lea.fontaine", "Léa", "Fontaine", "Versailles (78)",
      "SVT et chimie. Ancienne finaliste des Olympiades de chimie."],
    ["mehdi.rahmani", "Mehdi", "Rahmani", "Paris 13e",
      "Économie et maths appliquées. J'aide surtout les lycéens en spécialité SES et maths."],
    ["sarah.cohen", "Sarah", "Cohen", "Paris 6e",
      "Philosophie et français : méthodologie de la dissertation et du commentaire, préparation au bac de français."],
  ];

  var STUDENTS = [
    ["camille.durand", "Camille", "Durand", "Antony (92)", "En terminale, spécialités maths et physique."],
    ["lucas.petit", "Lucas", "Petit", "Orsay (91)", "En première, je veux remonter ma moyenne en physique."],
    ["emma.roux", "Emma", "Roux", "Paris 14e", ""],
    ["jules.bernard", "Jules", "Bernard", "Palaiseau (91)", ""],
  ];

  var COURSES = ["Anglais", "Chimie", "Économie", "Français", "Histoire-Géographie", "Informatique", "Mathématiques", "Philosophie", "Physique", "SVT"];

  var OFFERS = [
    ["antoine.leroy", "Mathématiques", 25, "présentiel"],
    ["antoine.leroy", "Physique", 25, "distanciel"],
    ["ines.benali", "Mathématiques", 30, "présentiel"],
    ["ines.benali", "Informatique", 30, "distanciel"],
    ["hugo.marchand", "Physique", 25, "présentiel"],
    ["hugo.marchand", "Chimie", 25, "présentiel"],
    ["clara.nguyen", "Anglais", 28, "distanciel"],
    ["clara.nguyen", "Mathématiques", 25, "présentiel"],
    ["theo.garnier", "Informatique", 30, "distanciel"],
    ["theo.garnier", "Mathématiques", 30, "présentiel"],
    ["lea.fontaine", "SVT", 22, "présentiel"],
    ["lea.fontaine", "Chimie", 22, "distanciel"],
    ["mehdi.rahmani", "Économie", 25, "distanciel"],
    ["mehdi.rahmani", "Mathématiques", 25, "présentiel"],
    ["sarah.cohen", "Philosophie", 25, "présentiel"],
    ["sarah.cohen", "Français", 25, "distanciel"],
  ];

  var PLANNING = {
    "antoine.leroy": [["lundi", 18, 20], ["mercredi", 14, 18], ["samedi", 10, 12]],
    "ines.benali": [["mardi", 17, 20], ["jeudi", 17, 20], ["dimanche", 10, 12]],
    "hugo.marchand": [["lundi", 17, 19], ["mercredi", 15, 19], ["vendredi", 17, 19]],
    "clara.nguyen": [["mardi", 18, 21], ["samedi", 9, 13]],
    "theo.garnier": [["mercredi", 13, 18], ["vendredi", 18, 21]],
    "lea.fontaine": [["jeudi", 16, 19], ["samedi", 14, 17]],
    "mehdi.rahmani": [["lundi", 19, 21], ["dimanche", 14, 18]],
    "sarah.cohen": [["mardi", 16, 18], ["jeudi", 18, 20]],
    "camille.durand": [["mercredi", 14, 19], ["samedi", 9, 12]],
    "lucas.petit": [["lundi", 17, 20], ["mercredi", 14, 18]],
  };

  function build() {
    var db = {
      users: [], administrateurs: ["admin.demo"], courses: COURSES.slice(), prof_courses: [], eleve_matieres: [],
      planning: [], requests: [], slots: [], payments: [], conversations: [], messages: [],
      professor_ratings: [], professor_comments: [], professor_reports: [], payment_disputes: [],
      admin_tasks: [], site_visits: [], email_verification: [], password_reset: [], tokens: {},
      clockOffsetMs: 0, createdAt: sql(new Date()),
    };
    var i = 0;
    TUTORS.forEach(function (t) {
      db.users.push({
        username: t[0], password: PASSWORD, role: "professor", first_name: t[1], last_name: t[2],
        email: t[0] + "@polytechnique.example.com", phone: "0600000" + pad(i) + "0", location: t[3],
        image: avatar(t[1], t[2], i), description: t[4],
      });
      i++;
    });
    STUDENTS.forEach(function (s) {
      db.users.push({
        username: s[0], password: PASSWORD, role: "student", first_name: s[1], last_name: s[2],
        email: s[0] + "@example.com", phone: "0700000" + pad(i) + "0", location: s[3],
        image: avatar(s[1], s[2], i), description: s[4] || null,
      });
      i++;
    });
    db.users.push({
      username: "admin.demo", password: PASSWORD, role: "student", first_name: "Admin", last_name: "Démo",
      email: "admin@example.com", phone: "", location: "", image: avatar("Admin", "Démo", 11), description: null,
    });

    OFFERS.forEach(function (o, k) {
      db.prof_courses.push({ id: k + 1, username: o[0], course: o[1], tarif: String(o[2]), forme_cours: o[3] });
    });
    function offer(user, courseName) {
      return db.prof_courses.find(function (c) { return c.username === user && c.course === courseName; }).id;
    }

    var pid = 1;
    Object.keys(PLANNING).forEach(function (u) {
      PLANNING[u].forEach(function (p) {
        db.planning.push({ id: pid++, username: u, day_of_week: p[0], start_time: pad(p[1]) + ":00:00", end_time: pad(p[2]) + ":00:00", is_available: 1 });
      });
    });

    db.eleve_matieres.push(
      { id: 1, username: "camille.durand", course: "Mathématiques", description: "Préparer le bac et surtout les suites et les intégrales.", forme_cours: "présentiel" },
      { id: 2, username: "camille.durand", course: "Physique", description: "Mécanique et ondes, je bloque sur les exercices longs.", forme_cours: "présentiel" },
      { id: 3, username: "lucas.petit", course: "Physique", description: "Remonter ma moyenne avant le conseil de classe.", forme_cours: "distanciel" }
    );

    // ---------------------------------------------------------- requests
    var rid = 0, sid = 0;
    function request(student, offerId, status, createdAt, extra) {
      var r = Object.assign({
        id: ++rid, prof_course_id: offerId, username: student, status: status, created_at: sql(createdAt),
        approved_at: null, notif_seen: 0, negotiation_status: "student_proposed", last_proposer: "student",
      }, extra || {});
      db.requests.push(r);
      return r;
    }
    function slot(r, by, date, accepted, readProf, readStudent) {
      db.slots.push({
        id: ++sid, request_id: r.id, proposed_by: by, slot_date: ymd(date), slot_time: pad(date.getHours()) + ":00:00",
        created_at: sql(hoursAgo(by === "student" ? 30 : 5)), is_accepted: accepted ? 1 : 0,
        is_read_by_prof: readProf ? 1 : 0, is_read_by_student: readStudent ? 1 : 0,
      });
    }

    // Camille -> Inès: Inès counter-proposed two slots, unread by Camille
    var r1 = request("camille.durand", offer("ines.benali", "Mathématiques"), "en_attente", hoursAgo(30),
      { negotiation_status: "professor_proposed", last_proposer: "professor" });
    slot(r1, "student", at(1, 17), false, true, true);
    slot(r1, "student", at(2, 18), false, true, true);
    slot(r1, "professor", at(3, 18), false, true, false);
    slot(r1, "professor", at(5, 17), false, true, false);

    // Camille -> Hugo: approved, waiting for payment
    var r2 = request("camille.durand", offer("hugo.marchand", "Physique"), "approuve", hoursAgo(50),
      { negotiation_status: "accepted", approved_at: sql(hoursAgo(20)) });
    slot(r2, "student", at(2, 17), true, true, true);
    slot(r2, "student", at(4, 18), false, true, true);

    // Théo rejected an old request from Camille
    request("camille.durand", offer("theo.garnier", "Informatique"), "rejete", hoursAgo(24 * 6), { notif_seen: 1 });

    // Lucas -> Antoine: new request with three slots
    var r4 = request("lucas.petit", offer("antoine.leroy", "Physique"), "en_attente", hoursAgo(3));
    slot(r4, "student", at(1, 18), false, false, true);
    slot(r4, "student", at(3, 14), false, false, true);
    slot(r4, "student", at(5, 10), false, false, true);

    // Paid requests are kept with status "paye" (hidden from request lists)
    var r5 = request("camille.durand", offer("antoine.leroy", "Mathématiques"), "paye", hoursAgo(24 * 3),
      { negotiation_status: "accepted", approved_at: sql(hoursAgo(24 * 2)), notif_seen: 1 });
    var r6 = request("camille.durand", offer("clara.nguyen", "Anglais"), "paye", hoursAgo(24 * 14),
      { negotiation_status: "accepted", approved_at: sql(hoursAgo(24 * 13)), notif_seen: 1 });

    // ---------------------------------------------------------- payments
    var payId = 0;
    function payment(student, prof, offerId, status, courseDate, extra) {
      var p = Object.assign({
        id: ++payId, student_username: student, professor_username: prof, prof_course_id: offerId, amount: "10.00",
        status: status, payment_method: "stripe", stripe_payment_intent_id: "pi_demo_seed_" + payId,
        transaction_id: "pi_demo_seed_" + payId, paid_at: sql(new Date(courseDate.getTime() - 2 * 86400000)),
        course_datetime: sql(courseDate), release_at: sql(new Date(courseDate.getTime() + 86400000)),
        course_validation_code: String(1000 + Math.floor(Math.random() * 9000)), dispute_status: "none",
        course_validated_at: null, course_validated_by: null, refund_requested_at: null, refund_reason: null, released_at: null,
      }, extra || {});
      db.payments.push(p);
      return p;
    }

    // Lesson with Antoine started two hours ago: money held in escrow
    var start = new Date();
    start.setMinutes(0, 0, 0);
    start = new Date(start.getTime() - 2 * 3600 * 1000);
    payment("camille.durand", "antoine.leroy", r5.prof_course_id, "held", start);
    slot(r5, "professor", start, true, true, true);

    var past = at(-12, 18);
    payment("camille.durand", "clara.nguyen", r6.prof_course_id, "completed", past,
      { course_validated_at: sql(new Date(past.getTime() + 2400000)), course_validated_by: "clara.nguyen", released_at: sql(new Date(past.getTime() + 2400000)) });

    // History that feeds the tutors' public counters
    var h = [
      ["emma.roux", "antoine.leroy", "Mathématiques", -20], ["jules.bernard", "antoine.leroy", "Physique", -9],
      ["emma.roux", "ines.benali", "Informatique", -15], ["lucas.petit", "ines.benali", "Mathématiques", -25],
      ["jules.bernard", "hugo.marchand", "Chimie", -18], ["emma.roux", "clara.nguyen", "Anglais", -30],
      ["lucas.petit", "lea.fontaine", "SVT", -11], ["emma.roux", "mehdi.rahmani", "Économie", -8],
      ["jules.bernard", "sarah.cohen", "Philosophie", -22],
    ];
    h.forEach(function (x) {
      var d = at(x[3], 17);
      payment(x[0], x[1], offer(x[1], x[2]), "completed", d,
        { course_validated_at: sql(new Date(d.getTime() + 3000000)), course_validated_by: x[1], released_at: sql(new Date(d.getTime() + 3000000)) });
    });
    // A refunded lesson (the tutor did not show up)
    var noShow = at(-6, 18);
    var refunded = payment("jules.bernard", "theo.garnier", offer("theo.garnier", "Mathématiques"), "refunded", noShow,
      { dispute_status: "refunded", refund_requested_at: sql(new Date(noShow.getTime() + 5400000)), refund_reason: "code_non_valide", released_at: sql(new Date(noShow.getTime() + 5400000)) });
    db.payment_disputes.push({
      id: 1, payment_id: refunded.id, student_username: "jules.bernard", professor_username: "theo.garnier",
      reason: "code_non_valide", description: "Le professeur ne s'est pas connecté à la visio et ne répond pas aux messages.",
      status: "decided", created_at: refunded.refund_requested_at, archived_at: null,
    });

    // ----------------------------------------------------- conversations
    var convId = 0, msgId = 0;
    function conversation(prof, student, lines) {
      var c = { id: ++convId, prof_username: prof, student_username: student, created_at: lines.length ? lines[0][2] : sql(new Date()) };
      db.conversations.push(c);
      lines.forEach(function (l) {
        var fromProf = l[0] === "p";
        db.messages.push({
          id: ++msgId, conversation_id: c.id,
          sender_username: fromProf ? prof : student, receiver_username: fromProf ? student : prof,
          content: l[1], sent_at: l[2], is_read: l[3] === false ? 0 : 1,
        });
      });
      return c;
    }
    conversation("antoine.leroy", "camille.durand", [
      ["s", "Bonjour Antoine, merci d'avoir accepté ! Je vous envoie le sujet du dernier DS ?", sql(hoursAgo(40))],
      ["p", "Bonjour Camille, oui envoie-le, on commencera par l'exercice sur les suites.", sql(hoursAgo(39))],
      ["s", "C'est parti, à tout à l'heure.", sql(hoursAgo(3))],
      ["p", "Pense à me donner le code à 4 chiffres pendant le cours, c'est ce qui valide la séance.", sql(hoursAgo(2.5)), false],
    ]);
    conversation("clara.nguyen", "camille.durand", [
      ["p", "Hi Camille! Ready for our first session?", sql(at(-13, 10))],
      ["s", "Yes! I'm a bit stressed about the oral exam.", sql(at(-13, 11))],
      ["p", "Don't worry, we'll do a mock oral together. See you tomorrow.", sql(at(-13, 12))],
    ]);
    conversation("antoine.leroy", "emma.roux", [
      ["s", "Merci pour le cours, j'ai eu 15 au contrôle !", sql(at(-17, 20))],
      ["p", "Bravo Emma, bien joué !", sql(at(-17, 21))],
    ]);

    // ------------------------------------------- ratings and comments
    var likes = [
      ["antoine.leroy", "emma.roux", 1], ["antoine.leroy", "jules.bernard", 1], ["ines.benali", "emma.roux", 1],
      ["ines.benali", "lucas.petit", 1], ["clara.nguyen", "camille.durand", 1], ["clara.nguyen", "emma.roux", 1],
      ["hugo.marchand", "jules.bernard", 1], ["lea.fontaine", "lucas.petit", 1], ["theo.garnier", "jules.bernard", -1],
    ];
    likes.forEach(function (l) { db.professor_ratings.push({ professor_username: l[0], student_username: l[1], rating: l[2] }); });
    var comments = [
      ["antoine.leroy", "emma.roux", "Très clair et patient, il a repris toutes mes erreurs du dernier contrôle.", -19],
      ["antoine.leroy", "jules.bernard", "Super cours de physique, avec plein d'astuces pour aller vite.", -8],
      ["clara.nguyen", "camille.durand", "Clara m'a fait passer un oral blanc, ça m'a vraiment rassurée.", -11],
      ["ines.benali", "lucas.petit", "Très bonnes fiches de méthode.", -24],
    ];
    comments.forEach(function (c, k) {
      db.professor_comments.push({ id: k + 1, professor_username: c[0], student_username: c[1], comment: c[2], created_at: sql(at(c[3], 21)) });
    });
    db.professor_reports.push({
      id: 1, professor_username: "theo.garnier", student_username: "jules.bernard", category: "other",
      description: "Le cours d'essai n'a pas eu lieu, je n'ai pas eu de nouvelles.", status: "open",
      created_at: sql(new Date(noShow.getTime() + 6000000)), archived_at: null,
    });

    // ------------------------------------------ profile edits to moderate
    db.admin_tasks.push(
      {
        id: 1, actor_username: "sarah.cohen", type: "professor_profile_update", status: "pending", decided_at: null,
        payload: JSON.stringify({ field: "description", old: TUTORS[7][4], new: TUTORS[7][4] + " Je propose aussi un atelier d'oral pour le grand oral du bac.", length: TUTORS[7][4].length + 66 }),
        created_at: sql(hoursAgo(6)),
      },
      {
        id: 2, actor_username: "mehdi.rahmani", type: "professor_profile_update", status: "pending", decided_at: null,
        payload: JSON.stringify({ field: "description", old: TUTORS[6][4], new: "Économie et maths appliquées pour les lycéens (spécialités SES et maths). Je donne aussi un coup de main sur les exposés.", length: 117 }),
        created_at: sql(hoursAgo(26)),
      }
    );

    // --------------------------------------------- synthetic site visits
    // Fake traffic so the admin statistics page has something to show.
    var seed = 7;
    function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
    var sources = [[null, 0.45], ["facebook", 0.33], ["whatsapp", 0.14], ["instagram", 0.08]];
    var campaigns = { facebook: ["groupe-parents-antony", "groupe-parents-palaiseau", "groupe-parents-paris15"], whatsapp: ["parents-lycee"], instagram: ["story-rentree"] };
    var pages = [["#index", 0.42], ["#OffresDeCours", 0.28], ["#detailsProf", 0.12], ["#register", 0.08], ["#login", 0.06], ["#APropos", 0.04]];
    function pick(list) { var x = rnd(), acc = 0; for (var k = 0; k < list.length; k++) { acc += list[k][1]; if (x <= acc) return list[k][0]; } return list[0][0]; }
    for (var day = 29; day >= 0; day--) {
      var n = Math.round(8 + 10 * rnd() + (day < 12 ? 14 : 0) * rnd());
      for (var v = 0; v < n; v++) {
        var src = pick(sources);
        var d = at(-day, 8 + Math.floor(rnd() * 14), Math.floor(rnd() * 60));
        if (d > new Date()) continue;
        db.site_visits.push({
          visited_at: sql(d), path: pick(pages),
          referrer: src === "facebook" ? "https://www.facebook.com/" : (src ? null : (rnd() < 0.3 ? "https://www.google.com/" : null)),
          utm_source: src, utm_medium: src ? "post" : null,
          utm_campaign: src ? campaigns[src][Math.floor(rnd() * campaigns[src].length)] : null,
        });
      }
    }
    return db;
  }

  window.MonProfXSeed = {
    build: build,
    password: PASSWORD,
    personas: { student: "camille.durand", professor: "antoine.leroy", admin: "admin.demo" },
  };
})();
