/**
 * Gestion des notifications push Android avec FirebaseX
 * Notifications pour : messages reçus, demandes reçues, acceptation/rejet de demandes
 */

let firebasePlugin = null;
let userToken = null;

/**
 * Initialise Firebase et les notifications push
 */
function initializeFirebaseNotifications() {
  // Vérifier si FirebasePlugin est disponible (Cordova)
  if (typeof window.FirebasePlugin !== 'undefined') {
    firebasePlugin = window.FirebasePlugin;
    
    // Initialiser Firebase
    firebasePlugin.getToken(
      function (token) {
        userToken = token;
        console.log("Firebase Token:", token);
        // Envoyer ce token au serveur pour le stocker
        sendTokenToServer(token);
      },
      function (err) {
        console.error("Erreur lors de la récupération du token Firebase:", err);
      }
    );

    // Écouter les messages Firebase entrants
    firebasePlugin.onMessageReceived(
      function (message) {
        console.log("Message Firebase reçu:", message);
        handleFirebaseMessage(message);
      },
      function (err) {
        console.error("Erreur onMessageReceived:", err);
      }
    );

    // Écouter les tokens mis à jour
    firebasePlugin.onTokenRefresh(
      function (token) {
        console.log("Token Firebase mis à jour:", token);
        userToken = token;
        sendTokenToServer(token);
      },
      function (err) {
        console.error("Erreur onTokenRefresh:", err);
      }
    );
  } else {
    console.warn("FirebasePlugin non disponible (mode web/debug)");
  }
}

/**
 * Envoie le token Firebase au serveur pour le stocker
 * @param {string} token - Le token Firebase de l'appareil
 */
function sendTokenToServer(token) {
  const username = localStorage.getItem("username");
  const accessToken = localStorage.getItem("access_token");
  if (!username) {
    console.warn("Utilisateur non connecté, impossible d'envoyer le token");
    return;
  }

  if (!accessToken) {
    console.warn("Pas de token d'accès, envoi du token Firebase annulé");
    return;
  }

  $.ajax({
    url: url + "/storeFirebaseToken.php",
    type: "POST",
    data: {
      username: username,
      firebase_token: token,
      access_token: accessToken,
    },
    success: function (res) {
      console.log("Token Firebase envoyé au serveur:", res);
    },
    error: function (xhr, status, error) {
      console.error("Erreur lors de l'envoi du token:", error);
    },
  });
}

/**
 * Traite les messages Firebase reçus
 * @param {object} message - Le message reçu de Firebase
 */
function handleFirebaseMessage(message) {
  const data = message.data || {};
  const notificationType = data.type;

  console.log("Traitement du message, type:", notificationType);

  switch (notificationType) {
    case "new_message":
      handleNewMessage(data);
      break;
    case "new_request":
      handleNewRequest(data);
      break;
    case "request_accepted":
      handleRequestAccepted(data);
      break;
    case "request_rejected":
      handleRequestRejected(data);
      break;
    default:
      console.warn("Type de notification inconnu:", notificationType);
      showLocalNotification("Nouvelle notification", message.title || "");
  }

  // Rafraîchir les données si l'app est en focus
  if (document.hasFocus && document.hasFocus()) {
    checkUnreadMessages();
  }
}

/**
 * Gère les notifications de nouveaux messages
 */
function handleNewMessage(data) {
  const fromUser = data.from_user || "Utilisateur";
  const messagePreview = data.message_preview || "Vous avez un nouveau message";

  showLocalNotification(
    "Nouveau message",
    `De ${fromUser}: ${messagePreview}`,
    "message_icon"
  );

  // Incrémenter le compteur de messages non lus
  updateUnreadMessageCount();
}

/**
 * Gère les notifications de nouvelles demandes
 */
function handleNewRequest(data) {
  const fromUser = data.from_user || "Utilisateur";
  const courseTitle = data.course_title || "un cours";
  const message = `Nouvelle demande de ${fromUser} pour ${courseTitle}`;

  showLocalNotification("Nouvelle demande", message, "request_icon");

  // Incrémenter le compteur de demandes
  updateUnreadRequestCount();
}

/**
 * Gère les notifications d'acceptation de demande
 */
function handleRequestAccepted(data) {
  const courseTitle = data.course_title || "un cours";
  const acceptedBy = data.accepted_by || "Professeur";
  const message = `Votre demande pour ${courseTitle} a été acceptée par ${acceptedBy}`;

  showLocalNotification("Demande acceptée", message, "accept_icon");
}

/**
 * Gère les notifications de rejet de demande
 */
function handleRequestRejected(data) {
  const courseTitle = data.course_title || "un cours";
  const rejectedBy = data.rejected_by || "Professeur";
  const message = `Votre demande pour ${courseTitle} a été rejetée par ${rejectedBy}`;

  showLocalNotification("Demande rejetée", message, "reject_icon");
}

/**
 * Affiche une notification locale sur l'appareil
 * @param {string} title - Titre de la notification
 * @param {string} message - Corps du message
 * @param {string} icon - Icône (optionnel)
 */
function showLocalNotification(title, message, icon = "app_icon") {
  if (typeof window.FirebasePlugin !== 'undefined') {
    window.FirebasePlugin.sendNotification({
      title: title,
      body: message,
      icon: icon,
    }, function() {
      console.log("Notification affichée:", title);
    }, function(err) {
      console.error("Erreur lors de l'affichage de la notification:", err);
    });
  } else {
    // Fallback pour le mode web
    console.log(`[Notification] ${title}: ${message}`);
  }
}

/**
 * Met à jour le compteur de messages non lus
 */
function updateUnreadMessageCount() {
  // Appeler la fonction existante de checkUnreadMessages
  // qui devrait être définie dans app.js
  if (typeof checkUnreadMessages === 'function') {
    checkUnreadMessages();
  }
}

/**
 * Met à jour le compteur de demandes non lues
 */
function updateUnreadRequestCount() {
  // Appeler la fonction existante de checkUnreadRequests
  // qui est définie dans app.js
  if (typeof checkUnreadRequests === 'function') {
    checkUnreadRequests();
  }
}

// Initialiser les notifications au démarrage de l'app
$(document).ready(function () {
  // Attendre que Cordova soit chargé (si applicable)
  if (document.readyState === 'loading') {
    document.addEventListener('deviceready', initializeFirebaseNotifications);
  } else {
    // Cordova déjà chargé ou non disponible (web)
    setTimeout(initializeFirebaseNotifications, 500);
  }
});
