// URL de l'API (serveur PHP).
// Par défaut, on conserve le serveur machine.
// Pour tester avec un backend local, utilise l'override explicite:
//   localStorage.setItem('api_base_url', 'http://127.0.0.1:60471'); location.reload();
// Pour revenir au défaut:
//   localStorage.removeItem('api_base_url'); location.reload();
var url = (function () {
  try {
    var override = localStorage.getItem("api_base_url") || "";
    if (override) return String(override).replace(/\/+$/, "");
  } catch (e) {
    // ignore
  }

  return "https://api.monprofx.fr";
})();
var client_id = "testclient";
var client_secret = "not-the-production-secret"; // replaced in this public copy

function oAuthConnect($username, $password) {
  // récupérez ici avec Jquery les valeurs contenus dans vos champs <input> du template de login
  return $.ajax({
    url: url + "/token.php",
    method: "POST",
    data: {
      client_id: client_id,
      client_secret: client_secret,
      grant_type: "password",
      username: $username,
      password: $password,
    },
    global: false,
    dataType: "json"
  });
}
