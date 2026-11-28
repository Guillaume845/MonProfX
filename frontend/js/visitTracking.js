// Compteur de visites anonyme pour suivre la campagne (groupes Facebook, etc.).
// Envoie un événement par page vue (chargement initial + chaque navigation interne),
// avec les paramètres UTM de l'URL (conservés dans location.search tout au long de la session SPA).
// Pour créer un lien de campagne : https://monprofx.fr/?utm_source=facebook&utm_medium=post&utm_campaign=nom-du-groupe
//
// Important : la navigation par clic dans l'app utilise history.pushState() (voir app.js),
// qui ne déclenche PAS d'événement hashchange/popstate. Le seul point de passage commun à
// toute navigation (clic, retour navigateur, redirection programmatique) est l'appel à la
// fonction route() exposée en global (window.route). On s'y accroche en priorité ; l'écoute
// hashchange/popstate reste en secours si route() n'est pas encore disponible.
(function () {
  var lastPath = null;

  function sendVisit() {
    try {
      var path = window.location.hash;
      if (!path || path === "#") path = "#index";
      if (path === lastPath) return; // évite les doublons (ex: hashchange + popstate pour le même hash)
      var isFirstVisit = lastPath === null;
      lastPath = path;

      var params = new URLSearchParams(window.location.search);
      var payload = {
        path: path,
        referrer: isFirstVisit ? document.referrer || "" : "",
        utm_source: params.get("utm_source") || "",
        utm_medium: params.get("utm_medium") || "",
        utm_campaign: params.get("utm_campaign") || "",
      };

      var base =
        typeof url !== "undefined" && url ? url : "https://api.monprofx.fr";

      $.post(base + "/trackVisit.php", payload);
    } catch (e) {
      // Le tracking ne doit jamais bloquer la navigation.
    }
  }

  // Ce script est chargé après app.js dans index.html : au moment où ce bloc
  // s'exécute (synchrone, pendant le parsing HTML), le DOM n'est pas forcément
  // "ready" et window.route (assignée par app.js dans son propre $(document).ready)
  // peut ne pas exister encore. On attend le ready, comme app.js a été parsé avant
  // ce script, son $(document).ready s'exécute en premier (ordre FIFO de jQuery),
  // donc window.route est garantie disponible ici.
  $(document).ready(function () {
    try {
      sendVisit();

      if (typeof window.route === "function") {
        var originalRoute = window.route;
        window.route = function () {
          var result = originalRoute.apply(this, arguments);
          sendVisit();
          return result;
        };
      } else {
        // Repli si route() n'est pas exposée globalement (ex: erreur de chargement de app.js).
        $(window).on("hashchange popstate", sendVisit);
      }
    } catch (e) {
      // Le tracking ne doit jamais bloquer le chargement de l'app.
    }
  });
})();
