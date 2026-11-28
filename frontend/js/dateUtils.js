// ParisDate : formatage des dates/heures TOUJOURS en heure de Paris (Europe/Paris),
// indépendamment du fuseau réglé sur l'appareil de l'utilisateur.
//
// Les valeurs stockées côté serveur sont des dates "naïves" en heure de Paris
// (ex: "2026-06-15 16:00:00"). Pour les afficher à l'identique sur n'importe quel
// appareil, on reconstruit la date à partir de ses composants en UTC puis on
// formate avec timeZone:"UTC" (le décalage du navigateur n'intervient jamais).
// Bonus: on n'utilise plus `new Date("2026-06-15 16:00:00")` qui renvoie
// "Invalid Date" sur iOS/Safari, ni `new Date("2026-06-15")` qui décale d'un jour
// sur les fuseaux à l'ouest de Greenwich.
(function () {
  var TZ = "Europe/Paris";

  // Découpe une chaîne "YYYY-MM-DD[ HH:MM[:SS]]" (ou avec "T") en composants.
  function parse(dbStr) {
    if (dbStr == null) return null;
    var s = String(dbStr).trim().replace("T", " ");
    var m = s.match(
      /^(\d{4})-(\d{2})-(\d{2})(?:[ ](\d{1,2}):(\d{2})(?::(\d{2}))?)?/
    );
    if (!m) return null;
    return {
      y: +m[1],
      mo: +m[2],
      d: +m[3],
      h: m[4] != null ? +m[4] : 0,
      mi: m[5] != null ? +m[5] : 0,
      s: m[6] != null ? +m[6] : 0,
      hasTime: m[4] != null,
    };
  }

  // Date construite en UTC à partir des composants (pour affichage device-independent).
  function asUTC(p) {
    return new Date(Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s));
  }

  // Décalage (ms) du fuseau Europe/Paris pour un instant réel donné.
  function tzOffsetMs(date) {
    var dtf = new Intl.DateTimeFormat("en-US", {
      timeZone: TZ,
      hour12: false,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    var parts = {};
    dtf.formatToParts(date).forEach(function (x) {
      parts[x.type] = x.value;
    });
    var asUtc = Date.UTC(
      +parts.year,
      +parts.month - 1,
      +parts.day,
      +parts.hour % 24,
      +parts.minute,
      +parts.second
    );
    return asUtc - date.getTime();
  }

  function fmtNaive(dbStr, opts) {
    var p = parse(dbStr);
    if (!p) return "";
    var d = asUTC(p);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleString("fr-FR", Object.assign({ timeZone: "UTC" }, opts));
  }

  var DEFAULT_DT = {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  };
  var DEFAULT_DATE = {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  };
  var DEFAULT_TIME = { hour: "2-digit", minute: "2-digit" };

  window.ParisDate = {
    parse: parse,

    // Affiche une date stockée (heure de Paris), par défaut date + heure.
    fmt: function (s, opts) {
      return fmtNaive(s, opts || DEFAULT_DT);
    },
    // Date seule (ex: "samedi 15 juin 2026").
    date: function (s, opts) {
      return fmtNaive(s, opts || DEFAULT_DATE);
    },
    // Heure seule (ex: "16:00").
    time: function (s, opts) {
      return fmtNaive(s, opts || DEFAULT_TIME);
    },

    // Instant réel (objet Date) correspondant à une heure de Paris naïve.
    // À utiliser pour les comparaisons avec `new Date()` (maintenant).
    instant: function (s) {
      var p = parse(s);
      if (!p) return null;
      var utc = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s);
      var off = tzOffsetMs(new Date(utc));
      return new Date(utc - off);
    },

    // Formate un instant réel (objet Date) en heure de Paris.
    fmtInstant: function (date, opts) {
      if (!(date instanceof Date) || isNaN(date.getTime())) return "";
      return date.toLocaleString(
        "fr-FR",
        Object.assign({ timeZone: TZ }, opts || DEFAULT_DT)
      );
    },

    // "YYYY-MM-DD" du jour calendaire à Paris, pour comparer des jours.
    // Accepte une chaîne naïve OU un objet Date (instant réel).
    dayKey: function (v) {
      if (v instanceof Date) {
        return new Intl.DateTimeFormat("en-CA", {
          timeZone: TZ,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(v);
      }
      var p = parse(v);
      if (!p) return "";
      return (
        p.y +
        "-" +
        String(p.mo).padStart(2, "0") +
        "-" +
        String(p.d).padStart(2, "0")
      );
    },

    // Composants {y, mo, d} du jour courant À PARIS (pour bâtir les calendriers
    // et la détection "aujourd'hui"/"passé" sur le fuseau de Paris, pas celui
    // de l'appareil).
    todayParts: function () {
      var parts = this.dayKey(new Date()).split("-").map(Number);
      return { y: parts[0], mo: parts[1], d: parts[2] };
    },
  };
})();
