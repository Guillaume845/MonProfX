// Helper Mustache pour tronquer la localisation à 20 caractères
if (typeof window.Mustache !== "undefined") {
  window.Mustache.tags = ["{{", "}}"];
  window.Mustache.parse = window.Mustache.parse || function () {};
  window.Mustache.helpers = window.Mustache.helpers || {};
  window.Mustache.helpers.shortLocation = function () {
    return function (text, render) {
      var loc = render(text);
      if (loc && loc.length > 20) {
        return loc.substring(0, 20) + '…';
      }
      return loc;
    };
  };
}

// Chargement synchrone de app.env pour exposer PAYMENT_AMOUNT_EURO
window.PAYMENT_AMOUNT_EURO = 10;
function loadAppEnv(callback) {
  var xhr = new XMLHttpRequest();
  xhr.open('GET', 'js/app.env', false); // synchrone pour garantir la dispo
  xhr.onreadystatechange = function () {
    if (xhr.readyState === 4 && xhr.status === 200) {
      var lines = xhr.responseText.split('\n');
      lines.forEach(function (line) {
        var match = line.match(/^PAYMENT_AMOUNT_EURO\s*=\s*(\d+(?:\.\d+)?)/);
        if (match) {
          window.PAYMENT_AMOUNT_EURO = parseFloat(match[1]);
        }
      });
    }
    if (callback) callback();
  };
  xhr.send();
}

loadAppEnv();

// Fonction pour supprimer le compte utilisateur
function supprimerMonCompte() {
  const access_token = localStorage.getItem("access_token");
  if (!access_token) {
    showInfoModal(
      "Erreur",
      "Vous devez être connecté pour supprimer votre compte.",
      "error"
    );
    window.location.hash = "#login";
    return;
  }

  // Appel AJAX pour supprimer le compte
  $.ajax({
    url: url + "/deleteAccount.php",
    method: "POST",
    data: { access_token },
    success: function (data) {
      try {
        if (typeof data === "string") data = JSON.parse(data);
      } catch (e) {}
      if (data && data.success) {
        // Vider tout le stockage local/session et rediriger immédiatement
        localStorage.clear();
        sessionStorage.clear();
        showInfoModal(
          "Compte supprimé",
          "Votre compte et toutes vos données associées ont été supprimés.",
          "success"
        );
        window.location.hash = "#accueil";
        route();
      } else {
        showInfoModal(
          "Erreur",
          (data && data.error) || "Erreur lors de la suppression du compte.",
          "error"
        );
      }
    },
    error: function (xhr) {
      let msg = "Erreur de connexion";
      if (xhr.responseText) {
        try {
          const resp = JSON.parse(xhr.responseText);
          if (resp.error) msg = resp.error;
        } catch {}
      }
      showInfoModal("Erreur", msg, "error");
    },
  });
}

window.supprimerMonCompte = supprimerMonCompte;

$(document).ready(function () {
  // pushState ne déclenche pas hashchange, donc on écoute aussi popstate (bouton retour).
  $(window).on("hashchange popstate", route);

  // history.pushState est la seule méthode garantie sans scroll dans tous les navigateurs.
  // window.location.hash = x provoque un scroll to top dans Firefox si l'ancre n'existe pas.
  $(document).on("click", "a[href^='#']", function (e) {
    var $a = $(this);
    if ($a.attr("data-bs-toggle") || $a.attr("data-bs-dismiss") || $a.attr("data-bs-target")) return;
    var hash = $a.attr("href");
    if (!hash || hash === "#") return;
    e.preventDefault();
    if (window.location.hash !== hash) {
      history.pushState(null, "", hash);
    }
    route();
  });

  setInterval(checkUnreadMessages, 30000);
  setInterval(checkUnreadRequests, 30000);

  // Flag pour ignorer l'intercepteur global pendant une tentative de login
  let isLoginInProgress = false;
  let recentLoginAttemptFailed = false; // Track if login just failed to prevent false "Session expirée" modal

  // Nettoyage complet de la session locale
  function clearSessionData() {
    [
      "access_token",
      "username",
      "role",
      "first_name",
      "last_name",
      "email",
      "image",
      "description",
      "is_admin",
    ].forEach((k) => localStorage.removeItem(k));
  }

  // 1. Détection STRICTE de l'expiration technique
  function isTokenExpiredError(xhr) {
    if (isLoginInProgress) return false;
    if (!xhr.responseText || xhr.status !== 401) return false;

    const response = xhr.responseText;

    // Si c'est une erreur de credentials (mauvais login), on retourne FALSE
    // pour ne pas déclencher le modal "Session expirée"
    if (
      response.includes("invalid_grant") ||
      response.includes("invalid_request")
    ) {
      return false;
    }

    // On ne retourne TRUE que si le message parle explicitement du token d'accès INVALIDE/EXPIRÉ
    // (pas juste la présence du mot "access_token" dans le message)
    return (
      response.includes("Token d'accès invalide ou expiré") ||
      response.includes("Invalid or expired token") ||
      response.includes("access token is invalid") ||
      response.includes("access token has expired")
    );
  }

  function handleTokenExpiredError() {
    if (isLoginInProgress) {
      return;
    }

    // RADICAL: If a login just failed, don't show "Session expirée" modal
    // This prevents the false modal when user enters wrong password
    if (recentLoginAttemptFailed) {
      // Clear the flag and stay silent
      recentLoginAttemptFailed = false;
      clearSessionData();
      return;
    }

    // Radical safety: if the user isn't currently logged in (no token/username),
    // do not show the "Session expirée" modal. This avoids false positives
    // during failed login attempts (e.g. invalid password) and when already logged out.
    let hadSession = false;
    try {
      hadSession =
        !!localStorage.getItem("access_token") ||
        !!localStorage.getItem("username");
    } catch (e) {
      hadSession = false;
    }

    clearSessionData();

    if (!hadSession) {
      // Nothing to expire: stay silent.
      return;
    }

    // On n'affiche le modal que si on n'est pas déjà en train de se loguer
    if (window.location.hash !== "#login") {
      showInfoModal(
        "Session expirée",
        "Votre session a expiré. Veuillez vous reconnecter.",
        "warning"
      );
      setTimeout(() => {
        window.location.hash = "#login";
        route();
      }, 2000);
    }
  }

  function extractLoginError(xhr, defaultMsg = "Erreur de connexion") {
    try {
      if (xhr && xhr.responseJSON) {
        const err = xhr.responseJSON;
        const code = (err.error || "").toLowerCase();
        if (code === "invalid_grant")
          return "Identifiant ou mot de passe incorrect.";
        if (code === "invalid_client") return "Client OAuth invalide.";
        if (code === "unauthorized_client") return "Client non autorisé.";
        return err.error_description || err.error || defaultMsg;
      }
      const txt = xhr && xhr.responseText ? xhr.responseText : "";
      if (txt) {
        try {
          const parsed = JSON.parse(txt);
          const code = (parsed.error || "").toLowerCase();
          if (code === "invalid_grant")
            return "Identifiant ou mot de passe incorrect.";
          if (code === "invalid_client") return "Client OAuth invalide.";
          if (code === "unauthorized_client") return "Client non autorisé.";
          if (parsed.error_description || parsed.message)
            return parsed.error_description || parsed.message;
          if (parsed.error) return parsed.error;
        } catch (e) {}
        return txt;
      }
    } catch (e) {}
    return defaultMsg;
  }

  function isInvalidGrant(xhr) {
    try {
      if (!xhr) return false;
      if (xhr.responseJSON && typeof xhr.responseJSON === "object") {
        return (
          String(xhr.responseJSON.error || "").toLowerCase() === "invalid_grant"
        );
      }
      const txt = xhr.responseText || "";
      try {
        const parsed = JSON.parse(txt);
        return String(parsed.error || "").toLowerCase() === "invalid_grant";
      } catch (e) {
        return txt.toLowerCase().includes("invalid_grant");
      }
    } catch (e) {
      return false;
    }
  }

  function showGranularLoginError(username, fallbackMsg) {
    $.ajax({
      url: url + "/userExists.php",
      method: "POST",
      dataType: "json",
      data: { username: username },
      global: false,
      timeout: 8000,
    })
      .done(function (res) {
        if (res && res.success && res.exists === false) {
          showInfoModal(
            "Erreur de connexion",
            "Ce nom d'utilisateur n'existe pas.",
            "error"
          );
          return;
        }
        showInfoModal("Erreur de connexion", "Mauvais mot de passe.", "error");
      })
      .fail(function () {
        showInfoModal(
          "Erreur de connexion",
          fallbackMsg || "Identifiant ou mot de passe incorrect.",
          "error"
        );
      });
  }

  // Détection textuelle (réponses 200 qui contiennent un message d'expiration)
  function isTokenExpiredText(payload) {
    if (!payload) return false;
    const txt = typeof payload === "string" ? payload : JSON.stringify(payload);
    return (
      txt.includes("Token d'accès invalide ou expiré") ||
      txt.includes("Invalid or expired token") ||
      txt.includes("access token has expired") ||
      txt.includes("access token is invalid")
    );
  }

  // 2. Intercepteur Global AJAX avec filtrage par URL
  $.ajaxSetup({
    complete: function (xhr, textStatus) {
      const currentHash = window.location.hash;
      const requestUrl = this.url ? this.url.toLowerCase() : "";

      // Cas d'erreur d'auth (mauvais login) qui peut renvoyer 400/401 avec invalid_grant
      const respText = xhr.responseText || "";
      if (
        (xhr.status === 400 || xhr.status === 401) &&
        (respText.includes("invalid_grant") ||
          respText.includes("invalid_request"))
      ) {
        return;
      }

      // 1. CONDITION DE SÉCURITÉ ABSOLUE :
      // Si on est sur le login ou qu'on appelle le script d'authentification (token),
      // on ignore TOTALEMENT l'intercepteur global.
      if (
        isLoginInProgress ||
        currentHash === "#login" ||
        requestUrl.includes("token")
      ) {
        return;
      }

      // 2. GESTION DE L'EXPIRATION (pour les autres pages uniquement)
      if (isTokenExpiredError(xhr)) {
        // Si c'est un appel automatique (global: false), on ne redirige pas pour ne pas gêner l'utilisateur
        if (this.global === false) {
          console.warn(
            "Session expirée en arrière-plan - redirection ignorée."
          );
          return;
        }
        handleTokenExpiredError();
      }
    },
  });

  function updateConnectedMenu() {
    // Supprimer totalement le mode "Invité" (si présent dans un vieux stockage).
    try {
      const storedUsername = String(
        localStorage.getItem("username") || ""
      ).trim();
      const u = storedUsername.toLowerCase();
      const isGuest = u === "invité" || u === "invite" || u === "invitee";
      if (isGuest) {
        localStorage.removeItem("access_token");
        localStorage.removeItem("username");
        localStorage.removeItem("first_name");
        localStorage.removeItem("last_name");
        localStorage.removeItem("image");
        localStorage.removeItem("role");
        localStorage.removeItem("is_admin");
      }
    } catch (e) {}

    const token = localStorage.getItem("access_token");
    const username = localStorage.getItem("username");
    if (token && username) {
      $("#auth-disconnected").hide();
      $("#auth-connected").show();
      const firstName = localStorage.getItem("first_name");
      const image = localStorage.getItem("image");
      const safeFirstName = (firstName || "").trim();
      const displayName =
        safeFirstName && safeFirstName.toLowerCase() !== "invité"
          ? safeFirstName
          : String(username);
      $("#connectedmenu h4").text(displayName);
      if (image) {
        $("#connectedmenu img").attr("src", image);
      } else {
        $("#connectedmenu img").attr("src", "svg/avatar-default.svg");
      }
      $("#connectedmenu").css("display", "flex");

      // Clic avatar -> modifier profil (connecté)
      $("#navbar-profile-avatar")
        .attr("title", "Cliquer pour modifier votre profil")
        .off("click")
        .on("click", function () {
          window.location.hash = "#ModifierProfil";
        });

      // Si connecté, vérifier les messages et les demandes
      checkUnreadMessages();
      checkUnreadRequests();

      // MOBILE MENU: Afficher uniquement "Se déconnecter"
      const mobileMenu = $("#mobileAuthMenu .bg-white");
      if (mobileMenu.length) {
        mobileMenu.html(`
          <button type="button" class="btn btn-sm btn-outline-danger w-100" id="mobileLogoutBtn">Se déconnecter</button>
        `);
        // Ajouter le handler logout
        $("#mobileLogoutBtn")
          .off("click")
          .on("click", function () {
            window.location.hash = "#disconnected";
            $("#mobileAuthMenu").collapse("hide");
          });
        // Toujours refermer le menu mobile après connexion
        $("#mobileAuthMenu").collapse("hide");
      }
    } else {
      $("#auth-connected").hide();
      $("#auth-disconnected").show();

      // Masquer complètement le menu profil si non connecté
      $("#connectedmenu").css("display", "none");
      // Cacher le badge si déconnecté
      $("#unreadConversationsBadge").hide();

      // Optionnel : afficher un état "Non connecté" ailleurs si besoin
      // $("#connectedmenu h4").text("Non connecté");

      // MOBILE MENU: Afficher "Se connecter" et "S'inscrire"
      const mobileMenu = $("#mobileAuthMenu .bg-white");
      if (mobileMenu.length) {
        mobileMenu.html(`
          <a href="#login" class="btn btn-sm btn-light w-100 mb-2">Se connecter</a>
          <a href="#register" class="btn btn-sm btn-light w-100">S'inscrire</a>
        `);
      }
    }
  }

  // Exposer la fonction globalement pour debug
  window.updateConnectedMenu = updateConnectedMenu;

  // Fonction pour vérifier les messages non lus régulièrement
  function checkUnreadMessages() {
    const username = localStorage.getItem("username");
    const access_token = localStorage.getItem("access_token");
    if (!username || !access_token) return;

    $.ajax({
      url: url + "/messagerie.php",
      method: "POST",
      data: { username, access_token },
      global: false,
      success: function (data) {
        if (isTokenExpiredText(data)) {
          handleTokenExpiredError();
          return;
        }
        if (typeof data === "string") {
          try {
            data = JSON.parse(data);
          } catch (e) {
            console.error("JSON invalide:", data);
            return;
          }
        }

        if (isTokenExpiredText(data)) {
          handleTokenExpiredError();
          return;
        }

        const conversations = data.conversations || [];
        let totalUnread = 0;
        conversations.forEach((c) => {
          const uc = Number(c.unreadCount || 0);
          if (uc > 0) totalUnread++; // On compte le nombre de conversations non lues
        });

        const $badge = $("#unreadConversationsBadge");
        if (!$badge.length) return;
        if (totalUnread > 0) {
          $badge.text(totalUnread).show();
        } else {
          $badge.hide();
        }
      },
      error: function (xhr, status, error) {
        console.warn("Erreur vérification messages:", error);

        // Vérifier si c'est une erreur de token expiré (même si la réponse est 200 côté serveur)
        if (isTokenExpiredError(xhr) || isTokenExpiredText(xhr.responseText)) {
          console.log(
            "Token expiré détecté dans checkUnreadMessages - déclenche handleTokenExpiredError"
          );
          handleTokenExpiredError();
        }
      },
    });
  }

  // Fonction pour vérifier les notifications liées aux demandes
  function checkUnreadRequests() {
    const access_token = localStorage.getItem("access_token");
    // Si pas de token, on sort immédiatement SANS faire l'appel AJAX
    if (
      !access_token ||
      access_token === "undefined" ||
      access_token === "null"
    ) {
      return;
    }

    $.ajax({
      url: url + "/getRequestCounts.php",
      method: "POST",
      data: { access_token },
      global: false,
      success: function (data) {
        if (typeof data === "string") {
          try {
            data = JSON.parse(data);
          } catch (e) {
            console.error("JSON invalide:", data);
            return;
          }
        }
        // Professeur
        const profPending = parseInt(data.professor_pending || 0, 10);
        const $profBadge = $("#profRequestsBadge");
        if ($profBadge.length) {
          if (profPending > 0) {
            $profBadge.text(profPending).show();
          } else {
            $profBadge.hide();
          }
        }

        // Professeur - créneaux non lus
        const profSlotsUnread = parseInt(data.professor_slots_unread || 0, 10);
        setSlotBadgeCount("profSlotsBadge", profSlotsUnread);

        // Professeur - créneaux acceptés par les élèves (ROUGE)
        const profStudentAccepted = parseInt(
          data.professor_student_accepted || 0,
          10
        );
        setSlotBadgeCount("profStudentAcceptedBadge", profStudentAccepted);

        // Étudiant
        const studentNotif = parseInt(data.student_notifications || 0, 10);
        const $studentBadge = $("#studentRequestsBadge");
        if ($studentBadge.length) {
          if (studentNotif > 0) {
            $studentBadge.text(studentNotif).show();
          } else {
            $studentBadge.hide();
          }
        }

        // Étudiant - créneaux non lus
        const studentSlotsUnread = parseInt(data.student_slots_unread || 0, 10);
        setSlotBadgeCount("studentSlotsBadge", studentSlotsUnread);
      },
      error: function (xhr, status, error) {
        console.warn("Erreur vérification demandes:", error);
        if (isTokenExpiredError(xhr)) {
          console.log(
            "Token expiré détecté dans checkUnreadRequests - arrêt des vérifications automatiques"
          );
        }
      },
    });
  }

  // Clear request notifications (mark as seen)
  function clearRequestNotifications() {
    const access_token = localStorage.getItem("access_token");
    if (!access_token) return;

    $.ajax({
      url: url + "/clearRequestNotifications.php",
      method: "POST",
      data: { access_token },
      success: function (data) {
        if (typeof data === "string") {
          try {
            data = JSON.parse(data);
          } catch (e) {
            return;
          }
        }
        // If success, hide both badges (just to be safe)
        if (data && data.success) {
          $("#studentRequestsBadge").hide();
          $("#profRequestsBadge").hide();
        }
      },
      error: function (xhr, status, error) {
        console.warn("Erreur clearRequestNotifications:", error);
      },
    });
  }

  function markProfessorAcceptedSlotsAsRead() {
    const access_token = localStorage.getItem("access_token");
    if (!access_token) return;

    $.ajax({
      url: url + "/negotiateTimeSlots.php",
      method: "POST",
      data: { access_token, action: "mark_accepted_slots_read" },
      success: function (data) {
        if (typeof data === "string") {
          try {
            data = JSON.parse(data);
          } catch (e) {
            return;
          }
        }
        if (data && data.success) {
          // Le badge rouge disparaîtra lors de la prochaine vérification
          checkUnreadRequests();
        }
      },
      error: function (xhr, status, error) {
        console.warn("Erreur markProfessorAcceptedSlotsAsRead:", error);
      },
    });
  }

  function setSlotBadgeCount(badgeId, count) {
    const badge = document.getElementById(badgeId);
    if (!badge) return;
    if (count > 0) {
      badge.style.display = "";
      badge.textContent = count > 9 ? "9+" : String(count);
    } else {
      badge.style.display = "none";
    }
  }

  function updateSlotBadgeFromDom(badgeId, containerSelector = "#my-content") {
    const container = document.querySelector(containerSelector) || document;
    const unread = container.querySelectorAll(".slot-unread-badge").length;
    setSlotBadgeCount(badgeId, unread);
  }

  // Fonctions utilitaires pour les modales

  /**
   * Attache la touche Entrée à un ensemble d'input pour déclencher un bouton
   * @param {string} inputSelector - Sélecteur jQuery pour les inputs (ex: "#login, #mdp1, #mdp2")
   * @param {string} buttonSelector - Sélecteur jQuery pour le bouton à déclencher (ex: "#inscription")
   */
  function attachEnterToButton(inputSelector, buttonSelector) {
    $(inputSelector).on("keypress", function (e) {
      if (e.which === 13) {
        e.preventDefault();
        $(buttonSelector).click();
      }
    });
  }
  function showConfirmModal(
    title,
    message,
    onConfirm,
    confirmText = "Confirmer",
    cancelText = "Annuler"
  ) {
    $("#confirmModalLabel").html(
      `<i class="fas fa-question-circle text-warning me-2"></i>${title}`
    );
    $("#confirmModalBody").html(message);
    $("#confirmModalConfirm")
      .text(confirmText)
      .off("click")
      .on("click", function () {
        $("#confirmModal").modal("hide");
        if (onConfirm) onConfirm();
      });
    $("#confirmModal").modal("show");
  }

  function showModal(title, message, type = "info") {
    const icons = {
      success: '<i class="fas fa-check-circle text-success me-2"></i>',
      error: '<i class="fas fa-exclamation-circle text-danger me-2"></i>',
      warning: '<i class="fas fa-exclamation-triangle text-warning me-2"></i>',
      info: '<i class="fas fa-info-circle text-info me-2"></i>',
    };

    const colors = {
      success: "border-success",
      error: "border-danger",
      warning: "border-warning",
      info: "border-info",
    };

    $("#universalModalLabel").html(`${icons[type]}${title}`);
    $("#universalModalBody").html(message);
    $("#universalModal .modal-content")
      .removeClass("border-success border-danger border-warning border-info")
      .addClass(colors[type]);

    const modal = $("#universalModal");

    // S'assurer que ce modal s'affiche au-dessus des autres modals
    modal.css("z-index", 1070);
    modal.on("shown.bs.modal", function () {
      // Ajuster le backdrop pour qu'il soit aussi au-dessus des autres modals
      $(".modal-backdrop").last().css("z-index", 1065);
    });

    modal.modal("show");

    // Attacher Entrée pour fermer cette modale
    modal.off("keypress").on("keypress", function (e) {
      if (e.which === 13) {
        e.preventDefault();
        modal.modal("hide");
      }
    });
  }

  // Alias pour compatibilité (ancien nom)
  function showInfoModal(title, message, type = "info") {
    // ULTRA-RADICAL: Block ANY "Session expirée" modal if login just failed
    if (title === "Session expirée" && recentLoginAttemptFailed) {
      recentLoginAttemptFailed = false;
      return;
    }

    showModal(title, message, type);
  }

  // Rendre accessibles aux templates injectés
  window.showModal = showModal;
  window.showInfoModal = showInfoModal;
  window.showInputModal = showInputModal;
  window.route = route;

  // Debug helpers: email test + view SMTP logs (requires access_token in localStorage)
  function debugSendTestEmail() {
    try {
      var accessToken = (localStorage.getItem("access_token") || "").trim();
      if (!accessToken) {
        showInfoModal(
          "Debug",
          "Aucun access_token trouvé. Connectez-vous d'abord.",
          "warning"
        );
        return;
      }
      $.ajax({
        url: url + "/testEmail.php",
        method: "POST",
        dataType: "json",
        data: { access_token: accessToken },
        success: function (r) {
          try {
            if (typeof r === "string") r = JSON.parse(r);
          } catch {}
          console.log("TestEmail result:", r);
          if (r && r.success) {
            showInfoModal(
              "Email",
              "Email de test envoyé à " + (r.to || ""),
              "success"
            );
          } else {
            showInfoModal(
              "Email",
              r && r.error ? r.error : "Échec envoi email",
              "error"
            );
          }
        },
        error: function (xhr) {
          var msg = "Erreur de connexion";
          try {
            var j = JSON.parse(xhr.responseText);
            if (j && j.error) msg = j.error;
          } catch {}
          showInfoModal("Email", msg, "error");
        },
      });
    } catch (e) {
      console.warn("debugSendTestEmail error", e);
      showInfoModal("Email", "Exception: " + e.message, "error");
    }
  }

  function debugShowEmailLog() {
    try {
      var accessToken = (localStorage.getItem("access_token") || "").trim();
      if (!accessToken) {
        showInfoModal(
          "Debug",
          "Aucun access_token trouvé. Connectez-vous d'abord.",
          "warning"
        );
        return;
      }
      $.ajax({
        url: url + "/debug_email_log.php",
        method: "GET",
        dataType: "json",
        data: { access_token: accessToken },
        success: function (r) {
          try {
            if (typeof r === "string") r = JSON.parse(r);
          } catch {}
          console.log("Email debug log:", r);
          var body = "";
          if (r && r.exists) {
            var lines = Array.isArray(r.lines) ? r.lines : [];
            body =
              '<pre style="max-height:60vh;overflow:auto;white-space:pre-wrap;">' +
              lines
                .map(function (l) {
                  return String(l).replace(/[<>]/g, function (c) {
                    return c === "<" ? "&lt;" : "&gt;";
                  });
                })
                .join("\n") +
              "</pre>";
          } else {
            body = "<p>Aucun log email-debug disponible.</p>";
          }
          showModal("SMTP Debug", body, "info");
        },
        error: function (xhr) {
          var msg = "Erreur de connexion";
          try {
            var j = JSON.parse(xhr.responseText);
            if (j && j.error) msg = j.error;
          } catch {}
          showInfoModal("SMTP Debug", msg, "error");
        },
      });
    } catch (e) {
      console.warn("debugShowEmailLog error", e);
      showInfoModal("SMTP Debug", "Exception: " + e.message, "error");
    }
  }

  window.debugSendTestEmail = debugSendTestEmail;
  window.debugShowEmailLog = debugShowEmailLog;

  // Stripe Payment Element rendering and secure server confirmation (capture_method=manual = escrow)
  function renderStripePaymentForm(containerSelector, orderMeta) {
    var accessToken = (localStorage.getItem("access_token") || "").trim();
    if (!accessToken || accessToken === "undefined" || accessToken === "null") {
      handleTokenExpiredError();
      return;
    }

    if (typeof Stripe === "undefined") {
      showInfoModal("Paiement", "Le module Stripe n'est pas chargé.", "error");
      return;
    }

    var container = document.querySelector(containerSelector);
    if (!container) return;
    container.innerHTML = '<div style="text-align:center; padding: 20px; color: #fff; opacity: 0.8;">Chargement du formulaire de paiement...</div>';

    // Étape 1 : créer le PaymentIntent côté serveur
    fetch(url + "/create_payment_intent.php", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        professor_username: orderMeta.professor_username || "",
        prof_course_id: orderMeta.prof_course_id || "",
        access_token: accessToken,
      }),
    })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (!data.success) {
          container.innerHTML = '<div style="color:#ffdddd; padding:10px;">' + (data.error || "Erreur lors de l'initialisation du paiement.") + '</div>';
          return;
        }

        var stripe       = Stripe(data.publishable_key);
        var clientSecret = data.client_secret;

        var elements = stripe.elements({ clientSecret: clientSecret, appearance: { theme: "night" } });
        var paymentElement = elements.create("payment");

        container.innerHTML = '<form id="stripe-payment-form" style="margin-top:10px;">'
          + '<div id="stripe-payment-element"></div>'
          + '<div id="stripe-error-message" style="color:#ffdddd; margin-top:10px; font-size:13px;"></div>'
          + '<button id="stripe-submit-btn" type="submit" style="margin-top:16px; width:100%; padding:12px; background:#5469d4; color:#fff; border:none; border-radius:6px; font-size:16px; cursor:pointer;">Payer ' + (window.PAYMENT_AMOUNT_EURO || "") + '€</button>'
          + '</form>';

        paymentElement.mount("#stripe-payment-element");

        document.getElementById("stripe-payment-form").addEventListener("submit", function (e) {
          e.preventDefault();

          // Vérifier CGV
          var cgvEl = document.getElementById("acceptCGV");
          var errEl = document.getElementById("acceptCGVError");
          if (cgvEl && !cgvEl.checked) {
            if (errEl) errEl.style.display = "block";
            return;
          }
          if (errEl) errEl.style.display = "none";

          var btn = document.getElementById("stripe-submit-btn");
          if (btn) { btn.disabled = true; btn.textContent = "Traitement..."; }

          // Étape 2 : confirmer le paiement côté client (Stripe.js)
          stripe.confirmPayment({
            elements: elements,
            redirect: "if_required",
          })
          .then(function (result) {
            if (result.error) {
              var errMsg = document.getElementById("stripe-error-message");
              if (errMsg) errMsg.textContent = result.error.message;
              if (btn) { btn.disabled = false; btn.textContent = "Payer " + (window.PAYMENT_AMOUNT_EURO || "") + "€"; }
              return;
            }

            var intentId = result.paymentIntent && result.paymentIntent.id;
            if (!intentId) {
              showInfoModal("Paiement", "Erreur : identifiant Stripe manquant.", "error");
              return;
            }

            // Étape 3 : confirmer côté serveur (held + code de validation)
            return fetch(url + "/stripe_confirm_payment.php", {
              method: "POST",
              headers: {
                "Content-Type": "application/x-www-form-urlencoded",
              },
              body: new URLSearchParams({
                payment_intent_id: intentId,
                course_datetime: orderMeta.course_datetime || "",
                demande_id: orderMeta.demande_id || "",
                access_token: accessToken,
              }),
            })
            .then(function (r) { return r.json(); })
            .then(function (c) {
              if (c && c.success) {
                showInfoModal("Paiement", "Paiement réussi. Vous retrouvez le professeur dans Mes contacts.", "success");
                if (orderMeta && orderMeta.navigateToMessages) {
                  window.location.hash = "#MesContacts";
                  route();
                }
              } else {
                showInfoModal("Paiement", (c && c.error) || "Paiement confirmé mais erreur serveur.", "warning");
              }
            });
          })
          .catch(function (err) {
            console.error("Erreur Stripe:", err);
            showInfoModal("Paiement", (err && err.message) || "Erreur pendant le paiement.", "error");
          });
        });
      })
      .catch(function (err) {
        container.innerHTML = '<div style="color:#ffdddd; padding:10px;">Erreur de connexion au serveur de paiement.</div>';
        console.error("create_payment_intent error:", err);
      });
  }

  function showInputModal(
    title,
    message,
    onConfirm,
    placeholder = "Tapez votre message ici...",
    defaultValue = ""
  ) {
    console.log("showInputModal called with title:", title);
    $("#inputModalLabel").html(
      `<i class="fas fa-comment text-primary me-2"></i>${title}`
    );
    $("#inputModalBody").html(message);
    $("#inputModalTextarea")
      .val((defaultValue || "").toString())
      .attr("placeholder", placeholder);

    // Attacher la touche Entrée à l'input pour soumettre
    $("#inputModalTextarea")
      .off("keypress")
      .on("keypress", function (e) {
        if (e.which === 13) {
          e.preventDefault();
          $("#inputModalConfirm").click();
        }
      });

    $("#inputModalConfirm")
      .off("click")
      .on("click", function () {
        const inputValue = $("#inputModalTextarea").val().trim();
        console.log(
          "Modal confirm clicked. Input value:",
          inputValue,
          "Length:",
          inputValue.length
        );
        if (inputValue) {
          $("#inputModal").modal("hide");
          if (onConfirm) {
            console.log("Calling onConfirm with value:", inputValue);
            onConfirm(inputValue);
          }
        } else {
          console.log("Input is empty, showing error");
          showInfoModal("Erreur", "Le message ne peut pas être vide.", "error");
        }
      });
    $("#inputModal").modal("show");
  }

  // Demande le code de vérification à 6 chiffres et laisse le pop-up ouvert
  // tant que le code est faux, dans la limite de MAX_VERIFICATION_ATTEMPTS essais.
  // On ne dévoile pas le nombre d'essais restants à l'utilisateur.
  function promptRegistrationVerification(
    login,
    email,
    prénom,
    mdp1,
    attemptsLeft,
    showError,
    originalLogin
  ) {
    if (typeof attemptsLeft !== "number") attemptsLeft = 5;

    let message = `<p>Un code de 6 chiffres a été envoyé à <strong>${email}</strong>. Entrez-le ci-dessous :</p>`;
    if (showError) {
      message =
        `<p class="text-danger mb-2">Code incorrect, veuillez réessayer.</p>` +
        message;
    }

    showInputModal(
      "Code de vérification",
      message,
      function (code) {
        code = (code || "").trim();
        if (code.length === 0) {
          // Code vide : on ne consomme pas d'essai, on ré-affiche simplement
          promptRegistrationVerification(
            login,
            email,
            prénom,
            mdp1,
            attemptsLeft,
            false,
            originalLogin
          );
          return;
        }

        $.post(
          url + "/register.php",
          {
            login: login,
            verification_code: code,
          },
          function (res) {
            try {
              if (typeof res === "string") res = JSON.parse(res);
            } catch (e) {}

            if (res && res.success) {
              // Login final renvoyé par le serveur (suffixé si l'identifiant
              // demandé était déjà pris). On connecte et on affiche CE login.
              const finalLogin = res && res.login ? res.login : login;
              let welcome = `Bienvenue ${prénom} ! ${res.success}`;
              if (
                originalLogin &&
                originalLogin.toLowerCase() !== finalLogin.toLowerCase()
              ) {
                welcome += `<br><br><span class="text-warning">L'identifiant « <strong>${originalLogin}</strong> » est déjà pris : votre identifiant sera donc « <strong>${finalLogin}</strong> ».</span>`;
              }
              localStorage.setItem("showWelcomeCréation", "1");
              localStorage.setItem("WelcomeCréation", welcome);
              Connexion(finalLogin, mdp1);
              return;
            }

            // Le serveur a invalidé le code (trop de tentatives) : on arrête
            // de ré-afficher le pop-up, l'utilisateur doit recommencer.
            if (res && res.too_many_attempts) {
              const msg =
                (res && res.error) ||
                "Trop de tentatives. Veuillez recommencer votre inscription.";
              showInfoModal("Vérification échouée", msg, "error");
              return;
            }

            const remaining = attemptsLeft - 1;
            if (remaining > 0) {
              // Code faux : on garde le pop-up ouvert pour un nouvel essai
              promptRegistrationVerification(
                login,
                email,
                prénom,
                mdp1,
                remaining,
                true,
                originalLogin
              );
            } else {
              const msg = (res && res.error) || "Code invalide ou expiré";
              showInfoModal("Vérification échouée", msg, "error");
            }
          }
        );
      },
      "Entrez le code"
    );
  }

  function Connexion($username, $password) {
    // On bloque le bouton pour éviter les envois multiples
    const $btn = $("#connexion");
    $btn.prop("disabled", true).text("Connexion...");

    isLoginInProgress = true;
    // IMPORTANT: Set the flag BEFORE making the request
    recentLoginAttemptFailed = true;

    // IMPORTANT: Set the flag BEFORE making the request, not just in .fail()
    // This ensures it blocks handleTokenExpiredError even if it's called before .fail() completes
    recentLoginAttemptFailed = true;

    oAuthConnect($username, $password)
      .done(function (data) {
        // CRITICAL: Check if the response contains an error (server returns 200 with error body)
        if (data && data.error) {
          // Treat as failure and show error message
          const errorMsg =
            data.error_description ||
            extractLoginError(
              { responseJSON: data },
              "Identifiant ou mot de passe incorrect."
            );

          if (data.error.toLowerCase() === "invalid_grant") {
            showGranularLoginError($username, errorMsg);
          } else {
            showInfoModal("Erreur de connexion", errorMsg, "error");
          }
          // Don't continue with normal login flow
          recentLoginAttemptFailed = true;
          window.location.hash = "#login";
          clearSessionData();
          updateConnectedMenu();
          return;
        }

        // LOGIN RÉUSSI
        localStorage.setItem("access_token", data.access_token);
        localStorage.setItem("role", data.role);
        localStorage.setItem("username", data.username.toLowerCase());
        localStorage.setItem("first_name", data.first_name);
        localStorage.setItem("image", data.image);

        updateConnectedMenu();

        // On ne redirige que maintenant
        navigateToDefault();
      })
      .fail(function (xhr) {
        // LOGIN ÉCHOUÉ (Mauvais mot de passe ou autre)
        $btn.prop("disabled", false).text("Connexion");
        const errorMsg = extractLoginError(
          xhr,
          "Identifiant ou mot de passe incorrect."
        );
        // Flag that login just failed (prevent false "Session expirée" modal)
        recentLoginAttemptFailed = true;
        if (isInvalidGrant(xhr)) {
          showGranularLoginError($username, errorMsg);
        } else {
          showInfoModal("Erreur de connexion", errorMsg, "error");
        }
        window.location.hash = "#login";
        clearSessionData();
        updateConnectedMenu();
      })
      .always(function () {
        isLoginInProgress = false;
      });
  }

  function afficherMessageCréationdeCompte() {
    const flag = localStorage.getItem("showWelcomeCréation");
    if (!flag) return;

    const message = localStorage.getItem("WelcomeCréation") || "Bienvenue !";
    localStorage.removeItem("showWelcomeCréation");
    localStorage.removeItem("WelcomeCréation");

    showModal("Succès", message, "success");

    // Si l'identifiant a été modifié (déjà pris), NE PAS auto-fermer : l'utilisateur
    // doit avoir le temps de lire et retenir son nouvel identifiant. Il ferme avec OK.
    const usernameChanged = message.includes("déjà pris");
    if (!usernameChanged) {
      // Sinon, auto-fermeture après un délai un peu plus long qu'avant.
      setTimeout(() => {
        try {
          $("#universalModal").modal("hide");
        } catch (e) {
          console.debug("hide modal failed", e);
        }
      }, 4500);
    }
  }

  // Robust navigation to the default route (empty hash).
  // Some embedded WebViews (Android/Cordova) do not reliably emit the
  // `hashchange` event when the hash becomes the empty string. This helper
  // sets the hash, attempts to dispatch a hashchange event (with fallbacks),
  // and always calls `route()` as a final guarantee.
  function navigateToDefault() {
    try {
      var oldURL = window.location.href;
      // Set empty hash
      window.location.hash = "";
      var newURL = window.location.href;

      // Try the modern HashChangeEvent constructor first
      try {
        window.dispatchEvent(
          new HashChangeEvent("hashchange", { oldURL: oldURL, newURL: newURL })
        );
        console.debug("navigateToDefault: dispatched HashChangeEvent", {
          oldURL,
          newURL,
        });
      } catch (e) {
        // Fallback for older environments
        try {
          var evt = document.createEvent("Event");
          evt.initEvent("hashchange", true, true);
          window.dispatchEvent(evt);
          console.debug(
            "navigateToDefault: dispatched fallback hashchange event"
          );
        } catch (e2) {
          // If even that fails, ignore and fall back to calling route()
          console.debug(
            "hashchange dispatch not supported, falling back to route()"
          );
        }
      }
    } catch (e) {
      console.debug("navigateToDefault error", e);
    }
    // Always ensure the router runs
    try {
      route();
      console.debug("navigateToDefault: route() called");
    } catch (e) {
      console.debug("route() failed in navigateToDefault", e);
    }
    // Safety fallback: if after a short delay we're still showing the login
    // form (some WebViews don't allow route() to change the content), do a
    // hard navigation to the app root which reloads the page and applies the
    // default route. This is last-resort because it reloads the app.
    setTimeout(function () {
      try {
        var stillLoginVisible = !!document.getElementById("username_input");
        var hash = window.location.hash || "";
        if (stillLoginVisible || hash.startsWith("#login")) {
          console.debug(
            "navigateToDefault: fallback to full reload because routing didn't update",
            { stillLoginVisible, hash }
          );
          // Reload to same path with empty hash
          window.location.href = window.location.pathname + "#";
        }
      } catch (e) {
        console.debug("navigateToDefault fallback check failed", e);
      }
    }, 700);
  }

  function route() {
    // Forcer le type MIME text/html pour tous les templates
    $.ajaxSetup({
      beforeSend: function (xhr, settings) {
        if (settings.url.endsWith(".tpl.html")) {
          xhr.overrideMimeType("text/html;charset=utf-8");
        }
      },
    });

    var hash = window.location.hash;

    switch (hash) {
      case "#login":
        $.get(
          "template/login.tpl.html",
          function (template) {
            $("#my-content").html(template);

            // Attacher Entrée aux champs d'input pour soumettre la connexion
            attachEnterToButton(
              "#username_input, #email_input, #password_input",
              "#connexion"
            );

            $("#connexion").on("click", function () {
              const username = (typeof window.getLoginValue === "function")
                ? window.getLoginValue()
                : $("#username_input").val().trim();
              const password = $("#password_input").val().trim();

              // Purge totale avant tentative
              clearSessionData();
              updateConnectedMenu();

              // Validation côté client
              if (!username || !password) {
                showInfoModal(
                  "Connexion",
                  "Merci de saisir votre identifiant et votre mot de passe.",
                  "warning"
                );
                return;
              }

              const $btn = $("#connexion");
              $btn.prop("disabled", true).text("Connexion...");
              isLoginInProgress = true;
              recentLoginAttemptFailed = true;

              // Si l'entrée ressemble à un email, résoudre d'abord en username
              function doLogin(resolvedUsername) {
                oAuthConnect(resolvedUsername, password)
                .done(function (data) {
                  // CRITICAL: Check if the response contains an error (server returns 200 with error body)
                  if (data && data.error) {
                    // Treat as failure and show error message
                    const errorMsg =
                      data.error_description ||
                      extractLoginError(
                        { responseJSON: data },
                        "Erreur de connexion inconnue"
                      );

                    // Réactiver le bouton immédiatement
                    $btn.prop("disabled", false).text("Connexion");

                    if (data.error.toLowerCase() === "invalid_grant") {
                      showGranularLoginError(username, errorMsg);
                    } else {
                      showInfoModal("Erreur de connexion", errorMsg, "error");
                    }
                    // Don't continue with normal login flow
                    recentLoginAttemptFailed = true;
                    window.location.hash = "#login";
                    clearSessionData();
                    updateConnectedMenu();
                    return;
                  }

                  // LOGIN RÉUSSI
                  localStorage.setItem("access_token", data.access_token);
                  localStorage.setItem("role", data.role);
                  localStorage.setItem("username", data.username);
                  localStorage.setItem("first_name", data.first_name);
                  localStorage.setItem("last_name", data.last_name);
                  localStorage.setItem("email", data.email);
                  localStorage.setItem("image", data.image);
                  if (typeof data.is_admin !== "undefined") {
                    localStorage.setItem(
                      "is_admin",
                      data.is_admin ? "true" : "false"
                    );
                  }

                  updateConnectedMenu();

                  // Préparer le message de bienvenue (mais ne pas l’afficher ici)
                  const firstName =
                    data.first_name || data.username || "Utilisateur";
                  localStorage.setItem("showWelcomeCréation", "1");
                  localStorage.setItem(
                    "WelcomeCréation",
                    `Bienvenue, ${firstName}`
                  );

                  // Aller immédiatement à la page d’accueil
                  navigateToDefault();
                })
                .fail(function (xhr, status, error) {
                  $btn.prop("disabled", false).text("Connexion");
                  const errorMsg = extractLoginError(
                    xhr,
                    "Erreur de connexion inconnue"
                  );

                  // Flag that login just failed (prevent false "Session expirée" modal)
                  recentLoginAttemptFailed = true;
                  if (isInvalidGrant(xhr)) {
                    showGranularLoginError(username, errorMsg);
                  } else {
                    showInfoModal("Erreur de connexion", errorMsg, "error");
                  }
                  // Rester sur la page login explicitement
                  window.location.hash = "#login";
                  clearSessionData();
                  updateConnectedMenu();
                })
                .always(function () {
                  isLoginInProgress = false;
                });
              } // fin doLogin

              if (username.includes("@")) {
                $.ajax({
                  url: url + "/getUsernameByEmail.php",
                  method: "POST",
                  dataType: "json",
                  data: { email: username },
                  global: false,
                  timeout: 8000,
                })
                  .done(function (res) {
                    if (res && res.success && res.username) {
                      doLogin(res.username);
                    } else {
                      $btn.prop("disabled", false).text("Connexion");
                      isLoginInProgress = false;
                      recentLoginAttemptFailed = false;
                      showInfoModal(
                        "Erreur de connexion",
                        "Aucun compte associé à cette adresse email.",
                        "error"
                      );
                    }
                  })
                  .fail(function () {
                    $btn.prop("disabled", false).text("Connexion");
                    isLoginInProgress = false;
                    recentLoginAttemptFailed = false;
                    showInfoModal(
                      "Erreur de connexion",
                      "Impossible de vérifier l'email. Réessayez.",
                      "error"
                    );
                  });
              } else {
                doLogin(username);
              }
            });
          },
          "html"
        );
        break;
      case "#forgotPassword":
        $.get(
          "template/forgotPassword.tpl.html",
          function (template) {
            $("#my-content").html(template);

            // Send reset code
            $("#send_reset_code").on("click", function () {
              const username = $("#reset_username").val().trim();
              const email = $("#reset_email").val().trim();

              // Validation : identifiant ET email sont obligatoires
              if (!username && !email) {
                showInfoModal(
                  "Champs requis",
                  "Veuillez saisir votre identifiant et votre adresse email.",
                  "warning"
                );
                return;
              }
              if (!username) {
                showInfoModal(
                  "Identifiant manquant",
                  "Veuillez saisir votre identifiant.",
                  "warning"
                );
                return;
              }
              if (!email) {
                showInfoModal(
                  "Email manquant",
                  "Veuillez saisir votre adresse email.",
                  "warning"
                );
                return;
              }
              if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                showInfoModal(
                  "Email invalide",
                  "L'adresse email saisie n'est pas valide.",
                  "warning"
                );
                return;
              }

              const $btn = $("#send_reset_code");
              $btn.prop("disabled", true).text("Envoi...");

              $.ajax({
                url: url + "/forgotPassword.php",
                method: "POST",
                dataType: "json",
                data: { username: username, email: email },
                global: false,
              })
                .done(function (data) {
                  if (data && data.success) {
                    $("#reset_email_display").text(email);
                    $("#verification-reset-block").show();
                    $btn.prop("disabled", true).text("Code envoyé");
                    showInfoModal(
                      "Code envoyé",
                      "Un code de réinitialisation à 6 chiffres a été envoyé à " +
                        email +
                        ". Il est valable 15 minutes.",
                      "success"
                    );
                  } else {
                    $btn.prop("disabled", false).text("Envoyer le code");
                    showInfoModal(
                      "Erreur",
                      (data && data.error) || "Impossible d'envoyer le code.",
                      "error"
                    );
                  }
                })
                .fail(function (xhr) {
                  $btn.prop("disabled", false).text("Envoyer le code");
                  let title = "Erreur";
                  let msg = "Impossible d'envoyer le code. Réessayez plus tard.";
                  try {
                    const resp =
                      xhr.responseJSON || JSON.parse(xhr.responseText || "{}");
                    if (resp && resp.error) msg = resp.error;
                  } catch (e) {}

                  if (xhr.status === 404) {
                    title = "Compte introuvable";
                    msg =
                      "Aucun compte ne correspond à cet identifiant et cette adresse email. Vérifiez que les deux informations sont correctes.";
                  } else if (xhr.status === 400) {
                    title = "Champs requis";
                  } else if (xhr.status === 0) {
                    title = "Connexion impossible";
                    msg =
                      "Impossible de contacter le serveur. Vérifiez votre connexion internet.";
                  }
                  showInfoModal(title, msg, "error");
                });
            });

            // Verify reset code and set new password
            $("#verify_reset_btn").on("click", function () {
              const username = $("#reset_username").val().trim();
              const resetCode = $("#reset_code_input").val().trim();
              const newPassword = $("#new_password_input").val();
              const confirmPassword = $("#confirm_password_input").val();

              if (!resetCode || !newPassword || !confirmPassword) {
                showInfoModal(
                  "Erreur",
                  "Veuillez remplir tous les champs.",
                  "error"
                );
                return;
              }

              if (newPassword !== confirmPassword) {
                showInfoModal(
                  "Erreur",
                  "Les mots de passe ne correspondent pas.",
                  "error"
                );
                return;
              }

              if (newPassword.length < 8) {
                showInfoModal(
                  "Erreur",
                  "Le mot de passe doit contenir au moins 8 caractères.",
                  "error"
                );
                return;
              }

              $.post(
                url + "/resetPassword.php",
                {
                  username: username,
                  reset_code: resetCode,
                  new_password: newPassword,
                },
                function (data) {
                  try {
                    if (typeof data === "string") data = JSON.parse(data);
                    if (data && data.success) {
                      showInfoModal(
                        "Succès",
                        "Votre mot de passe a été réinitialisé. Redirection vers la connexion...",
                        "success"
                      );
                      setTimeout(function () {
                        window.location.hash = "#login";
                        route();
                      }, 2000);
                    } else {
                      showInfoModal(
                        "Erreur",
                        data.error ||
                          "Impossible de réinitialiser le mot de passe.",
                        "error"
                      );
                    }
                  } catch (e) {
                    showInfoModal("Erreur", "Erreur serveur.", "error");
                  }
                }
              );
            });

            // Cancel reset
            $("#cancel_reset_btn").on("click", function () {
              window.location.hash = "#login";
              route();
            });
          },
          "html"
        );
        break;
      case "#register":
        $.get(
          "template/register.tpl.html",
          function (template) {
            // Injecte le contenu HTML dans la page
            $("#my-content").html(template);
          },
          "html"
        );
        break;
      case "#sregister":
        $("#spinner-overlay").show();
        $.get(
          "template/sregister.tpl.html?v=20260703b",
          function (template) {
            $("#my-content").html(template);

            // Attacher Entrée aux champs d'input pour soumettre le formulaire
            attachEnterToButton(
              "#login, #mdp1, #mdp2, #prénom, #nom, #email, #phone, #location",
              "#inscription"
            );

            $("#inscription").on("click", function () {
              let login = $("#login").val();
              let mdp1 = $("#mdp1").val();
              let mdp2 = $("#mdp2").val();
              let prénom = $("#prénom").val();
              let nom = $("#nom").val();
              let email = $("#email").val();
              let phone = $("#phone").val();
              let role = "student";
              let location = ($("#location").val() || "").trim();

              // Validate password length
              if (mdp1.length < 8) {
                showModal(
                  "Erreur",
                  "Le mot de passe doit contenir au minimum 8 caractères.",
                  "error"
                );
                return;
              }

              $.post(
                url + "/register.php",
                {
                  login: login,
                  mdp1: mdp1,
                  mdp2: mdp2,
                  prénom: prénom,
                  nom: nom,
                  email: email,
                  phone: phone,
                  location: location,
                  role: role,
                },
                function (data) {
                  try {
                    if (typeof data === "string") {
                      data = JSON.parse(data);
                    }
                  } catch (e) {
                    console.error("JSON parse error:", e, "data:", data);
                    showModal("Erreur", "Erreur serveur", "error");
                    return;
                  }
                  console.log(data);
                  if (data.error) {
                    showModal("Erreur", data.error, "error");
                  } else if (data.verification_sent) {
                    console.log(
                      "register: verification_sent received for",
                      email
                    );
                    promptRegistrationVerification(
                      data.login || login,
                      email,
                      prénom,
                      mdp1,
                      undefined,
                      false,
                      login
                    );
                  } else if (data.success) {
                    const finalLogin = data.login || login;
                    let welcome = `Bienvenue ${prénom} ! ${data.success}`;
                    if (login && login.toLowerCase() !== finalLogin.toLowerCase()) {
                      welcome += `<br><br><span class="text-warning">L'identifiant « <strong>${login}</strong> » est déjà pris : votre identifiant sera donc « <strong>${finalLogin}</strong> ».</span>`;
                    }
                    localStorage.setItem("showWelcomeCréation", "1");
                    localStorage.setItem("WelcomeCréation", welcome);
                    Connexion(finalLogin, mdp1);
                  } else {
                    console.warn("Réponse inattendue :", data);
                  }

                  // Masquer le spinner quelle que soit la réponse
                  $("#spinner-overlay").hide();
                }
              );
            });
          },
          "html"
        );
        break;
      case "#pregister":
        $("#spinner-overlay").show();
        $.get(
          "template/pregister.tpl.html",
          function (template) {
            // Injecte le contenu HTML dans la page
            $("#my-content").html(template);

            // Attacher Entrée aux champs d'input pour soumettre le formulaire
            attachEnterToButton(
              "#mdp1, #mdp2, #prénom, #nom, #email, #phone, #location",
              "#inscription"
            );

            // Par défaut, préfixer la localisation des professeurs avec "Palaiseau/"
            try {
              var locInput = $("#location");
              if (locInput.length && !locInput.val()) {
                locInput.val("Palaiseau/");
              }
              // Optionnel: si l'utilisateur saisit manuellement sans préfixe
              locInput.on("blur", function () {
                var v = (locInput.val() || "").trim();
                if (v && !/^Palaiseau\//i.test(v)) {
                  locInput.val("Palaiseau/" + v);
                }
              });
            } catch (e) {}

            // Une fois le HTML injecté, on peut attacher les événements
            $("#inscription").on("click", function () {
              // Déclaration des variables locales
              let prénom = $("#prénom").val();
              let login = prénom.toLowerCase().trim(); // Username = prénom en minuscules
              let mdp1 = $("#mdp1").val();
              let mdp2 = $("#mdp2").val();
              let nom = $("#nom").val();
              let email = $("#email").val();
              let phone = $("#phone").val();
              let role = "professor";
              let location = ($("#location").val() || "").trim();
              if (location && !/^Palaiseau\//i.test(location)) {
                location = "Palaiseau/" + location;
              }

              // Validate password length
              if (mdp1.length < 8) {
                showModal(
                  "Erreur",
                  "Le mot de passe doit contenir au minimum 8 caractères.",
                  "error"
                );
                return;
              }

              // Pré-vérifier que l'email figure bien dans la liste autorisée
              $.post(
                url + "/checkProfessorEmail.php",
                { email: email },
                function (checkRes) {
                  try {
                    if (typeof checkRes === "string")
                      checkRes = JSON.parse(checkRes);
                  } catch (e) {}
                  if (checkRes && checkRes.allowed !== true) {
                    showModal(
                      "Erreur",
                      "Adresse email non autorisée pour l'inscription professeur. Veuillez utiliser une adresse reconnue par l'École Polytechnique.",
                      "error"
                    );
                    return;
                  }

                  $.post(
                    url + "/register.php",
                    {
                      login: login,
                      mdp1: mdp1,
                      mdp2: mdp2,
                      prénom: prénom,
                      nom: nom,
                      email: email,
                      phone: phone,
                      location: location,
                      role: role,
                    },
                    function (data) {
                      try {
                        if (typeof data === "string") data = JSON.parse(data);
                      } catch (e) {
                        console.error("JSON parse error:", e);
                        showModal("Erreur", "Erreur serveur", "error");
                        $("#spinner-overlay").hide();
                        return;
                      }
                      console.log(data);
                      if (data.error) {
                        showModal("Erreur", data.error, "error"); // petit délai pour garantir l’injection
                      } else if (data.verification_sent) {
                        promptRegistrationVerification(
                          data.login || login,
                          email,
                          prénom,
                          mdp1,
                          undefined,
                          false,
                          login
                        );
                      } else if (data.success) {
                        const finalLogin = data.login || login;
                        let welcome = `Bienvenue ${prénom} ! ${data.success}`;
                        if (
                          login &&
                          login.toLowerCase() !== finalLogin.toLowerCase()
                        ) {
                          welcome += `<br><br><span class="text-warning">L'identifiant « <strong>${login}</strong> » est déjà pris : votre identifiant sera donc « <strong>${finalLogin}</strong> ».</span>`;
                        }
                        localStorage.setItem("showWelcomeCréation", "1");
                        localStorage.setItem("WelcomeCréation", welcome);
                        Connexion(finalLogin, mdp1);
                      } else {
                        console.warn("Réponse inattendue :", data);
                      }

                      // Masquer le spinner quelle que soit la réponse
                      $("#spinner-overlay").hide();
                    }
                  );
                }
              );
            });
          },
          "html"
        );
        break;
      case "#photo":
        $.get(
          "template/photo.tpl.html",
          function (template) {
            $.post(url + "/galerie.php", function (data) {
              var content = Mustache.render(template, data);
              $("#my-content").html(content);
            });
          },
          "html"
        );
        break;
      case "#AdminTasks":
        $.get(
          "template/AdminTasks.tpl.html",
          function (template) {
            $("#my-content").html(template);
          },
          "html"
        );
        break;
      case "#AdminVisitStats":
        $.get(
          "template/AdminVisitStats.tpl.html",
          function (template) {
            $("#my-content").html(template);
          },
          "html"
        );
        break;
      case "#upload":
        $.get(
          "template/upload.tpl.html",
          function (template) {
            $("#my-content").html(template);
          },
          "html"
        );
        break;
      case "#OffresDeCours":
        console.log("🚀 DEBUT OffresDeCours - URL API:", url);
        $.get(
          "template/OffresDeCours.tpl.html",
          function (template) {
            console.log("📄 Template OffresDeCours chargé OK");
            $.post(url + "/offresCours.php", function (data) {
              console.log("📊 Données reçues de l'API:", data);
              // Preprocess profs to add sanitized_username
              if (Array.isArray(data.prof)) {
                data.prof.forEach(function (prof) {
                  prof.sanitized_username = (prof.username || "")
                    .replace(/\s+/g, "_")
                    .replace(/[^a-zA-Z0-9_\-]/g, "");
                });
              }
              var content = Mustache.render(template, data);
              $("#my-content").html(content);
              addAccordionFilter();
              addMatieresFilter();
              addFormatFilter();
              $("#sortPriceAsc").on("click", function () {
                sortByPrice("asc");
              });
              $("#sortPriceDesc").on("click", function () {
                sortByPrice("desc");
              });

              // Afficher les boutons de demande pour les étudiants
              const userRole = localStorage.getItem("role");
              console.debug("Current role:", userRole);
              if (userRole === "student") {
                console.debug("Showing demand buttons for student");
                const buttons = $('[id^="demande-btn-"]');
                console.debug("Found buttons:", buttons.length);
                buttons.show();
                // Ajouter les event listeners pour les boutons de demande
                addOffreEventListeners();
              } else {
                console.debug("Not showing demand buttons - not a student");
              }

              // Debug: log clicks on accordion buttons (non-intrusive)
              try {
                var _dbgAccordionBtns =
                  document.querySelectorAll(".accordion-button");
                _dbgAccordionBtns.forEach(function (btn) {
                  btn.addEventListener("click", function (ev) {
                    console.debug(
                      "Accordion click:",
                      ev.currentTarget.getAttribute("data-bs-target")
                    );
                  });
                });
              } catch (e) {}
            });
          },
          "html"
        ).fail(function (xhr, status, error) {
          console.error(
            "❌ Erreur requête OffresDeCours:",
            error,
            xhr.responseText
          );
        });
        break;
      case "#detailsProf":
        $.get(
          "template/detailsProf.tpl.html",
          function (template) {
            let prof = sessionStorage["profilprof"];
            const access_token = localStorage.getItem("access_token");
            // Seul le profil inconnu bloque ; l'accès sans token est autorisé (mode public)
            if (!prof) {
              showInfoModal("Accès", "Profil inconnu.", "warning");
              window.location.hash = "#login";
              route();
              return;
            }

            // Construire les données : inclure le token seulement s'il existe
            const postData = { username: prof };
            if (access_token) {
              postData.access_token = access_token;
            }

            $.ajax({
              url: url + "/profilDetails.php",
              method: "POST",
              data: postData,
              success: function (data) {
                try {
                  if (data && data.detailUser) {
                    const me = (
                      localStorage.getItem("username") || ""
                    ).toLowerCase();
                    const target = (prof || "").toLowerCase();
                    const isSelf = me && target && me === target;
                    const hasPaymentAccess = !!data.hasPaymentAccess;
                    if (Array.isArray(data.detailUser)) {
                      data.detailUser = data.detailUser.map((u) => ({
                        ...u,
                        isSelf,
                        hasPaymentAccess,
                      }));
                    } else if (typeof data.detailUser === "object") {
                      data.detailUser.isSelf = isSelf;
                      data.detailUser.hasPaymentAccess = hasPaymentAccess;
                    }
                  }
                } catch (e) {}

                var content = Mustache.render(template, data);
                $("#my-content").html(content);

                // Admin actions (detailsProf): supprimer description / supprimer commentaire
                try {
                  $(".btn-admin-clear-prof-description")
                    .off("click")
                    .on("click", function (e) {
                      e.preventDefault();
                      const profUsername = String(
                        $(this).data("prof-username") || ""
                      ).trim();
                      const access_token = localStorage.getItem("access_token");
                      if (!access_token || !profUsername) return;

                      showConfirmModal(
                        "Suppression",
                        "Supprimer la description de ce professeur ?",
                        function () {
                          $.ajax({
                            url: url + "/adminClearProfessorDescription.php",
                            method: "POST",
                            data: {
                              access_token,
                              professor_username: profUsername,
                            },
                            success: function (r) {
                              if (typeof r === "string") {
                                try {
                                  r = JSON.parse(r);
                                } catch {}
                              }
                              if (r && r.success) {
                                showInfoModal(
                                  "Suppression",
                                  "Description supprimée.",
                                  "success"
                                );
                                window.location.hash = "#detailsProf";
                                route();
                              } else {
                                showInfoModal(
                                  "Suppression",
                                  (r && r.error) || "Erreur.",
                                  "error"
                                );
                              }
                            },
                            error: function (xhr) {
                              let msg = xhr.responseText || "Erreur serveur";
                              try {
                                const parsed = JSON.parse(xhr.responseText);
                                if (parsed && parsed.error) msg = parsed.error;
                              } catch {}
                              showInfoModal("Suppression", msg, "error");
                            },
                          });
                        }
                      );
                    });

                  $(".btn-admin-delete-prof-comment")
                    .off("click")
                    .on("click", function (e) {
                      e.preventDefault();
                      const commentId =
                        Number($(this).data("comment-id") || 0) || 0;
                      const profUsername = String(
                        $(this).data("prof-username") || ""
                      ).trim();
                      const access_token = localStorage.getItem("access_token");
                      if (!access_token || commentId <= 0) return;

                      showConfirmModal(
                        "Suppression",
                        "Supprimer ce commentaire ?",
                        function () {
                          $.ajax({
                            url: url + "/adminDeleteProfessorComment.php",
                            method: "POST",
                            data: {
                              access_token,
                              comment_id: commentId,
                              professor_username: profUsername,
                            },
                            success: function (r) {
                              if (typeof r === "string") {
                                try {
                                  r = JSON.parse(r);
                                } catch {}
                              }
                              if (r && r.success) {
                                showInfoModal(
                                  "Suppression",
                                  "Commentaire supprimé.",
                                  "success"
                                );
                                window.location.hash = "#detailsProf";
                                route();
                              } else {
                                showInfoModal(
                                  "Suppression",
                                  (r && r.error) || "Erreur.",
                                  "error"
                                );
                              }
                            },
                            error: function (xhr) {
                              let msg = xhr.responseText || "Erreur serveur";
                              try {
                                const parsed = JSON.parse(xhr.responseText);
                                if (parsed && parsed.error) msg = parsed.error;
                              } catch {}
                              showInfoModal("Suppression", msg, "error");
                            },
                          });
                        }
                      );
                    });
                } catch (e) {
                  console.warn("Admin actions init failed", e);
                }
              },
              error: function (xhr) {
                if (isTokenExpiredError(xhr)) {
                  handleTokenExpiredError();
                } else {
                  showInfoModal(
                    "Accès",
                    "Impossible de charger le profil.",
                    "error"
                  );
                }
              },
            });
          },
          "html"
        );
        break;
      case "#detailsEleve":
        $.get(
          "template/detailsEleve.tpl.html",
          function (template) {
            let eleve = sessionStorage["profileleve"];
            const access_token = localStorage.getItem("access_token");
            if (!access_token || !eleve) {
              showInfoModal(
                "Accès",
                "Session expirée ou profil inconnu.",
                "warning"
              );
              window.location.hash = "#login";
              route();
              return;
            }

            $.ajax({
              url: url + "/profilDetails.php",
              method: "POST",
              data: { username: eleve, access_token },
              success: function (data) {
                try {
                  if (data && data.detailUser) {
                    const me = (
                      localStorage.getItem("username") || ""
                    ).toLowerCase();
                    const target = (eleve || "").toLowerCase();
                    const isSelf = me && target && me === target;
                    const hasPaymentAccess = !!data.hasPaymentAccess;
                    if (Array.isArray(data.detailUser)) {
                      data.detailUser = data.detailUser.map((u) => ({
                        ...u,
                        isSelf,
                        hasPaymentAccess,
                      }));
                    } else if (typeof data.detailUser === "object") {
                      data.detailUser.isSelf = isSelf;
                      data.detailUser.hasPaymentAccess = hasPaymentAccess;
                    }
                  }
                } catch (e) {}

                var content = Mustache.render(template, data);
                $("#my-content").html(content);
              },
              error: function (xhr) {
                if (isTokenExpiredError(xhr)) {
                  handleTokenExpiredError();
                } else {
                  showInfoModal(
                    "Accès",
                    "Impossible de charger le profil.",
                    "error"
                  );
                }
              },
            });
          },
          "html"
        );
        break;
      case "#pMesCours":
        $.get(
          "template/pMesCours.tpl.html",
          function (template) {
            const prof = (localStorage.getItem("username") || "").toLowerCase();
            const access_token = localStorage.getItem("access_token");

            if (!access_token) {
              showInfoModal(
                "Connexion requise",
                "Vous devez être connecté pour voir vos cours.",
                "warning"
              );
              window.location.hash = "#login";
              return;
            }

            $.ajax({
              url: url + "/pMesCoursEtPlanning.php",
              method: "POST",
              data: { username: prof, access_token: access_token },
              success: function (data) {
                console.log("Données reçues:", data);
                const content = Mustache.render(template, data);
                $("#my-content").html(content);
              },
              error: function (xhr) {
                console.error("Erreur :", xhr.responseText);

                // Vérifier si c'est une erreur de token expiré
                if (isTokenExpiredError(xhr)) {
                  handleTokenExpiredError();
                  return;
                }

                // Afficher l'erreur normale
                showInfoModal(
                  "Erreur de chargement",
                  "Erreur lors du chargement des cours : " + xhr.responseText,
                  "error"
                );
              },
            });
          },
          "html"
        );
        break;
      case "#sMesPreferences":
        $.get(
          "template/sMesPreferences.tpl.html",
          function (template) {
            const student = (
              localStorage.getItem("username") || ""
            ).toLowerCase();
            const access_token = localStorage.getItem("access_token");

            if (!access_token) {
              showInfoModal(
                "Connexion requise",
                "Vous devez être connecté pour voir vos préférences.",
                "warning"
              );
              window.location.hash = "#login";
              return;
            }
            $.ajax({
              url: url + "/sMesMatieresEtPlanning.php",
              method: "POST",
              data: { username: student, access_token: access_token },
              success: function (data) {
                console.log("Données reçues:", data);
                const content = Mustache.render(template, data);
                $("#my-content").html(content);
              },
              error: function (xhr) {
                console.error("Erreur :", xhr.responseText);

                // Vérifier si c'est une erreur de token expiré
                if (isTokenExpiredError(xhr)) {
                  handleTokenExpiredError();
                  return;
                }

                // Afficher l'erreur normale
                showInfoModal(
                  "Erreur de chargement",
                  "Erreur lors du chargement des cours : " + xhr.responseText,
                  "error"
                );
              },
            });
          },
          "html"
        );
        break;
      case "#sAjouterMatiere":
        var data = {
          liste_matieres:
            JSON.parse(sessionStorage.getItem("liste_matieres")) || [],
        };
        $.get(
          "template/sAjouterMatiere.tpl.html",
          function (template) {
            var content = Mustache.render(template, data);
            $("#my-content").html(content);
          },
          "html"
        );
        break;
      case "#sModifierMatiere":
        $.get(
          "template/sModifierMatiere.tpl.html",
          function (template) {
            $("#my-content").html(template);

            // Remplir automatiquement les champs avec les données du sessionStorage
            const courseName = sessionStorage.getItem("matière_courante");
            const description = sessionStorage.getItem("description_courante");
            const formeCours = sessionStorage.getItem("formeCours");

            if (courseName) {
              $("#matiereName").val(courseName);
            }
            if (description) {
              $("#descriptionInput").val(description);
            }
            if (formeCours) {
              $("#formeCours").val(formeCours);
            }
          },
          "html"
        );
        break;
      case "#pDemandesCours":
        const templateUrl = "template/pDemandesCours.tpl.html";
        const token = localStorage.getItem("access_token");
        $.get(
          templateUrl,
          function (templateHtml) {
            $.ajax({
              url: url + "/pDemandesCours.php",
              method: "GET",
              data: { access_token: token },
              success: function (responseData) {
                console.log("Demandes reçues:", responseData);
                if (responseData && responseData.error) {
                  showInfoModal("Erreur", responseData.error, "error");
                  return;
                }
                const renderedHtml = Mustache.render(
                  templateHtml,
                  responseData
                );
                const container = document.getElementById("my-content");
                container.innerHTML = renderedHtml;
                addDemandesEventListeners();
                if (typeof checkUnreadRequests === "function") {
                  checkUnreadRequests();
                }
                const badge = document.getElementById("profRequestsBadge");
                if (badge) badge.style.display = "none";
                updateSlotBadgeFromDom("profSlotsBadge");
                // Masquer le badge rouge de créneaux acceptés
                const redBadge = document.getElementById(
                  "profStudentAcceptedBadge"
                );
                if (redBadge) redBadge.style.display = "none";
                // Marquer les créneaux acceptés comme lus
                markProfessorAcceptedSlotsAsRead();
              },
              error: function (xhr) {
                console.error("Erreur :", xhr.responseText);
                if (isTokenExpiredError(xhr)) {
                  handleTokenExpiredError();
                  return;
                }
                showInfoModal(
                  "Erreur de chargement",
                  "Erreur lors du chargement des demandes : " +
                    xhr.responseText,
                  "error"
                );
              },
            });
          },
          "html"
        );
        break;
      case "#MesContacts": {
        const access_token = localStorage.getItem("access_token");
        if (!access_token) {
          showInfoModal(
            "Connexion requise",
            "Vous devez être connecté pour voir vos contacts payés.",
            "warning"
          );
          window.location.hash = "#login";
          return;
        }

        $("#spinner-overlay").show();

        $.get(
          "template/MesContacts.tpl.html",
          function (template) {
            // Premier rendu: état de chargement
            const loadingView = {
              title: "Mes contacts",
              subtitle: "Contacts débloqués après paiement",
              loading: true,
            };
            $("#my-content").html(Mustache.render(template, loadingView));

            $.ajax({
              url: url + "/paidContacts.php",
              method: "GET",
              data: { access_token },
              success: function (data) {
                try {
                  if (typeof data === "string") data = JSON.parse(data);
                } catch (e) {
                  data = { error: "Réponse invalide du serveur" };
                }

                if (!data || data.error) {
                  showInfoModal(
                    "Erreur",
                    (data && data.error) ||
                      "Impossible de récupérer les contacts payés.",
                    "error"
                  );
                  return;
                }

                const role = (data.role || "").toLowerCase();
                const contacts = Array.isArray(data.contacts)
                  ? data.contacts.map(function (c) {
                      const unreadCount = Number(c.unread_count || 0) || 0;
                      const paymentStatus = (c.payment_status || "")
                        .toString()
                        .toLowerCase();
                      const isValidated =
                        !!c.is_validated || !!c.course_validated_at;
                      const isStudent = role === "student";
                      const isProfessor = role === "professor";
                      const myRating = Number(c.my_rating || 0) || 0;
                      const contactVisible = c.contact_visible !== false;
                      const canRequestRefund = !!c.can_request_refund;
                      const canShowRefund = !!c.can_show_refund;
                      const isRefundTestMode = !!c.test_mode_refund;
                      const disputeStatus = (c.dispute_status || "")
                        .toString()
                        .toLowerCase();
                      const hasRefundAlert =
                        isProfessor &&
                        (disputeStatus === "disputed" ||
                          disputeStatus === "refunded" ||
                          !!c.refund_requested_at);
                      const isPaidDuo =
                        contactVisible &&
                        (paymentStatus === "held" ||
                          paymentStatus === "completed");
                      // Formater la date du cours
                      let courseDateFormatted = null;
                      let firstCourseName = null;
                      if (c.course_datetime) {
                        try {
                          courseDateFormatted =
                            window.ParisDate.fmt(c.course_datetime, {
                              weekday: "long",
                              day: "numeric",
                              month: "long",
                              year: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            }) || null;
                        } catch {}
                      }
                      // Course name if available from backend
                      if (c.course_name) {
                        firstCourseName = String(c.course_name);
                      }
                      return {
                        username: c.username || "",
                        first_name: c.first_name || "",
                        last_name: c.last_name || "",
                        image: c.image || "",
                        phone: c.phone || "",
                        email: c.email || "",
                        paid_at: c.paid_at ? window.ParisDate.fmt(c.paid_at) : null,
                        course_datetime_formatted: courseDateFormatted,
                        first_course_name: firstCourseName,
                        has_unread: unreadCount > 0,
                        unread_count: unreadCount > 0 ? unreadCount : null,
                        payment_id: Number(c.payment_id || 0) || 0,
                        payment_status: paymentStatus,
                        course_validation_code: isStudent
                          ? c.course_validation_code || ""
                          : "",
                        is_validated: isValidated,
                        // Code de validation: afficher uniquement tant que le paiement est en statut 'held'
                        show_code_block:
                          isStudent &&
                          paymentStatus === "held" &&
                          !!c.course_validation_code,
                        show_validate_block:
                          isProfessor &&
                          paymentStatus === "held" &&
                          !isValidated &&
                          disputeStatus === "none",
                        // Bouton remboursement: toujours visible coté élève,
                        // sauf si déjà remboursé (status/dispute = refunded). L'éligibilité est vérifiée au clic.
                        show_refund_block:
                          isStudent &&
                          !(
                            paymentStatus === "refunded" ||
                            disputeStatus === "refunded"
                          ),
                        // Afficher "Vous avez été remboursé" si status=refunded ou dispute=refunded
                        show_refunded_message:
                          isStudent &&
                          (paymentStatus === "refunded" ||
                            disputeStatus === "refunded"),
                        can_request_refund: canRequestRefund,
                        test_mode_refund: isRefundTestMode,
                        course_datetime: c.course_datetime || null,
                        dispute_status: disputeStatus,
                        has_refund_alert: hasRefundAlert,
                        // Messages post-cours selon la finalisation
                        show_auto_capture_message_student:
                          isStudent &&
                          paymentStatus === "completed" &&
                          !isValidated,
                        show_completed_validated_message_student:
                          isStudent &&
                          paymentStatus === "completed" &&
                          isValidated,
                        show_auto_capture_message_professor:
                          isProfessor &&
                          paymentStatus === "completed" &&
                          !isValidated,
                        show_completed_validated_message_professor:
                          isProfessor &&
                          paymentStatus === "completed" &&
                          isValidated,

                        show_feedback_actions: isStudent && isPaidDuo,
                        is_liked: isStudent && myRating === 1,
                        is_disliked: isStudent && myRating === -1,
                        my_rating: isStudent ? myRating : 0,
                      };
                    })
                  : [];

                const view = {
                  title:
                    role === "professor" ? "Mes élèves" : "Mes professeurs",
                  subtitle: "Contacts débloqués après paiement",
                  has_contacts: contacts.length > 0,
                  empty: contacts.length === 0,
                  contacts,
                };

                $("#my-content").html(Mustache.render(template, view));

                // Bouton Infos (code de validation) => afficher un vrai modal
                try {
                  $(".btn-course-code-info")
                    .off("click")
                    .on("click", function (e) {
                      e.preventDefault();
                      showInfoModal(
                        "Code de validation",
                        "Merci de bien donner ce code au professeur une fois que le cours a commencé (environ à la moitié) pour valider votre cours.",
                        "info"
                      );
                    });
                } catch (e) {
                  console.warn("Init course code info modal failed", e);
                }

                // Ouvrir la messagerie directement sur la discussion du contact
                try {
                  $(".btn-open-messagerie")
                    .off("click")
                    .on("click", function (e) {
                      e.preventDefault();
                      const targetUsername = String(
                        $(this).data("target-username") || ""
                      )
                        .toString()
                        .trim();
                      if (!targetUsername) return;

                      sessionStorage.setItem(
                        "messagerie_target_username",
                        targetUsername
                      );
                      window.location.hash = "#Messagerie";
                      route();
                    });
                } catch (e) {
                  console.warn("Init open messagerie from contacts failed", e);
                }

                // Clic sur l'avatar ou l'username => ouvrir le profil détaillé
                try {
                  $(".paid-contact-profile")
                    .off("click")
                    .on("click", function (e) {
                      e.preventDefault();
                      const targetUsername = ($(this).data("username") || "")
                        .toString()
                        .trim();
                      if (!targetUsername) return;

                      if (role === "student") {
                        sessionStorage["profilprof"] = targetUsername;
                        window.location.hash = "#detailsProf";
                        route();
                        return;
                      }

                      if (role === "professor") {
                        sessionStorage["profileleve"] = targetUsername;
                        window.location.hash = "#detailsEleve";
                        route();
                        return;
                      }
                    });
                } catch (e) {
                  console.warn("Init paid contact profile clicks failed", e);
                }

                // Prof: validation du cours via code 4 chiffres (hors messagerie)
                try {
                  $(".btn-validate-course-code")
                    .off("click")
                    .on("click", function (e) {
                      e.preventDefault();
                      const paymentId = Number($(this).data("payment-id") || 0);
                      if (!paymentId) return;

                      showInputModal(
                        "Code de validation",
                        '<div class="mb-2">Entrez le code 4 chiffres donné par l\'élève (à demander une fois que le cours commence).</div>',
                        function (value) {
                          const cleaned = (value || "")
                            .toString()
                            .replace(/\D+/g, "")
                            .slice(0, 4);
                          if (cleaned.length !== 4) {
                            showInfoModal(
                              "Validation",
                              "Code invalide (4 chiffres requis).",
                              "error"
                            );
                            return;
                          }

                          $.ajax({
                            url: url + "/validateCourseCode.php",
                            method: "POST",
                            data: {
                              access_token,
                              payment_id: paymentId,
                              code: cleaned,
                            },
                            success: function (r) {
                              if (typeof r === "string") {
                                try {
                                  r = JSON.parse(r);
                                } catch {}
                              }
                              if (r && r.success) {
                                showInfoModal(
                                  "Validation",
                                  "Cours validé.",
                                  "success"
                                );
                                window.location.hash = "#MesContacts";
                                route();
                              } else {
                                showInfoModal(
                                  "Validation",
                                  r && r.error ? r.error : "Erreur.",
                                  "error"
                                );
                              }
                            },
                            error: function (xhr) {
                              showInfoModal(
                                "Validation",
                                xhr.responseText || "Erreur serveur",
                                "error"
                              );
                            },
                          });
                        },
                        "1234"
                      );
                    });
                } catch (e) {
                  console.warn("Init validate course code failed", e);
                }

                // Élève: demande de remboursement (hors messagerie)
                try {
                  $(".btn-request-refund")
                    .off("click")
                    .on("click", function (e) {
                      e.preventDefault();
                      const paymentId = Number($(this).data("payment-id") || 0);
                      if (!paymentId) return;

                      // Normal mode: refund is allowed only after the end of the 1-hour course.
                      try {
                        const item = (contacts || []).find(
                          (x) => Number(x.payment_id || 0) === paymentId
                        );
                        if (item && item.test_mode_refund) {
                          // In test mode we allow attempting refund at any time.
                        } else {
                          const dtStr =
                            item && item.course_datetime
                              ? String(item.course_datetime)
                              : "";
                          if (dtStr) {
                            const courseDate = window.ParisDate.instant(dtStr);
                            if (courseDate && !isNaN(courseDate.getTime())) {
                              const now = new Date();
                              // Fenêtre de remboursement: début du cours -> 24h après la fin du cours (1h)
                              const courseEnd = new Date(
                                courseDate.getTime() + 60 * 60 * 1000
                              );
                              const refundDeadline = new Date(
                                courseEnd.getTime() + 24 * 60 * 60 * 1000
                              );
                              if (now < courseDate) {
                                // Avant le cours - afficher la date/heure du cours
                                const courseDateStr =
                                  window.ParisDate.fmtInstant(courseDate, {
                                    weekday: "long",
                                    day: "numeric",
                                    month: "long",
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  });
                                showInfoModal(
                                  "Remboursement non disponible",
                                  "<p>Le cours est prévu le <strong>" +
                                    courseDateStr +
                                    "</strong>.</p>" +
                                    "<p>Vous pourrez demander un remboursement <strong>à partir du début du cours</strong> et jusqu'à 24h après la fin.</p>" +
                                    "<p class='text-muted small'>Si le professeur ne valide pas votre code pendant le cours, vous pourrez alors demander un remboursement.</p>",
                                  "warning"
                                );
                                return;
                              }
                              if (now > refundDeadline) {
                                // Après la fenêtre de 24h
                                const deadlineStr =
                                  window.ParisDate.fmtInstant(refundDeadline, {
                                    weekday: "long",
                                    day: "numeric",
                                    month: "long",
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  });
                                showInfoModal(
                                  "Délai dépassé",
                                  "<p>Le délai pour demander un remboursement est malheureusement dépassé.</p>" +
                                    "<p>La date limite était le <strong>" +
                                    deadlineStr +
                                    "</strong> (24h après la fin du cours).</p>" +
                                    "<p class='text-muted small'>Pour toute réclamation, veuillez contacter le support.</p>",
                                  "error"
                                );
                                return;
                              }
                            }
                          } else {
                            // Pas de date de cours définie
                            showInfoModal(
                              "Remboursement non disponible",
                              "<p>La date du cours n'a pas encore été fixée avec le professeur.</p>" +
                                "<p>Une fois le créneau confirmé, vous pourrez demander un remboursement <strong>entre le début du cours et 24h après la fin</strong>.</p>",
                              "warning"
                            );
                            return;
                          }
                        }
                      } catch {}

                      // If server says refund cannot be requested yet/anymore, show a clean message.
                      try {
                        const item = (contacts || []).find(
                          (x) => Number(x.payment_id || 0) === paymentId
                        );
                        if (
                          item &&
                          !item.test_mode_refund &&
                          item.can_request_refund === false
                        ) {
                          showInfoModal(
                            "Remboursement",
                            "Remboursement indisponible pour le moment (code déjà validé ou délai dépassé).",
                            "error"
                          );
                          return;
                        }
                      } catch {}

                      showInputModal(
                        "Demande de remboursement",
                        '<div class="mb-2">Décrivez ce qui s\'est passé (signalement obligatoire).</div>',
                        function (value) {
                          $.ajax({
                            url: url + "/stripe_refund_payment.php",
                            method: "POST",
                            data: {
                              access_token,
                              payment_id: paymentId,
                              reason: "code_non_valide",
                              description: value,
                            },
                            success: function (r) {
                              if (typeof r === "string") {
                                try {
                                  r = JSON.parse(r);
                                } catch {}
                              }
                              if (r && r.success) {
                                showInfoModal(
                                  "Remboursement",
                                  r.message || "Remboursement effectué.",
                                  "success"
                                );
                                window.location.hash = "#MesContacts";
                                route();
                              } else {
                                showInfoModal(
                                  "Remboursement",
                                  r && r.error ? r.error : "Erreur.",
                                  "error"
                                );
                              }
                            },
                            error: function (xhr) {
                              showInfoModal(
                                "Remboursement",
                                xhr.responseText || "Erreur serveur",
                                "error"
                              );
                            },
                          });
                        },
                        "Décrivez le problème..."
                      );
                    });
                } catch (e) {
                  console.warn("Init refund request failed", e);
                }

                // Élève: like/dislike/commenter/signaler (dans Mes professeurs)
                try {
                  $(".btn-rate-prof")
                    .off("click")
                    .on("click", function (e) {
                      e.preventDefault();
                      const profUsername = String(
                        $(this).data("prof-username") || ""
                      ).trim();
                      const requestedRating =
                        Number($(this).data("rating") || 0) || 0;
                      if (!profUsername || ![1, -1].includes(requestedRating))
                        return;

                      // Toggle behavior: clicking the same thumb again removes the rating.
                      let ratingToSend = requestedRating;
                      try {
                        const item = (contacts || []).find(
                          (x) =>
                            String(x.username || "").toLowerCase() ===
                            profUsername.toLowerCase()
                        );
                        const current =
                          Number(item && item.my_rating ? item.my_rating : 0) ||
                          0;
                        if (current === requestedRating) {
                          ratingToSend = 0;
                        }

                        // Business rule: like only after payment is finalized (status 'completed').
                        // Dislike is allowed anytime.
                        const paymentStatus = String(
                          (item && item.payment_status) || ""
                        )
                          .trim()
                          .toLowerCase();
                        if (
                          ratingToSend === 1 &&
                          paymentStatus !== "completed"
                        ) {
                          showInfoModal(
                            "Action impossible",
                            "Vous devez d'abord finaliser le cours avec le professeur pour pouvoir le liker.",
                            "error"
                          );
                          return;
                        }
                      } catch {}

                      $.ajax({
                        url: url + "/rateProfessor.php",
                        method: "POST",
                        data: {
                          access_token,

                          professor_username: profUsername,
                          rating: ratingToSend,
                        },
                        success: function (r) {
                          if (typeof r === "string") {
                            try {
                              r = JSON.parse(r);
                            } catch {}
                          }
                          if (r && r.success) {
                            window.location.hash = "#MesContacts";
                            route();
                          } else {
                            showInfoModal(
                              "Notation",
                              r && r.error ? r.error : "Erreur.",
                              "error"
                            );
                          }
                        },
                        error: function (xhr) {
                          let msg = xhr.responseText || "Erreur serveur";
                          try {
                            const parsed = JSON.parse(xhr.responseText);
                            if (parsed && parsed.error) msg = parsed.error;
                          } catch {}
                          showInfoModal("Notation", msg, "error");
                        },
                      });
                    });

                  $(".btn-comment-prof")
                    .off("click")
                    .on("click", function (e) {
                      e.preventDefault();
                      const profUsername = String(
                        $(this).data("prof-username") || ""
                      ).trim();
                      if (!profUsername) return;

                      const openCommentModal = function (existingComment) {
                        const hasExisting = !!(existingComment || "")
                          .toString()
                          .trim();
                        showInputModal(
                          hasExisting
                            ? "Modifier votre commentaire"
                            : "Ajouter un commentaire",
                          '<div class="mb-2">Votre commentaire sur ce professeur :</div>',
                          function (value) {
                            const comment = (value || "").toString().trim();

                            $.ajax({
                              url: url + "/commentProfessor.php",
                              method: "POST",
                              data: {
                                access_token,
                                professor_username: profUsername,
                                comment,
                              },
                              success: function (r) {
                                if (typeof r === "string") {
                                  try {
                                    r = JSON.parse(r);
                                  } catch {}
                                }
                                if (r && r.success) {
                                  showInfoModal(
                                    "Commentaire",
                                    r && r.replaced
                                      ? "Commentaire mis à jour."
                                      : "Commentaire envoyé.",
                                    "success"
                                  );
                                } else {
                                  showInfoModal(
                                    "Commentaire",
                                    r && r.error ? r.error : "Erreur.",
                                    "error"
                                  );
                                }
                              },
                              error: function (xhr) {
                                showInfoModal(
                                  "Commentaire",
                                  xhr.responseText || "Erreur serveur",
                                  "error"
                                );
                              },
                            });
                          },
                          "Votre commentaire...",
                          (existingComment || "").toString()
                        );
                      };

                      // Load existing comment (if any) so the student edits instead of creating a "new" one.
                      $.ajax({
                        url: url + "/commentProfessor.php",
                        method: "GET",
                        data: {
                          access_token,
                          professor_username: profUsername,
                        },
                        success: function (r) {
                          if (typeof r === "string") {
                            try {
                              r = JSON.parse(r);
                            } catch {}
                          }
                          if (r && r.success) {
                            openCommentModal(r.comment || "");
                            return;
                          }
                          if (r && r.error) {
                            showInfoModal(
                              "Commentaire",
                              r.error || "Erreur.",
                              "error"
                            );
                            return;
                          }
                          openCommentModal("");
                        },
                        error: function (xhr) {
                          // Fallback: allow editing even if fetch fails.
                          // If the server returns an explicit error payload, show it.
                          let msg = "";
                          try {
                            const parsed = JSON.parse(xhr.responseText || "");
                            msg = parsed && parsed.error ? parsed.error : "";
                          } catch {}
                          if (msg) {
                            showInfoModal("Commentaire", msg, "error");
                            return;
                          }
                          openCommentModal("");
                        },
                      });
                    });

                  $(".btn-report-prof")
                    .off("click")
                    .on("click", function (e) {
                      e.preventDefault();
                      const profUsername = String(
                        $(this).data("prof-username") || ""
                      ).trim();
                      if (!profUsername) return;

                      // Reuse input modal: inject a select for reason + textarea for details.
                      const reasonSelectHtml =
                        '<div class="mb-2">Choisissez un motif :</div>' +
                        '<select id="reportReasonSelect" class="form-select mb-3">' +
                        '<option value="free_course_contract">n\'a pas respecté son contrat de cours gratuit</option>' +
                        '<option value="inappropriate_behavior">a eu un comportement déplacé</option>' +
                        '<option value="other">autre</option>' +
                        "</select>" +
                        '<div class="mb-2">Décrivez le problème (signalement, pas un remboursement) :</div>';

                      // Custom confirm handler to read both select + textarea.
                      $("#inputModalLabel").html(
                        `<i class=\"fas fa-flag text-danger me-2\"></i>Signaler un professeur`
                      );
                      $("#inputModalBody").html(reasonSelectHtml);
                      $("#inputModalTextarea")
                        .val("")
                        .attr("placeholder", "Décrivez le problème...");
                      $("#inputModalConfirm")
                        .off("click")
                        .on("click", function () {
                          const category = String(
                            $("#reportReasonSelect").val() || ""
                          ).trim();
                          const description = String(
                            $("#inputModalTextarea").val() || ""
                          ).trim();
                          if (!category) {
                            showInfoModal(
                              "Signalement",
                              "Veuillez choisir un motif.",
                              "error"
                            );
                            return;
                          }
                          if (!description) {
                            showInfoModal(
                              "Signalement",
                              "Veuillez décrire le problème.",
                              "error"
                            );
                            return;
                          }
                          $("#inputModal").modal("hide");

                          $.ajax({
                            url: url + "/reportProfessor.php",
                            method: "POST",
                            data: {
                              access_token,
                              professor_username: profUsername,
                              category,
                              description,
                            },
                            success: function (r) {
                              if (typeof r === "string") {
                                try {
                                  r = JSON.parse(r);
                                } catch {}
                              }
                              if (r && r.success) {
                                showInfoModal(
                                  "Signalement",
                                  "Signalement envoyé.",
                                  "success"
                                );
                              } else {
                                showInfoModal(
                                  "Signalement",
                                  r && r.error ? r.error : "Erreur.",
                                  "error"
                                );
                              }
                            },
                            error: function (xhr) {
                              showInfoModal(
                                "Signalement",
                                xhr.responseText || "Erreur serveur",
                                "error"
                              );
                            },
                          });
                        });
                      $("#inputModal").modal("show");
                    });
                } catch (e) {
                  console.warn("Init professor feedback actions failed", e);
                }
              },
              error: function (xhr, status, error) {
                showInfoModal(
                  "Erreur",
                  "Impossible de récupérer les contacts payés : " + error,
                  "error"
                );
              },
              complete: function () {
                $("#spinner-overlay").hide();
              },
            });
          },
          "html"
        );

        break;
      }
      case "#sDemandesCours":
        $.get(
          "template/sDemandesCours.tpl.html",
          function (template) {
            const student = (
              localStorage.getItem("username") || ""
            ).toLowerCase();
            const access_token = (
              localStorage.getItem("access_token") || ""
            ).trim();

            if (
              !access_token ||
              access_token === "undefined" ||
              access_token === "null"
            ) {
              showInfoModal(
                "Connexion requise",
                "Vous devez être connecté pour voir vos demandes de cours.",
                "warning"
              );
              window.location.hash = "#login";
              return;
            }

            $.ajax({
              url: url + "/sDemandesCours.php",
              method: "POST",
              data: {
                username: student,
                access_token: access_token,
              },
              beforeSend: function (xhr) {
                // Envoi du token dans les headers
                xhr.setRequestHeader("Authorization", "Bearer " + access_token);
              },
              success: function (data) {
                console.log("Données reçues brutes:", data);
                try {
                  // Si la réponse est une chaîne, la parser en JSON
                  const processedData =
                    typeof data === "string" ? JSON.parse(data) : data;
                  console.log("Données traitées:", processedData);

                  // Si l'API renvoie une erreur d'auth au format JSON (parfois HTTP 200),
                  // la traiter comme une session expirée.
                  if (processedData && processedData.error) {
                    const errTxt = String(processedData.error);
                    if (
                      errTxt.includes("Invalid or expired token") ||
                      errTxt.includes("Token")
                    ) {
                      handleTokenExpiredError();
                      return;
                    }
                    showInfoModal("Erreur", errTxt, "error");
                    return;
                  }

                  // S'assurer que student est un tableau
                  if (
                    processedData.student &&
                    !Array.isArray(processedData.student)
                  ) {
                    processedData.student = [processedData.student];
                  }

                  // Rendre le template avec les données traitées
                  const content = Mustache.render(template, processedData);
                  $("#my-content").html(content);

                  // Ajouter les event listeners pour les boutons
                  addStudentCoursEventListeners();

                  // Mettre à jour le badge des demandes pour l'étudiant après chargement
                  if (typeof checkUnreadRequests === "function") {
                    checkUnreadRequests();
                  }

                  // Cacher instantanément le badge pour l'étudiant
                  $("#studentRequestsBadge").hide();

                  // Mettre à jour le badge de créneaux côté étudiant
                  updateSlotBadgeFromDom("studentSlotsBadge");

                  // En plus, marquer les notifications de demandes acceptées/rejetées comme lues pour l'étudiant
                  if (typeof clearRequestNotifications === "function") {
                    clearRequestNotifications();
                  }
                } catch (e) {
                  console.error("Erreur de traitement des données:", e);
                  showInfoModal(
                    "Erreur de données",
                    "Erreur lors du traitement des données: " + e.message,
                    "error"
                  );
                }
              },
              error: function (xhr) {
                console.error("Erreur de requête:", {
                  status: xhr.status,
                  response: xhr.responseText,
                });

                // Vérifier si c'est une erreur de token expiré
                if (xhr.status === 401 || isTokenExpiredError(xhr)) {
                  handleTokenExpiredError();
                  return;
                }

                // Afficher l'erreur normale
                showInfoModal(
                  "Erreur de chargement",
                  "Erreur lors du chargement des cours : " + xhr.responseText,
                  "error"
                );
              },
            });
          },
          "html"
        );
        break;
      case "#pModifierCours":
        $.get(
          "template/pModifierCours.tpl.html",
          function (template) {
            $("#my-content").html(template);

            // Remplir automatiquement les champs avec les données du sessionStorage
            const courseName = sessionStorage.getItem("coursName");
            const tarif = sessionStorage.getItem("coursTarif");
            const formeCours = sessionStorage.getItem("coursFormeCours");

            if (courseName && tarif) {
              $("#courseName").val(courseName);
              $("#tarif").val(tarif);
              if (formeCours) {
                $("#formeCours").val(formeCours);
              }
            }
          },
          "html"
        );
        break;
      case "#pAjouterCours":
        var data = {
          liste_matieres:
            JSON.parse(sessionStorage.getItem("liste_matieres")) || [],
        }; //On convertit le texte de notre sessionStorage
        // en tableau Json puis en objet Json pour Mustache
        $.get(
          "template/pAjouterCours.tpl.html",
          function (template) {
            var content = Mustache.render(template, data);
            $("#my-content").html(content);
          },
          "html"
        );
        break;
      case "#AjouterDisponibilite":
        $.get(
          "template/AjouterDisponibilite.tpl.html",
          function (template) {
            var content = Mustache.render(template, {});
            $("#my-content").html(content);
          },
          "html"
        );
        break;
      case "#ModifierDisponibilite":
        $.get(
          "template/ModifierDisponibilite.tpl.html",
          function (template) {
            $("#my-content").html(template);
          },
          "html"
        );
        break;
      case "#disconnected":
        localStorage.clear();
        $("#connectedmenu").hide();
        updateConnectedMenu();
        navigateToDefault();
        break;
      case "#retour":
        navigateToDefault();
        break;
      case "#ModifierProfil":
        $.get(
          "template/ModifierProfil.tpl.html",
          function (template) {
            $("#my-content").html(template);
          },
          "html"
        );
        break;
      case "#ModifierPhoto":
        $.get(
          "template/ModifierPhoto.tpl.html?v=20260702",
          function (template) {
            $("#my-content").html(template);
            // Réinitialiser l'état du recadreur (le DOM est recréé à chaque visite)
            if (typeof cropper !== "undefined") {
              cropper.loaded = false;
              cropper.img = null;
            }
          },
          "html"
        );
        break;
      case "#ModifierCV":
        $.get(
          "template/ModifierCV.tpl.html",
          function (template) {
            $("#my-content").html(template);

            // Vérification de la taille du fichier et type lors de la sélection
            $("#cv").on("change", function () {
              const file = this.files[0];
              const maxSize = 5 * 1024 * 1024; // 5 Mo en octets

              if (file) {
                // Vérification du type
                if (file.type !== "application/pdf") {
                  $("#uploadMessage").html(`
                    <div class="alert alert-danger">
                      <i class="fas fa-exclamation-circle me-2"></i>
                      Seuls les fichiers PDF sont acceptés.
                    </div>
                  `);
                  this.value = ""; // Réinitialiser l'input
                  return;
                }

                // Vérification de la taille
                if (file.size > maxSize) {
                  $("#uploadMessage").html(`
                    <div class="alert alert-danger">
                      <i class="fas fa-exclamation-circle me-2"></i>
                      Le fichier est trop volumineux. La taille maximale est de 5 Mo.
                    </div>
                  `);
                  this.value = ""; // Réinitialiser l'input
                  return;
                }

                // Afficher le nom du fichier sélectionné
                $("#uploadMessage").html(`
                  <div class="alert alert-success">
                    <i class="fas fa-check-circle me-2"></i>
                    Fichier sélectionné : ${file.name}
                  </div>
                `);
              }
            });

            // Event listener pour le bouton de soumission (debug)
            $("#submitCV").on("click", function (e) {
              console.log("Bouton submit cliqué");
              // Le submit du form se déclenchera automatiquement
            });

            $("#uploadCVForm").on("submit", function (e) {
              console.log("Form submit déclenché");
              e.preventDefault(); // Empêche le rechargement de la page

              const fileInput = $("#cv")[0].files[0];
              if (!fileInput) {
                showInfoModal(
                  "Fichier requis",
                  "Veuillez sélectionner un fichier.",
                  "warning"
                );
                return;
              }

              // Vérification du type PDF
              if (fileInput.type !== "application/pdf") {
                showInfoModal(
                  "Format invalide",
                  "Seuls les fichiers PDF sont autorisés.",
                  "warning"
                );
                return;
              }

              // Récupération du token et du username
              const access_token = localStorage.getItem("access_token");
              const username = localStorage.getItem("username");

              if (!access_token || !username) {
                showInfoModal(
                  "Connexion requise",
                  "Vous devez être connecté pour téléverser votre CV.",
                  "warning"
                );
                window.location.hash = "#login";
                return;
              }

              // Création du FormData
              const formData = new FormData();
              formData.append("cv", fileInput);
              formData.append("username", username);
              formData.append("access_token", access_token);

              // Envoi AJAX
              $.ajax({
                url: url + "/uploadCV.php",
                type: "POST",
                data: formData,
                contentType: false,
                processData: false,
                success: function (response) {
                  try {
                    const result =
                      typeof response === "string"
                        ? JSON.parse(response)
                        : response;
                    if (result.success) {
                      $("#uploadMessage").html(
                        '<span style="color:green">' +
                          (result.message || "CV téléversé avec succès !") +
                          "</span>"
                      );
                    } else {
                      $("#uploadMessage").html(
                        '<span style="color:red">' +
                          (result.error || "Erreur lors du téléversement") +
                          "</span>"
                      );
                    }
                  } catch (e) {
                    $("#uploadMessage").html(
                      '<span style="color:red">Erreur serveur</span>'
                    );
                  }
                },
                error: function (xhr) {
                  console.error("Erreur upload CV:", xhr.responseText);

                  // Vérifier si c'est une erreur de token expiré
                  if (isTokenExpiredError(xhr)) {
                    handleTokenExpiredError();
                    return;
                  }

                  let msg = "Erreur de connexion";
                  if (xhr.responseText) {
                    try {
                      const resp = JSON.parse(xhr.responseText);
                      if (resp.error) msg = resp.error;
                    } catch {}
                  }
                  $("#uploadMessage").html(
                    '<span style="color:red">' + msg + "</span>"
                  );
                },
              });
            });
          },
          "html"
        );
        break;
      case "#ModifierDescription":
        // Vérifier si l'utilisateur est connecté
        const username = localStorage.getItem("username");
        const access_token = localStorage.getItem("access_token");
        if (!username || !access_token) {
          showInfoModal(
            "Erreur",
            "Vous devez être connecté pour modifier votre description.",
            "error"
          );
          window.location.hash = "#login";
          return;
        }

        // Charger le template
        $.get(
          "template/ModifierDescription.tpl.html",
          function (template) {
            // Obtenir la description depuis le localStorage
            const currentDescription =
              localStorage.getItem("description") || "";
            console.log(
              "Description actuelle depuis localStorage:",
              currentDescription
            );

            // Rendre le template avec la description actuelle
            const rendered = Mustache.render(template, {
              description: currentDescription,
            });
            $("#my-content").html(rendered);

            // Adapter le label et le placeholder en fonction du rôle
            // Fonctions utilitaires : adapter le label et initialiser le compteur
            function adjustLabelByRole() {
              const role = (localStorage.getItem("role") || "").toLowerCase();
              const $label = $("#my-content").find(
                "label[for='descriptionInput']"
              );
              const $ta = $("#my-content").find("#descriptionInput");
              if (!$label.length || !$ta.length) return;

              if (role === "professor") {
                $label.text(
                  "Ecrivez une description pour vous présenter aux étudiants et vous mettre en valeur"
                );
                $ta.attr(
                  "placeholder",
                  "Présentez-vous, votre expérience, votre pédagogie ..."
                );
              } else if (role === "student") {
                $label.text(
                  "Ecrivez une description pour aider les professeurs à comprendre vos besoins"
                );
                $ta.attr(
                  "placeholder",
                  "Parlez de vos objectifs, votre niveau et vos attentes..."
                );
              } else {
                $label.text("Description");
                $ta.attr("placeholder", "Votre description...");
              }
            }

            function initDescCounter() {
              const $ta = $("#my-content").find("#descriptionInput");
              const $count = $("#my-content").find("#descCount");
              if (!$ta.length || !$count.length) return;
              function update() {
                $count.text($ta.val().length);
              }
              $ta.off("input", update).on("input", update);
              update();
            }

            // Appliquer
            adjustLabelByRole();
            initDescCounter();

            // Gestionnaire de clic pour la sauvegarde
            $("#descriptionText").on("click", function () {
              const newDescription = $("#descriptionInput").val().trim();

              console.log("Tentative de modification de la description", {
                descriptionLength: newDescription.length,
              });

              // Désactiver le bouton et montrer le spinner
              const $btn = $(this);
              $btn
                .prop("disabled", true)
                .html(
                  '<span class="spinner-border spinner-border-sm me-2"></span>Enregistrement...'
                );

              // Sauvegarder sur le serveur
              $.ajax({
                url: url + "/ModifierDescription.php",
                method: "POST",
                data: {
                  username: username,
                  access_token: access_token,
                  description: newDescription,
                },
                success: function (data) {
                  console.log("Réponse modification description:", data);
                  try {
                    const result = typeof data === "string" ? JSON.parse(data) : data;
                    if (result && result.success) {
                      // Log succès
                      console.log("Modification description réussie");

                      // Adapter le message selon le rôle
                      const role = (localStorage.getItem("role") || "").toLowerCase();
                      let successMsg;
                      if (role === "student") {
                        successMsg = result.message || "Description enregistrée.";
                      } else {
                        successMsg = (result.message || "Description enregistrée.") +
                          "\nUn administrateur va être notifié et pourra valider ou refuser ce contenu.";
                      }
                      showInfoModal("Succès", successMsg, "success");

                      // Mettre à jour localStorage
                      if (newDescription) {
                        localStorage.setItem("description", newDescription);
                        console.log("Description mise à jour dans localStorage");
                      }

                      window.location.hash = "#ModifierProfil";
                    } else {
                      // Log erreur serveur
                      console.warn("Erreur serveur:", result);

                      const err = (result && result.error) || "Erreur inconnue";
                      showInfoModal("Erreur", err, "error");
                    }
                  } catch (e) {
                    // Log erreur parsing
                    console.error(
                      "Erreur parsing réponse ModifierDescription:",
                      {
                        error: e,
                        response: data,
                      }
                    );

                    showInfoModal(
                      "Erreur",
                      "Réponse invalide du serveur.",
                      "error"
                    );
                  }
                },
                error: function (xhr, status, error) {
                  // Log erreur détaillée
                  console.error("Erreur modification description:", {
                    status: xhr.status,
                    statusText: xhr.statusText,
                    error: error,
                    response: xhr.responseText,
                  });

                  let errorMessage =
                    "Erreur lors de la mise à jour de la description.";

                  if (xhr.status === 0) {
                    errorMessage =
                      "Impossible de contacter le serveur. Vérifiez votre connexion.";
                  } else if (xhr.status === 401) {
                    errorMessage =
                      "Session expirée. Veuillez vous reconnecter.";
                    setTimeout(() => (window.location.hash = "#login"), 2000);
                  } else if (xhr.responseText) {
                    try {
                      const response = JSON.parse(xhr.responseText);
                      if (response.error) errorMessage = response.error;
                    } catch {}
                  }

                  showInfoModal("Erreur", errorMessage, "error");
                },
                complete: function () {
                  const $btn = $("#descriptionText");
                  $btn
                    .prop("disabled", false)
                    .html(
                      '<i class="fas fa-save me-2"></i>Enregistrer la description'
                    );

                  console.log("Requête modification description terminée");
                },
              });
            });
          },
          "html"
        );
        break;
      case "#Messagerie":
        $.get(
          "template/Messagerie.tpl.html",
          function (template) {
            $("#my-content").html(template);

            // DOM elements
            const conversationsList = $("#conversationsList");
            const messagesContainer = $("#messagesContainer");
            const currentConversationTitle = $("#currentConversationTitle");
            const messageInput = $("#messageInput");
            const sendBtn = $("#sendBtn");
            const messageTemplate = $("#message-template").html();

            // Gestion du bouton retour
            $("#back-to-conversations").on("click", function () {
              $("#chat-view").hide();
              $("#conversations-view").show();
              currentConversation = null;
              messageInput.prop("disabled", true);
              sendBtn.prop("disabled", true);
            });
            const conversationTemplate = $("#conversation-template").html();

            const username = localStorage.getItem("username");
            const access_token = localStorage.getItem("access_token");

            let currentConversation = null;

            // Charger la liste des conversations (extrait en fonction réutilisable)
            function updateUnreadBadge(conversations) {
              if (!Array.isArray(conversations)) return;
              // compter les conversations avec unreadCount > 0
              let total = 0;
              conversations.forEach((c) => {
                const uc = Number(c.unreadCount || 0);
                if (uc > 0) total += uc; // somme des messages non lus
              });
              const $badge = $("#unreadConversationsBadge");
              if (!$badge.length) return;
              if (total > 0) {
                $badge.text(total).show();
              } else {
                $badge.hide();
              }
            }

            // Fonction pour formater l'heure des conversations
            function formatConversationTime(timeStr) {
              if (!timeStr) return "";
              const P = window.ParisDate;
              if (!P.parse(timeStr)) return "";

              const todayKey = P.dayKey(new Date());
              const msgKey = P.dayKey(timeStr);

              if (msgKey === todayKey) {
                // Aujourd'hui : afficher juste l'heure
                return P.time(timeStr);
              } else {
                // Autre jour : afficher la date courte
                return P.fmt(timeStr, { day: "2-digit", month: "2-digit" });
              }
            }

            function loadConversations() {
              $.ajax({
                url: url + "/messagerie.php",
                method: "POST",
                data: { username, access_token },
                success: function (data) {
                  if (typeof data === "string") {
                    try {
                      data = JSON.parse(data);
                    } catch (e) {
                      console.error("JSON invalide:", data);
                      return;
                    }
                  }

                  const conversations = data.conversations || [];

                  // Sanitize conversations: ensure displayed other_user is not the current user
                  conversations.forEach(function (c) {
                    try {
                      if (!c) return;
                      // Normalize fields that may contain participant usernames
                      const other =
                        c.other_user || c.other_username || c.other || null;
                      // If the server returned the current username as other_user, try to pick the true other participant
                      if (other === username) {
                        if (c.student_username && c.prof_username) {
                          c.other_user =
                            c.student_username === username
                              ? c.prof_username
                              : c.student_username;
                        } else if (c.sender && c.receiver) {
                          c.other_user =
                            c.sender === username ? c.receiver : c.sender;
                        } else if (
                          Array.isArray(c.participants) &&
                          c.participants.length > 0
                        ) {
                          const found = c.participants.find(
                            (p) => p !== username
                          );
                          if (found) c.other_user = found;
                        } else if (
                          c.student_username &&
                          c.student_username !== username
                        ) {
                          c.other_user = c.student_username;
                        } else if (
                          c.prof_username &&
                          c.prof_username !== username
                        ) {
                          c.other_user = c.prof_username;
                        } else {
                          // Fallback: show placeholder instead of showing user's own name
                          c.other_user = "...";
                        }
                      }
                    } catch (e) {
                      console.warn(
                        "Erreur lors du traitement des conversations:",
                        e
                      );
                    }
                  });

                  // Ajouter le formatage intelligent du temps
                  conversations.forEach(function (c) {
                    c.smartTime = formatConversationTime(c.lastTime);
                    // Supprimer unreadCount si = 0 pour masquer la bulle rouge
                    if (c.unreadCount === 0 || c.unreadCount === "0") {
                      delete c.unreadCount;
                    }
                  });

                  const rendered = Mustache.render(conversationTemplate, {
                    conversations,
                  });
                  conversationsList.html(rendered);

                  // Mettre à jour le badge agrégé
                  updateUnreadBadge(conversations);

                  // click sur une conversation
                  conversationsList.find("li").on("click", function () {
                    const id = $(this).data("conversation-id"); // <- clé correcte
                    selectConversation(id);
                  });

                  // Si on arrive depuis "Mes contacts" avec un username cible, ouvrir la discussion automatiquement
                  try {
                    const target = String(
                      sessionStorage.getItem("messagerie_target_username") || ""
                    )
                      .toString()
                      .trim();
                    if (target) {
                      const targetNorm = target.toLowerCase();
                      let convId = null;
                      for (let i = 0; i < conversations.length; i++) {
                        const c = conversations[i];
                        const other = String(
                          c && c.other_user ? c.other_user : ""
                        )
                          .toString()
                          .trim();
                        if (other && other.toLowerCase() === targetNorm) {
                          convId =
                            Number(c.conversation_id || c.id || 0) || null;
                          break;
                        }
                      }

                      // Nettoyer la demande, même si on ne trouve pas
                      sessionStorage.removeItem("messagerie_target_username");

                      if (convId) {
                        selectConversation(convId);
                      }
                    }
                  } catch (e) {
                    console.warn("Auto-open conversation failed", e);
                  }
                },
                error: function (xhr, status, error) {
                  console.error("Erreur chargement conversations :", error);
                },
              });
            }

            // Chargement initial des conversations
            loadConversations();

            // 2️⃣ Charger les messages d’une conversation
            function selectConversation(conversationId) {
              // Passer à la vue conversation
              $("#conversations-view").hide();
              $("#chat-view").show();

              $.ajax({
                url: url + "/getMessages.php",
                method: "POST",
                data: { username, conversationId, access_token },
                success: function (messages) {
                  if (typeof messages === "string") {
                    try {
                      messages = JSON.parse(messages);
                    } catch (e) {
                      console.error("JSON invalide:", messages);
                      return;
                    }
                  }

                  messages = messages || [];
                  if (!Array.isArray(messages)) messages = [messages];

                  // Déterminer l'autre participant de manière robuste et
                  // insensible à la casse (certains messages peuvent avoir des
                  // sender/receiver avec des capitalisations différentes).
                  let otherUser = "...";
                  try {
                    const usernameNorm = (username || "")
                      .toString()
                      .trim()
                      .toLowerCase();

                    // Collecter participants originaux et leur forme normalisée
                    const participants = new Map(); // map original -> normalized
                    messages.forEach((m) => {
                      if (m && m.sender)
                        participants.set(
                          m.sender,
                          m.sender.toString().trim().toLowerCase()
                        );
                      if (m && m.receiver)
                        participants.set(
                          m.receiver,
                          m.receiver.toString().trim().toLowerCase()
                        );
                    });

                    // Chercher un participant dont la forme normalisée diffère du username
                    for (const [orig, norm] of participants.entries()) {
                      if (norm !== usernameNorm) {
                        otherUser = orig;
                        break;
                      }
                    }

                    // Si toujours pas trouvé, essayer fallback sur premier message en comparant insensible à la casse
                    if (
                      (otherUser === "..." || !otherUser) &&
                      messages.length > 0
                    ) {
                      const m0 = messages[0];
                      const s = (m0.sender || "").toString().trim();
                      const r = (m0.receiver || "").toString().trim();
                      if (
                        s.toLowerCase() === usernameNorm &&
                        r.toLowerCase() !== usernameNorm
                      ) {
                        otherUser = r;
                      } else if (
                        r.toLowerCase() === usernameNorm &&
                        s.toLowerCase() !== usernameNorm
                      ) {
                        otherUser = s;
                      } else if (s.toLowerCase() !== usernameNorm) {
                        otherUser = s;
                      } else if (r.toLowerCase() !== usernameNorm) {
                        otherUser = r;
                      }
                    }
                  } catch (e) {
                    console.warn(
                      "Impossible de déterminer l'autre utilisateur:",
                      e
                    );
                    otherUser = "...";
                  }

                  console.log("Autre utilisateur :", otherUser);
                  currentConversation = {
                    id: conversationId,
                    user: otherUser,
                    messages: messages,
                  };

                  currentConversationTitle.text(
                    `Conversation avec ${currentConversation.user}`
                  );
                  messageInput.prop("disabled", false);
                  sendBtn.prop("disabled", false);
                  renderMessages();
                  // Après avoir chargé les messages, rafraîchir la liste des conversations
                  // pour mettre à jour les badges/unread counts côté client
                  try {
                    loadConversations();
                  } catch (e) {
                    console.warn("Impossible de rafraîchir conversations:", e);
                  }
                },
                error: function (xhr, status, error) {
                  console.error("Erreur chargement messages :", error);
                },
              });
            }

            // 3️⃣ Afficher les messages avec Mustache
            function renderMessages() {
              messagesContainer.empty();
              if (
                !currentConversation ||
                !Array.isArray(currentConversation.messages)
              )
                return;

              // Trouver le dernier message qui est lu et envoyé par l'utilisateur actuel
              let lastReadMessageId = null;
              for (
                let i = currentConversation.messages.length - 1;
                i >= 0;
                i--
              ) {
                const msg = currentConversation.messages[i];
                if (msg.sender === username && msg.is_read === "1") {
                  lastReadMessageId = msg.id;
                  break;
                }
              }

              // Fonction pour formater intelligemment les timestamps
              function formatSmartTimestamp(dateStr) {
                const P = window.ParisDate;
                if (!P.parse(dateStr)) return "";

                const todayKey = P.dayKey(new Date());
                const yesterdayKey = P.dayKey(
                  new Date(Date.now() - 24 * 60 * 60 * 1000)
                );
                const msgKey = P.dayKey(dateStr);

                if (msgKey === todayKey) {
                  return P.time(dateStr);
                } else if (msgKey === yesterdayKey) {
                  return "Hier " + P.time(dateStr);
                } else {
                  return (
                    P.fmt(dateStr, { day: "2-digit", month: "2-digit" }) +
                    " " +
                    P.time(dateStr)
                  );
                }
              }

              // Fonction pour obtenir la date du message (gère différents noms de champs)
              function getMessageDate(msg) {
                return msg.sent_at || msg.time || msg.timestamp || msg.date;
              }

              // Fonction pour déterminer si on doit afficher un timestamp
              function shouldShowTimestamp(currentMsg, previousMsg) {
                if (!previousMsg) return true; // Premier message

                const currentDateStr = getMessageDate(currentMsg);
                const previousDateStr = getMessageDate(previousMsg);

                if (!currentDateStr || !previousDateStr) return false; // Pas de date valide

                const P = window.ParisDate;
                const currentTime = P.instant(currentDateStr);
                const previousTime = P.instant(previousDateStr);

                if (
                  !currentTime ||
                  !previousTime ||
                  isNaN(currentTime.getTime()) ||
                  isNaN(previousTime.getTime())
                )
                  return false; // Date invalide

                // Vérifier si on change de jour (à Paris)
                if (P.dayKey(currentDateStr) !== P.dayKey(previousDateStr)) {
                  return true; // Nouveau jour
                }

                const timeDiff = (currentTime - previousTime) / (1000 * 60); // Différence en minutes
                return timeDiff > 15; // Afficher si plus de 15 minutes d'écart
              }

              // Fonction pour déterminer le type de timestamp à afficher
              function getTimestampType(currentMsg, previousMsg) {
                if (!previousMsg) return "date"; // Premier message = date complète pour test

                const currentDateStr = getMessageDate(currentMsg);
                const previousDateStr = getMessageDate(previousMsg);

                if (!currentDateStr || !previousDateStr) return "time";

                const P = window.ParisDate;
                if (!P.parse(currentDateStr) || !P.parse(previousDateStr))
                  return "time";

                // Vérifier si on change de jour (à Paris)
                if (P.dayKey(currentDateStr) !== P.dayKey(previousDateStr)) {
                  return "date"; // Nouveau jour = date complète
                }

                return "time"; // Même jour = juste l'heure
              }

              // Fonction pour formater la date complète en français
              function formatDateFr(dateStr) {
                if (!dateStr) return "";
                const P = window.ParisDate;
                if (!P.parse(dateStr)) return "";

                const datePart = P.date(dateStr);
                const timePart = P.time(dateStr);

                return `${datePart} à ${timePart}`;
              }

              const messageTemplate = $("#message-template").html();
              const timestampTemplate = $("#timestamp-template").html();

              currentConversation.messages.forEach((msg, index) => {
                // Afficher timestamp si nécessaire
                if (
                  shouldShowTimestamp(
                    msg,
                    currentConversation.messages[index - 1]
                  )
                ) {
                  const timestampType = getTimestampType(
                    msg,
                    currentConversation.messages[index - 1]
                  );
                  let timestampText;

                  if (timestampType === "date") {
                    timestampText = formatDateFr(getMessageDate(msg));
                  } else {
                    timestampText = formatSmartTimestamp(getMessageDate(msg));
                  }

                  const timestampHtml = Mustache.render(timestampTemplate, {
                    timestamp: timestampText,
                  });
                  messagesContainer.append(timestampHtml);
                }

                const rendered = Mustache.render(messageTemplate, {
                  content: msg.content,
                  showRead:
                    msg.sender.toLowerCase() === username.toLowerCase() &&
                    msg.id === lastReadMessageId,
                  alignment:
                    msg.sender.toLowerCase() === username.toLowerCase()
                      ? "justify-content-end"
                      : "justify-content-start",
                  color:
                    msg.sender.toLowerCase() === username.toLowerCase()
                      ? "bg-primary text-white"
                      : "bg-secondary text-white",
                });
                messagesContainer.append(rendered);
              });
              messagesContainer.scrollTop(messagesContainer[0].scrollHeight);
            }

            // 4️⃣ Envoyer un message
            sendBtn.on("click", function () {
              const content = messageInput.val().trim();
              if (!content || !currentConversation) return;

              $.ajax({
                url: url + "/sendMessage.php",
                method: "POST",
                data: {
                  conversationId: currentConversation.id,
                  sender: username,
                  content,
                  access_token,
                },
                success: function (newMessage) {
                  if (typeof newMessage === "string") {
                    try {
                      newMessage = JSON.parse(newMessage);
                    } catch (e) {
                      console.error("JSON invalide:", newMessage);
                      return;
                    }
                  }

                  // Assurer que newMessage est un tableau avec un message
                  if (Array.isArray(newMessage)) {
                    currentConversation.messages.push(...newMessage);
                  } else {
                    currentConversation.messages.push(newMessage);
                  }

                  messageInput.val("");
                  renderMessages();
                },
                error: function (xhr, status, error) {
                  console.error("Erreur lors de l’envoi du message :", error);
                },
              });
            });

            // 5️⃣ Envoyer message avec Entrée
            messageInput.on("keypress", function (e) {
              if (e.key === "Enter") {
                e.preventDefault();
                sendBtn.click();
              }
            });
          },
          "html"
        );
        break;
      case "#APropos":
        $.get(
          "template/APropos.tpl.html",
          function (template) {
            $("#my-content").html(template);
          },
          "html"
        );
        break;
      case "#Legal":
        $.get(
          "template/Legal.tpl.html",
          function (template) {
            $("#my-content").html(template);
          },
          "html"
        );
        break;
      default:
        if (giverole() == "professor") {
          $.get(
            "template/pindex.tpl.html",
            function (template) {
              $("#my-content").html(template);
              afficherMessageCréationdeCompte();
            },
            "html"
          );
        } else if (giverole() == "student") {
          $.get(
            "template/sindex.tpl.html",
            function (template) {
              $("#my-content").html(template);
              afficherMessageCréationdeCompte();
            },
            "html"
          );
        } else {
          $.get(
            "template/index.tpl.html",
            function (template) {
              $("#my-content").html(template);
            },
            "html"
          );
        }
        break;
    }
  }

  function giverole() {
    return localStorage.getItem("role") || null;
  }

  function filterAccordion() {
    const textFilter = normalizeText($("#accordionSearch").val());
    const selectedMatieres = $(
      "#matieresFilterForm input[type=checkbox]:checked"
    )
      .map(function () {
        return normalizeText(this.value);
      })
      .get();

    const selectedFormats = $("#formatFilterForm input[type=checkbox]:checked")
      .map(function () {
        return normalizeText(this.value);
      })
      .get();

    $(".accordion-item").each(function () {
      const $item = $(this);
      // Utiliser uniquement le prénom pour le filtrage
      const profilAttr = $item.attr("data-profil") || "";
      const firstNameAttr = $item.attr("data-firstname") || "";
      const firstNameRaw = firstNameAttr || profilAttr.split(/\s+/)[0] || "";
      const profil = normalizeText(firstNameRaw);

      // Seuil adaptatif pour fuzzy matching:
      // - proche de 2 pour les fautes mineures
      // - plus tolérant si la requête est courte vs prénom long (ex: "krr" vs "kristen")
      const lengthDiff = Math.max(
        0,
        profil.length - (textFilter ? textFilter.length : 0)
      );
      const threshold = Math.min(4, Math.max(2, lengthDiff + 1));

      // Vérifier si le texte filtre correspond (sur le seul prénom)
      const textMatch =
        !textFilter ||
        profil.includes(textFilter) ||
        levenshtein(profil, textFilter) <= threshold;

      // Si le texte ne correspond pas au prénom, cacher l'accordion
      if (!textMatch) {
        $item.hide();
        return;
      }

      // Sinon, filtrer les cours individuels
      let hasVisibleCourse = false;

      $item.find(".course-item").each(function () {
        const $courseItem = $(this);
        const courseFormat = normalizeText(
          $courseItem.data("format") || "presentiel"
        );
        const courseName = normalizeText($courseItem.data("course") || "");

        // Vérifier le filtre de matière
        const matieresMatch =
          selectedMatieres.length === 0 ||
          selectedMatieres.some((m) => courseName.includes(m));

        // Vérifier le filtre de format
        const formatMatch =
          selectedFormats.length === 0 ||
          selectedFormats.includes(courseFormat);

        if (matieresMatch && formatMatch) {
          $courseItem.show();
          hasVisibleCourse = true;
        } else {
          $courseItem.hide();
        }
      });

      // Afficher/cacher l'accordion entier selon s'il a des cours visibles
      if (textMatch && hasVisibleCourse) {
        $item.show();
      } else {
        $item.hide();
      }
    });
  }

  // Attacher les événements
  function addAccordionFilter() {
    $("#accordionSearch").off("input").on("input", filterAccordion);
    $("#matieresFilterForm input[type=checkbox]")
      .off("change")
      .on("change", filterAccordion);
    $("#formatFilterForm input[type=checkbox]")
      .off("change")
      .on("change", filterAccordion);
  }

  function addFormatFilter() {
    // Les checkboxes sont déjà dans le template, on n'a qu'à attacher les événements
    addAccordionFilter();
  }

  function addMatieresFilter() {
    const matieresList =
      JSON.parse(sessionStorage.getItem("liste_matieres")) || [];
    const $form = $("#matieresFilterForm");
    $form.empty();

    matieresList.forEach((matiere) => {
      const id = `matiere-${matiere.replace(/\s+/g, "")}`;
      const checkbox = `
          <div class="form-check">
            <input class="form-check-input" type="checkbox" value="${normalizeText(
              matiere
            )}" id="${id}">
            <label class="form-check-label" for="${id}">${matiere}</label>
          </div>
        `;
      $form.append(checkbox);
    });

    // Attacher le filtre après création
    addAccordionFilter();
  }

  function normalizeText(str) {
    return str
      .toLowerCase() // minuscules
      .normalize("NFD") // décompose les accents
      .replace(/[\u0300-\u036f]/g, "") // retire les accents
      .replace(/\s+/g, ""); // supprime tous les espaces (trim() devient inutile après)
  }

  function levenshtein(a, b) {
    const matrix = Array.from({ length: a.length + 1 }, (_, i) =>
      Array(b.length + 1).fill(0)
    );

    for (let i = 0; i <= a.length; i++) matrix[i][0] = i;
    for (let j = 0; j <= b.length; j++) matrix[0][j] = j;

    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        matrix[i][j] = Math.min(
          matrix[i - 1][j] + 1,
          matrix[i][j - 1] + 1,
          matrix[i - 1][j - 1] + cost
        );
      }
    }
    return matrix[a.length][b.length];
  }
  function sortByPrice(order = "asc") {
    const $container = $("#accordionExample");
    const $items = $container.children(".accordion-item").get();
    $items.sort(function (a, b) {
      const pricesA = ($(a).attr("data-price") || "")
        .split(",")
        .map((p) => parseFloat(p.trim().replace(",", ".")))
        .filter((p) => !isNaN(p));
      const pricesB = ($(b).attr("data-price") || "")
        .split(",")
        .map((p) => parseFloat(p.trim().replace(",", ".")))
        .filter((p) => !isNaN(p));
      const minA = Math.min(...pricesA);
      const minB = Math.min(...pricesB);
      if (order === "asc") {
        return minA - minB;
      } else {
        return minB - minA;
      }
    });
    $container.append($items);
  }

  // Fonction pour gérer la modification d'un cours
  window.modifierCours = function (id, course, tarif, forme_cours) {
    // Stocker les informations dans sessionStorage
    sessionStorage.setItem("coursID", id);
    sessionStorage.setItem("coursName", course);
    sessionStorage.setItem("coursTarif", tarif);
    sessionStorage.setItem("coursFormeCours", forme_cours || "présentiel");

    // Rediriger vers la page de modification
    window.location.hash = "#pModifierCours";
  };

  // Fonctions pour gérer les disponibilités
  window.modifierPlanning = function (id, day, startTime, endTime) {
    // Stocker les informations dans sessionStorage
    sessionStorage.setItem("planningID", id);
    sessionStorage.setItem("planningDay", day);
    sessionStorage.setItem("planningStartTime", startTime);
    sessionStorage.setItem("planningEndTime", endTime);

    // Rediriger vers la page de modification
    window.location.hash = "#ModifierDisponibilite";
  };

  window.supprimerPlanning = function (id, day, startTime, endTime) {
    // Remplir les détails dans le modal
    $("#planningDetailsToDelete").text(`${day} de ${startTime} à ${endTime}`);

    // Stocker les données pour la suppression
    $("#confirmDeletePlanningBtn").data("planningId", id);
    $("#confirmDeletePlanningBtn").data("day", day);
    $("#confirmDeletePlanningBtn").data("startTime", startTime);
    $("#confirmDeletePlanningBtn").data("endTime", endTime);

    // Afficher le modal
    $("#confirmDeletePlanningModal").modal("show");
  };

  // Gestionnaire pour le bouton de confirmation de suppression
  $(document).on("click", "#confirmDeletePlanningBtn", function () {
    const id = $(this).data("planningId");
    const day = $(this).data("day");
    const startTime = $(this).data("startTime");
    const endTime = $(this).data("endTime");

    var accessToken = localStorage.getItem("access_token");
    if (!accessToken) {
      $("#confirmDeletePlanningModal").modal("hide");
      $("#successMessage").text(
        "Vous devez être connecté pour supprimer une disponibilité."
      );
      $("#successModal .modal-header")
        .removeClass("bg-success")
        .addClass("bg-danger");
      $("#successModal .modal-title").html(
        '<i class="bi bi-exclamation-triangle me-2"></i>Erreur'
      );
      $("#successModal .btn").removeClass("btn-success").addClass("btn-danger");
      $("#successModal").modal("show");
      return;
    }

    // Désactiver le bouton pendant la requête
    $(this)
      .prop("disabled", true)
      .html(
        '<span class="spinner-border spinner-border-sm me-2"></span>Suppression...'
      );

    // Appel AJAX pour supprimer
    $.ajax({
      url: url + "/supprimerDisponibilite.php",
      method: "POST",
      data: {
        planningID: id,
        access_token: accessToken,
      },
      success: function (response) {
        try {
          const result =
            typeof response === "string" ? JSON.parse(response) : response;

          // Fermer le modal de confirmation
          $("#confirmDeletePlanningModal").modal("hide");

          if (result.success) {
            // Afficher le modal de succès
            $("#successMessage").text("Disponibilité supprimée avec succès !");
            $("#successModal .modal-header")
              .removeClass("bg-danger")
              .addClass("bg-success");
            $("#successModal .modal-title").html(
              '<i class="bi bi-check-circle me-2"></i>Succès'
            );
            $("#successModal .btn")
              .removeClass("btn-danger")
              .addClass("btn-success");
            $("#successModal").modal("show");

            // Recharger la page après fermeture du modal
            $("#successModal").on("hidden.bs.modal", function () {
              let role = giverole();
              if (role == "professor") {
                window.location.hash = "#pMesCours";
              } else {
                window.location.hash = "#sMesPreferences";
              }
              route();
            });
          } else {
            // Afficher l'erreur dans le modal
            $("#successMessage").text(
              "Erreur: " + (result.error || "Erreur inconnue")
            );
            $("#successModal .modal-header")
              .removeClass("bg-success")
              .addClass("bg-danger");
            $("#successModal .modal-title").html(
              '<i class="bi bi-exclamation-triangle me-2"></i>Erreur'
            );
            $("#successModal .btn")
              .removeClass("btn-success")
              .addClass("btn-danger");
            $("#successModal").modal("show");
          }
        } catch (e) {
          $("#confirmDeletePlanningModal").modal("hide");
          $("#successMessage").text("Erreur de réponse du serveur");
          $("#successModal .modal-header")
            .removeClass("bg-success")
            .addClass("bg-danger");
          $("#successModal .modal-title").html(
            '<i class="bi bi-exclamation-triangle me-2"></i>Erreur'
          );
          $("#successModal .btn")
            .removeClass("btn-success")
            .addClass("btn-danger");
          $("#successModal").modal("show");
        }
      },
      error: function (xhr, status, error) {
        $("#confirmDeletePlanningModal").modal("hide");
        $("#successMessage").text("Erreur de connexion: " + error);
        $("#successModal .modal-header")
          .removeClass("bg-success")
          .addClass("bg-danger");
        $("#successModal .modal-title").html(
          '<i class="bi bi-exclamation-triangle me-2"></i>Erreur'
        );
        $("#successModal .btn")
          .removeClass("btn-success")
          .addClass("btn-danger");
        $("#successModal").modal("show");
      },
      complete: function () {
        // Réactiver le bouton
        $("#confirmDeletePlanningBtn")
          .prop("disabled", false)
          .html('<i class="bi bi-trash3 me-2"></i>Supprimer');
      },
    });
  });

  // Fonction pour supprimer une inscription d'étudiant (annuler demande)
  window.supprimerInscription = function (id, course, profName) {
    showConfirmModal(
      "Annuler la demande",
      `<div class="text-center">
        <i class="fas fa-times-circle fa-3x text-warning mb-3"></i>
        <p>Voulez-vous <strong>annuler</strong> votre demande pour :</p>
        <div class="card">
          <div class="card-body">
            <h6 class="card-title text-primary">${course}</h6>
            <p class="card-text">Professeur : <strong>${profName}</strong></p>
          </div>
        </div>
      </div>`,
      function () {
        var accessToken = localStorage.getItem("access_token");
        var username = localStorage.getItem("username");
        if (!accessToken) {
          showInfoModal(
            "Connexion requise",
            "Vous devez être connecté pour annuler une demande de cours.",
            "warning"
          );
          return;
        }

        $.ajax({
          url: url + "/sAnnulerDemande.php",
          method: "POST",
          global: false,
          headers: {
            Authorization: "Bearer " + accessToken,
          },
          data: {
            inscription_id: id,
            username: username,
            access_token: accessToken,
          },
          success: function (response) {
            try {
              const result =
                typeof response === "string" ? JSON.parse(response) : response;
              if (result.success) {
                showInfoModal(
                  "Demande annulée",
                  result.message || "Demande annulée avec succès !",
                  "success"
                );
                // Recharger la page
                window.location.hash = "#sDemandesCours";
                route();
              } else {
                showInfoModal(
                  "Erreur",
                  result.error || "Erreur inconnue",
                  "error"
                );
              }
            } catch (e) {
              showInfoModal("Erreur", "Erreur de réponse du serveur", "error");
            }
          },
          error: function (xhr, status, error) {
            // Essayer de parser le message d'erreur du serveur
            let errorMsg = error || "Erreur de connexion";
            try {
              if (xhr.responseText) {
                const response = JSON.parse(xhr.responseText);
                errorMsg = response.error || errorMsg;
              }
            } catch (e) {
              // Ignorer l'erreur de parsing
            }

            if (xhr.status === 401) {
              showInfoModal("Erreur d'authentification", errorMsg, "error");
            } else {
              showInfoModal("Erreur", errorMsg, "error");
            }
          },
        });
      },
      "Confirmer l'annulation",
      "Conserver ma demande"
    );
  };

  // Fonction pour envoyer un message concernant une demande de cours
  window.envoyerMessageDemande = function (id, course, profName) {
    showInputModal(
      "Envoyer un message",
      `<div class="text-center mb-3">
        <i class="fas fa-envelope fa-2x text-primary mb-2"></i>
        <p>Envoyer un message au professeur <strong>${profName}</strong></p>
        <p class="text-muted small">Concernant : ${course}</p>
      </div>`,
      "Votre message...",
      function (message) {
        if (message && message.trim()) {
          var accessToken = localStorage.getItem("access_token");
          if (!accessToken) {
            showInfoModal(
              "Connexion requise",
              "Vous devez être connecté pour envoyer un message.",
              "warning"
            );
            return;
          }

          $.ajax({
            url: url + "/sMessageDemande.php",
            method: "POST",
            headers: {
              Authorization: "Bearer " + accessToken,
              "Content-Type": "application/json",
            },
            data: JSON.stringify({
              inscription_id: id,
              message: message.trim(),
            }),
            success: function (response) {
              try {
                const result =
                  typeof response === "string"
                    ? JSON.parse(response)
                    : response;
                if (result.success) {
                  showInfoModal(
                    "Message envoyé",
                    result.message || "Message envoyé avec succès !",
                    "success"
                  );
                } else {
                  showInfoModal(
                    "Erreur",
                    result.error || "Erreur inconnue",
                    "error"
                  );
                }
              } catch (e) {
                showInfoModal(
                  "Erreur",
                  "Erreur de réponse du serveur",
                  "error"
                );
              }
            },
            error: function (xhr, status, error) {
              showInfoModal("Erreur de connexion", error, "error");
            },
          });
        }
      }
    );
  };

  // Fonctions pour gérer les demandes de cours côté professeur
  window.approuverDemande = function (id, course, username) {
    showConfirmModal(
      "Approuver la demande",
      `<div class="text-center">
        <i class="fas fa-thumbs-up fa-3x text-success mb-3"></i>
        <p>Voulez-vous <strong>approuver</strong> la demande de :</p>
        <div class="card">
          <div class="card-body">
            <h6 class="card-title text-primary">${username}</h6>
            <p class="card-text">Cours : <strong>${course}</strong></p>
          </div>
        </div>
      </div>`,
      function () {
        var accessToken = localStorage.getItem("access_token");
        if (!accessToken) {
          showInfoModal(
            "Connexion requise",
            "Vous devez être connecté pour approuver une demande.",
            "warning"
          );
          return;
        }

        $.ajax({
          url: url + "/pDemandesCours.php",
          method: "POST", // Utiliser POST au lieu de PUT
          data: {
            access_token: accessToken,
            inscription_id: id,
            action: "approve",
            _method: "PUT", // Indiquer que c'est une requête PUT
          },
          success: function (response) {
            try {
              const result =
                typeof response === "string" ? JSON.parse(response) : response;
              if (result.success) {
                // Construire message d'information incluant le statut d'email
                let emailMsg = "";
                if (result.email_notification) {
                  if (result.email_notification.success) {
                    emailMsg =
                      '<p class="mb-0 text-success">Un email a été envoyé à l\'élève.</p>';
                  } else if (
                    result.email_notification.error ===
                    "email_notification_not_attempted"
                  ) {
                    emailMsg =
                      '<p class="mb-0 text-warning">Notification par email non tentée.</p>';
                  } else {
                    const err =
                      result.email_notification.error ||
                      "Erreur lors de l'envoi de l'email";
                    emailMsg = `<p class="mb-0 text-danger">Impossible d\'envoyer l'email: ${err}</p>`;
                  }
                }

                showInfoModal(
                  "Succès",
                  `${
                    result.message || "Demande approuvée avec succès !"
                  }<br/>${emailMsg}`,
                  "success"
                );

                // Recharger la page
                window.location.hash = "#pDemandesCours";
                route();
              } else {
                showInfoModal(
                  "Erreur",
                  result.error || "Erreur inconnue",
                  "error"
                );
              }
            } catch (e) {
              showInfoModal("Erreur", "Erreur de réponse du serveur", "error");
            }
          },
          error: function (xhr, status, error) {
            showInfoModal("Erreur de connexion", error, "error");
          },
        });
      },
      "Approuver",
      "Annuler"
    );
  };

  window.rejeterDemande = function (id, course, username) {
    showConfirmModal(
      "Rejeter la demande",
      `<div class="text-center">
        <i class="fas fa-times-circle fa-3x text-danger mb-3"></i>
        <p>Voulez-vous <strong>rejeter</strong> la demande de :</p>
        <div class="card">
          <div class="card-body">
            <h6 class="card-title text-primary">${username}</h6>
            <p class="card-text">Cours : <strong>${course}</strong></p>
          </div>
        </div>
      </div>`,
      function () {
        var accessToken = localStorage.getItem("access_token");
        if (!accessToken) {
          showInfoModal(
            "Connexion requise",
            "Vous devez être connecté pour rejeter une demande.",
            "warning"
          );
          return;
        }

        $.ajax({
          url: url + "/pDemandesCours.php",
          method: "POST", // Utiliser POST au lieu de PUT
          data: {
            access_token: accessToken,
            inscription_id: id,
            action: "reject",
            _method: "PUT", // Indiquer que c'est une requête PUT
          },
          success: function (response) {
            try {
              const result =
                typeof response === "string" ? JSON.parse(response) : response;
              if (result.success) {
                // Construire message d'information incluant le statut d'email
                let emailMsg = "";
                if (result.email_notification) {
                  if (result.email_notification.success) {
                    emailMsg =
                      '<p class="mb-0 text-success">Un email a été envoyé à l\'élève.</p>';
                  } else if (
                    result.email_notification.error ===
                    "email_notification_not_attempted"
                  ) {
                    emailMsg =
                      '<p class="mb-0 text-warning">Notification par email non tentée.</p>';
                  } else {
                    const err =
                      result.email_notification.error ||
                      "Erreur lors de l'envoi de l'email";
                    emailMsg = `<p class="mb-0 text-danger">Impossible d\'envoyer l'email: ${err}</p>`;
                  }
                }

                showInfoModal(
                  "Demande rejetée",
                  `${result.message || "Demande rejetée !"}<br/>${emailMsg}`,
                  "info"
                );
                // Recharger la page
                window.location.hash = "#pDemandesCours";
                route();
              } else {
                showInfoModal(
                  "Erreur",
                  result.error || "Erreur inconnue",
                  "error"
                );
              }
            } catch (e) {
              console.error("Erreur parsing JSON (rejeter):", e);
              console.error("Response text:", response);
              showInfoModal(
                "Erreur",
                "Erreur de réponse du serveur: " + e.message,
                "error"
              );
            }
          },
          error: function (xhr, status, error) {
            console.error("Erreur AJAX rejeter:", xhr, status, error);
            console.error("Response:", xhr.responseText);
            showInfoModal(
              "Erreur de connexion",
              `Erreur ${xhr.status}: ${xhr.responseText || error}`,
              "error"
            );
          },
        });
      },
      "Rejeter",
      "Annuler"
    );
  };

  window.repondreMessage = function (id, course, username) {
    showInputModal(
      "Répondre à la demande",
      `<div class="text-center mb-3">
        <i class="fas fa-envelope fa-2x text-primary mb-2"></i>
        <p>Envoyer un message à <strong>${username}</strong></p>
        <p class="text-muted small">Concernant : ${course}</p>
      </div>`,
      "Votre message...",
      function (message) {
        if (message && message.trim()) {
          // Pour l'instant, on simule l'envoi de message
          showInfoModal(
            "Message envoyé",
            `Message envoyé à ${username} : "${message.trim()}"`,
            "success"
          );
        }
      }
    );
  };

  // --- Gestion complète des créneaux côté professeur (pDemandesCours) ---
  let profCurrentRequestId = null;
  let profCurrentStudentUsername = null;
  let profSelectedTimeSlots = [];
  let profSelectedCalendarDate = null;
  let profStudentAvailability = [];

  // Voir les créneaux proposés (définition globale, alignée sur le template)
  window.viewProposedSlots = function (requestId, courseName, studentUsername) {
    const accessToken = localStorage.getItem("access_token");
    if (!accessToken) {
      showInfoModal(
        "Connexion requise",
        "Vous devez être connecté pour voir les créneaux proposés.",
        "warning"
      );
      return;
    }

    profCurrentRequestId = requestId;
    profCurrentStudentUsername = studentUsername;

    const modalEl = document.getElementById("timeSlotsResponseModal");
    const contentEl = document.getElementById("proposedSlotsContent");
    if (contentEl) {
      contentEl.innerHTML = `<div class="d-flex align-items-center"><div class="spinner-border text-primary me-2" role="status"><span class="visually-hidden">Loading...</span></div> Chargement des créneaux...</div>`;
    }

    $.ajax({
      url: url + "/negotiateTimeSlots.php",
      method: "GET",
      data: { access_token: accessToken, request_id: requestId },
      success: function (response) {
        let data;
        try {
          data = typeof response === "string" ? JSON.parse(response) : response;
        } catch (e) {
          data = response;
        }
        if (!data || data.error) {
          showInfoModal(
            "Erreur",
            (data && data.error) || "Impossible de charger les créneaux",
            "error"
          );
          return;
        }

        displayProposedSlots(data, courseName, studentUsername);

        if (modalEl) {
          bootstrap.Modal.getOrCreateInstance(modalEl).show();
        }

        markProposalsAsRead(requestId);
        attachCounterProposeHandler(data);
      },
      error: function (xhr) {
        if (isTokenExpiredError(xhr)) {
          handleTokenExpiredError();
          return;
        }
        showInfoModal(
          "Erreur",
          "Erreur de connexion: " + (xhr.responseText || xhr.statusText),
          "error"
        );
      },
    });
  };

  function markProposalsAsRead(requestId) {
    const accessToken = localStorage.getItem("access_token");
    if (!accessToken) return;

    $.ajax({
      url: url + "/negotiateTimeSlots.php",
      method: "POST",
      data: {
        access_token: accessToken,
        action: "mark_proposals_read",
        request_id: requestId,
      },
      complete: function () {
        const courseCard = document.querySelector(
          `[data-demande-id="${requestId}"]`
        );
        if (courseCard) {
          const badge = courseCard
            .closest(".alert")
            ?.querySelector(".slot-unread-badge");
          if (badge) badge.remove();
        }
        updateSlotBadgeFromDom("profSlotsBadge");
      },
    });
  }

  function displayProposedSlots(data, courseName, studentUsername) {
    const container = document.getElementById("proposedSlotsContent");
    if (!container) return;

    const studentSlots = (data.slots || [])
      .filter((s) => s.proposed_by === "student")
      .slice(0, 3);
    const professorSlots = (data.slots || [])
      .filter((s) => s.proposed_by === "professor")
      .slice(0, 3);

    let html = `<h6>Cours: <strong>${courseName || ""}</strong></h6>`;
    if (data.request) {
      const sfn = data.request.student_first_name || "";
      const sln = data.request.student_last_name || "";
      html += `<h6>Élève: <strong>${sfn} ${sln}</strong></h6>`;
    }
    html += `<hr>`;

    const formatDate = (slot) => {
      const s = (slot.slot_date || "") + " " + (slot.slot_time || "");
      return {
        dateFormatted: window.ParisDate.date(s),
        timeFormatted: window.ParisDate.time(s),
      };
    };

    if (studentSlots.length) {
      html += `<h6 class="mb-3"><i class="fas fa-user text-primary me-2"></i>Créneaux proposés par l'élève:</h6>`;
      studentSlots.forEach((slot, index) => {
        const { dateFormatted, timeFormatted } = formatDate(slot);
        html += `
          <div class="time-slot-card" onclick="acceptSlot(${ 
            slot.id 
          }, '${slot.slot_date}', '${slot.slot_time}', '${dateFormatted}', '${timeFormatted}')">
            <div class="d-flex justify-content-between align-items-center">
              <div>
                <strong>Créneau ${index + 1}</strong><br>
                <i class="fas fa-calendar me-2"></i>${dateFormatted}<br>
                <i class="fas fa-clock me-2"></i>${timeFormatted}
              </div>
              <button class="btn btn-success btn-sm" onclick="event.stopPropagation(); acceptSlot(${ 
                slot.id 
              }, '${slot.slot_date}', '${slot.slot_time}', '${dateFormatted}', '${timeFormatted}')">
                <i class="fas fa-check"></i> Accepter
              </button>
            </div>
          </div>
        `;
      });
    }

    if (professorSlots.length) {
      html += `<hr><h6 class="mb-3 text-muted"><i class="fas fa-chalkboard-teacher me-2"></i>Vos derniers créneaux proposés:</h6>`;
      professorSlots.forEach((slot, index) => {
        const { dateFormatted, timeFormatted } = formatDate(slot);
        html += `
          <div class="time-slot-card" style="opacity: 0.7;">
            <div>
              <strong>Créneau ${index + 1}</strong><br>
              <i class="fas fa-calendar me-2"></i>${dateFormatted}<br>
              <i class="fas fa-clock me-2"></i>${timeFormatted}
              <span class="badge bg-info ms-2">En attente de réponse</span>
            </div>
          </div>
        `;
      });
    }

    container.innerHTML = html;
  }

  window.acceptSlot = function (slotId, rawDate, rawTime, dateFormatted, timeFormatted) {
    // Guard: block accepting fully expired slots (end-time passed)
    try {
      if (rawDate && rawTime) {
        const start = window.ParisDate.instant(rawDate + " " + rawTime);
        if (start && !isNaN(start.getTime())) {
          const end = new Date(start.getTime() + 60 * 60000);
          const now = new Date();
          if (now >= end) {
            showInfoModal(
              "Créneau expiré",
              "Ce créneau est entièrement dépassé. Proposez un nouveau créneau au même élève via ‘Proposer un créneau’.",
              "warning"
            );
            return;
          }
        }
      }
    } catch (e) {
      // If parsing fails, fall through to normal confirm flow
    }
    const confirmLabel = document.getElementById("confirmModalLabel");
    const confirmBody = document.getElementById("confirmModalBody");
    const confirmBtn = document.getElementById("confirmModalConfirm");
    const confirmModalEl = document.getElementById("confirmModal");

    if (!confirmLabel || !confirmBody || !confirmBtn || !confirmModalEl) {
      performAcceptSlot(slotId, dateFormatted, timeFormatted);
      return;
    }

    confirmLabel.innerHTML =
      '<i class="fas fa-exclamation-triangle" style="color: #ff6b6b;"></i> Confirmer l\'engagement';
    confirmLabel.className = "modal-title";

    let confirmHTML = '<div class="alert alert-warning mb-3">';
    confirmHTML +=
      '<i class="fas fa-exclamation-triangle"></i> <strong>En acceptant ce créneau, vous vous engagez à dispenser un cours d\'une heure en visio.</strong>';
    confirmHTML += "</div>";
    confirmHTML += "<p><strong>Détails du créneau:</strong></p>";
    confirmHTML += `<p class="mb-2"><i class="fas fa-calendar"></i> ${dateFormatted}</p>`;
    confirmHTML += `<p class="mb-3"><i class="fas fa-clock"></i> ${timeFormatted}</p>`;
    confirmHTML +=
      '<p class="text-muted"><i class="fas fa-info-circle"></i> Cette action est définitive. L\'élève sera averti immédiatement.</p>';

    confirmBody.innerHTML = confirmHTML;

    confirmBtn.onclick = function () {
      bootstrap.Modal.getOrCreateInstance(confirmModalEl).hide();
      performAcceptSlot(slotId, dateFormatted, timeFormatted);
    };

    bootstrap.Modal.getOrCreateInstance(confirmModalEl).show();
  };

  function performAcceptSlot(slotId, dateFormatted, timeFormatted) {
    const accessToken = localStorage.getItem("access_token");
    if (!accessToken) return;

    $.ajax({
      url: url + "/negotiateTimeSlots.php",
      method: "POST",
      data: {
        access_token: accessToken,
        action: "accept_slot",
        request_id: profCurrentRequestId,
        slot_id: slotId,
      },
      success: function (response) {
        let data;
        try {
          data = typeof response === "string" ? JSON.parse(response) : response;
        } catch (e) {
          data = response;
        }
        if (!data || !data.success) {
          showInfoModal(
            "Erreur",
            (data && data.error) || "Impossible d'accepter le créneau",
            "error"
          );
          return;
        }

        const responseModal = document.getElementById("timeSlotsResponseModal");
        if (responseModal) {
          const m = bootstrap.Modal.getInstance(responseModal);
          if (m) m.hide();
        }

        const universalLabel = document.getElementById("universalModalLabel");
        const universalBody = document.getElementById("universalModalBody");
        const universalModalEl = document.getElementById("universalModal");
        if (universalLabel && universalBody && universalModalEl) {
          universalLabel.innerHTML =
            '<i class="fas fa-handshake" style="color: #198754;"></i> Créneau accepté!';
          universalLabel.className = "modal-title text-success";
          let successHTML = '<div class="text-center mb-3">';
          successHTML +=
            '<i class="fas fa-handshake" style="font-size: 3rem; color: #198754;"></i>';
          successHTML += "</div>";
          successHTML += '<div class="alert alert-info mb-3">';
          successHTML +=
            '<i class="fas fa-info-circle"></i> <strong>Vous vous engagez à dispenser un cours d\'une heure en visio sur:</strong><br>';
          successHTML += `<strong>${dateFormatted} à ${timeFormatted}</strong>`;
          successHTML += "</div>";
          successHTML +=
            '<p class="text-muted mb-2"><i class="fas fa-envelope"></i> L\'élève recevra une notification par email et devra effectuer le paiement pour finaliser la réservation.</p>';
          successHTML +=
            '<p class="text-muted mb-0"><i class="fas fa-video"></i> Le lien de visio sera partagé 15 minutes avant le cours.</p>';
          universalBody.innerHTML = successHTML;
          bootstrap.Modal.getOrCreateInstance(universalModalEl).show();
          universalModalEl.addEventListener(
            "hidden.bs.modal",
            function () {
              location.reload();
            },
            { once: true }
          );
        }

        showNotificationBadge("Créneau accepté avec succès!", "success");
      },
      error: function (xhr) {
        if (isTokenExpiredError(xhr)) {
          handleTokenExpiredError();
          return;
        }
        showInfoModal(
          "Erreur",
          "Erreur de connexion: " + (xhr.responseText || xhr.statusText),
          "error"
        );
      },
    });
  }

  function attachCounterProposeHandler(responseData) {
    const counterBtn = document.getElementById("counterProposeBtn");
    if (!counterBtn) return;
    const profPriorSlots = ((responseData && responseData.slots) || [])
      .filter((s) => s.proposed_by === "professor")
      .slice(0, 3);

    counterBtn.onclick = function () {
      const responseModal = document.getElementById("timeSlotsResponseModal");
      if (responseModal) {
        const m = bootstrap.Modal.getInstance(responseModal);
        if (m) m.hide();
      }

      profSelectedTimeSlots = [];
      profSelectedCalendarDate = null;
      displayProfPriorSlots(profPriorSlots);

      const accessToken = localStorage.getItem("access_token");
      $.ajax({
        url: url + "/getAvailability.php",
        method: "GET",
        data: {
          access_token: accessToken,
          professor_username: profCurrentStudentUsername,
        },
        success: function (resp) {
          profStudentAvailability =
            resp && resp.success && resp.availability ? resp.availability : [];
          generateProfCalendar();
          updateProfSelectedSlotsDisplay();
          bootstrap.Modal.getOrCreateInstance(
            document.getElementById("counterProposeModal")
          ).show();
        },
        error: function () {
          profStudentAvailability = [];
          generateProfCalendar();
          updateProfSelectedSlotsDisplay();
          bootstrap.Modal.getOrCreateInstance(
            document.getElementById("counterProposeModal")
          ).show();
        },
      });
    };

    const submitBtn = document.getElementById("submitCounterProposeBtn");
    if (submitBtn) {
      submitBtn.onclick = function () {
        if (
          profSelectedTimeSlots.length < 1 ||
          profSelectedTimeSlots.length > 3
        ) {
          showInfoModal(
            "Créneaux",
            "Veuillez sélectionner entre 1 et 3 créneaux.",
            "warning"
          );
          return;
        }

        const confirmLabel = document.getElementById("confirmModalLabel");
        const confirmBody = document.getElementById("confirmModalBody");
        const confirmBtn = document.getElementById("confirmModalConfirm");
        const confirmModalEl = document.getElementById("confirmModal");

        if (!confirmLabel || !confirmBody || !confirmBtn || !confirmModalEl) {
          performCounterPropose();
          return;
        }

        confirmLabel.innerHTML =
          '<i class="fas fa-exclamation-triangle" style="color: #ff6b6b;"></i> Confirmer l\'engagement';
        confirmLabel.className = "modal-title";

        let confirmHTML = '<div class="alert alert-warning mb-3">';
        confirmHTML +=
          "<i class=\"fas fa-exclamation-triangle\"></i> <strong>En proposant ces créneaux, vous vous engagez à dispenser un cours d'une heure en visio</strong> sur l'un de ces créneaux si l'élève l'accepte.";
        confirmHTML += "</div>";
        confirmHTML +=
          '<p><strong>Créneaux proposés:</strong></p><ul class="mb-3">';
        profSelectedTimeSlots.forEach((slot, index) => {
          const [y, m, d] = (slot.date || "").split("-").map(Number);
          const dateObj = new Date(y || 0, (m || 1) - 1, d || 1);
          const dateStr = dateObj.toLocaleDateString("fr-FR", {
            weekday: "long",
            year: "numeric",
            month: "long",
            day: "numeric",
          });
          confirmHTML += `<li>${index + 1}. ${dateStr} à ${slot.time}</li>`;
        });
        confirmHTML +=
          '</ul><p class="text-muted"><i class="fas fa-info-circle"></i> Cette action est définitive. L\'élève sera averti immédiatement.</p>';

        confirmBody.innerHTML = confirmHTML;
        confirmBtn.onclick = function () {
          bootstrap.Modal.getOrCreateInstance(confirmModalEl).hide();
          performCounterPropose();
        };
        bootstrap.Modal.getOrCreateInstance(confirmModalEl).show();
      };
    }
  }

  function generateProfCalendar() {
    const calendarDiv = document.getElementById("profCalendar");
    if (!calendarDiv) return;
    calendarDiv.innerHTML = "";

    const dayHeaders = ["Dim", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam"];
    const monthNames = [
      "Janvier",
      "Février",
      "Mars",
      "Avril",
      "Mai",
      "Juin",
      "Juillet",
      "Août",
      "Septembre",
      "Octobre",
      "Novembre",
      "Décembre",
    ];
    const dayMapping = {
      0: "dimanche",
      1: "lundi",
      2: "mardi",
      3: "mercredi",
      4: "jeudi",
      5: "vendredi",
      6: "samedi",
    };

    const tp = window.ParisDate.todayParts();
    const today = new Date(tp.y, tp.mo - 1, tp.d);
    today.setHours(0, 0, 0, 0);

    let currentMonth = null;
    let firstDayAdded = false;

    for (let i = 0; i < 27; i++) {
      const date = new Date(today);
      date.setDate(date.getDate() + i);
      const monthYear = date.getMonth();

      if (currentMonth !== monthYear) {
        currentMonth = monthYear;
        const monthHeader = document.createElement("div");
        monthHeader.className = "calendar-month-header";
        monthHeader.textContent = `${
          monthNames[date.getMonth()]
        } ${date.getFullYear()}`;
        calendarDiv.appendChild(monthHeader);

        dayHeaders.forEach((day) => {
          const header = document.createElement("div");
          header.className = "calendar-header";
          header.textContent = day;
          calendarDiv.appendChild(header);
        });

        if (!firstDayAdded) {
          const startDayOfWeek = date.getDay();
          for (let j = 0; j < startDayOfWeek; j++) {
            const emptyCell = document.createElement("div");
            calendarDiv.appendChild(emptyCell);
          }
          firstDayAdded = true;
        }
      }

      const dayOfWeek = date.getDay();
      const dayName = dayMapping[dayOfWeek];
      const hasAvailability = profStudentAvailability.some(
        (slot) => slot.day_of_week.toLowerCase() === dayName
      );

      const dayDiv = document.createElement("div");
      dayDiv.className = "calendar-day";
      if (hasAvailability) dayDiv.classList.add("has-availability");

      const year = date.getFullYear();
      const month = String(date.getMonth() + 1).padStart(2, "0");
      const day = String(date.getDate()).padStart(2, "0");
      const dateStr = `${year}-${month}-${day}`;
      dayDiv.dataset.date = dateStr;
      dayDiv.dataset.dayOfWeek = dayName;
      dayDiv.innerHTML = `<div class="calendar-day-number">${date.getDate()}</div><div class="calendar-day-name">${
        dayHeaders[dayOfWeek]
      }</div>`;

      dayDiv.addEventListener("click", function () {
        if (!dayDiv.classList.contains("disabled")) {
          selectProfDate(dateStr, dayName, dayDiv);
        }
      });

      calendarDiv.appendChild(dayDiv);
    }
  }

  function selectProfDate(dateStr, dayOfWeek, element) {
    document
      .querySelectorAll("#profCalendar .calendar-day")
      .forEach((d) => d.classList.remove("selected"));
    element.classList.add("selected");

    profSelectedCalendarDate = { date: dateStr, dayOfWeek: dayOfWeek };

    const [year, month, day] = dateStr.split("-").map(Number);
    const dateObj = new Date(year, month - 1, day);
    const formatted = dateObj.toLocaleDateString("fr-FR", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    });
    const selectedDateEl = document.getElementById("profSelectedDate");
    if (selectedDateEl)
      selectedDateEl.innerHTML = `<strong>Date sélectionnée:</strong> ${formatted}`;

    generateProfTimeSlots(dateStr);
  }

  function generateProfTimeSlots(dateStr) {
    const gridDiv = document.getElementById("profTimeSlotGrid");
    if (!gridDiv) return;
    gridDiv.innerHTML = "";

    const [yy, mm, dd] = dateStr.split("-").map(Number);
    const date = new Date(yy, mm - 1, dd);
    const dayOfWeek = date.getDay();
    const dayMapping = {
      0: "dimanche",
      1: "lundi",
      2: "mardi",
      3: "mercredi",
      4: "jeudi",
      5: "vendredi",
      6: "samedi",
    };
    const dayName = dayMapping[dayOfWeek];

    const availableSlots = profStudentAvailability.filter(
      (slot) => slot.day_of_week.toLowerCase() === dayName.toLowerCase()
    );
    const now = new Date();

    // Générer tous les créneaux sur 24h (00:00 à 23:00)
    for (let hour = 0; hour < 24; hour++) {
      const timeStr = `${String(hour).padStart(2, "0")}:00:00`;
      const displayTime = `${String(hour).padStart(2, "0")}:00`;
      const slotStart = window.ParisDate.instant(dateStr + " " + timeStr);
      const slotEndTime = slotStart
        ? new Date(slotStart.getTime() + 3600000)
        : null;
      const isPast = slotEndTime ? slotEndTime <= now : false;
      const isSelected = profSelectedTimeSlots.some(
        (s) => s.date === dateStr && s.time === timeStr
      );

      const isAvailable = availableSlots.some((slot) => {
        const slotStart = parseInt((slot.start_time || "0").split(":")[0]);
        const slotEnd = parseInt((slot.end_time || "0").split(":")[0]);
        return hour >= slotStart && hour < slotEnd;
      });

      const slotDiv = document.createElement("div");
      slotDiv.className = "time-slot";
      slotDiv.textContent = displayTime;

      if (isPast) {
        slotDiv.classList.add("past");
        slotDiv.title = "Créneau passé";
      } else {
        if (isAvailable) {
          slotDiv.classList.add("available");
          slotDiv.title = "Votre disponibilité";
        } else {
          slotDiv.classList.add("unavailable");
          slotDiv.title =
            "Hors de vos disponibilités (vous pouvez quand même proposer)";
        }

        if (isSelected) slotDiv.classList.add("selected");
        slotDiv.dataset.date = dateStr;
        slotDiv.dataset.time = timeStr;
        slotDiv.addEventListener("click", function () {
          toggleProfTimeSlot(dateStr, timeStr, displayTime, slotDiv);
        });
      }

      gridDiv.appendChild(slotDiv);
    }
  }

  function toggleProfTimeSlot(date, time, displayTime, element) {
    const index = profSelectedTimeSlots.findIndex(
      (s) => s.date === date && s.time === time
    );
    if (index >= 0) {
      profSelectedTimeSlots.splice(index, 1);
      element.classList.remove("selected");
    } else {
      if (profSelectedTimeSlots.length >= 3) {
        showInfoModal(
          "Créneaux",
          "Vous pouvez sélectionner au maximum 3 créneaux.",
          "warning"
        );
        return;
      }
      profSelectedTimeSlots.push({ date, time, displayTime });
      element.classList.add("selected");
    }
    updateProfSelectedSlotsDisplay();
  }

  function updateProfSelectedSlotsDisplay() {
    const countSpan = document.getElementById("profSlotCount");
    const listUl = document.getElementById("profSelectedSlotsList");
    const submitBtn = document.getElementById("submitCounterProposeBtn");

    if (countSpan) countSpan.textContent = profSelectedTimeSlots.length;
    if (listUl) listUl.innerHTML = "";

    profSelectedTimeSlots.forEach((slot, index) => {
      const li = document.createElement("li");
      li.className =
        "list-group-item d-flex justify-content-between align-items-center";
      const [y, m, d] = (slot.date || "").split("-").map(Number);
      const dateObj = new Date(y || 0, (m || 1) - 1, d || 1);
      const formatted = dateObj.toLocaleDateString("fr-FR");
      li.innerHTML = `<span><strong>Créneau ${
        index + 1
      }:</strong> ${formatted} à ${slot.displayTime}</span>`;
      const btn = document.createElement("button");
      btn.className = "btn btn-sm btn-danger";
      btn.innerHTML = '<i class="bi bi-trash me-1"></i> Retirer';
      btn.onclick = function () {
        removeProfSlot(index);
      };
      li.appendChild(btn);
      if (listUl) listUl.appendChild(li);
    });

    if (submitBtn)
      submitBtn.disabled =
        profSelectedTimeSlots.length < 1 || profSelectedTimeSlots.length > 3;
  }

  function removeProfSlot(index) {
    profSelectedTimeSlots.splice(index, 1);
    updateProfSelectedSlotsDisplay();
    if (profSelectedCalendarDate) {
      generateProfTimeSlots(profSelectedCalendarDate.date);
    }
  }

  function performCounterPropose() {
    const accessToken = localStorage.getItem("access_token");
    if (!accessToken) return;
    const btn = document.getElementById("submitCounterProposeBtn");
    if (btn) {
      btn.disabled = true;
      btn.innerHTML =
        '<span class="spinner-border spinner-border-sm"></span> Envoi...';
    }

    $.ajax({
      url: url + "/negotiateTimeSlots.php",
      method: "POST",
      data: {
        access_token: accessToken,
        action: "counter_propose",
        request_id: profCurrentRequestId,
        new_slots: JSON.stringify(profSelectedTimeSlots),
      },
      success: function (response) {
        if (btn) {
          btn.disabled = false;
          btn.textContent = "Envoyer ma contre-proposition";
        }
        let data;
        try {
          data = typeof response === "string" ? JSON.parse(response) : response;
        } catch (e) {
          data = response;
        }
        if (!data || !data.success) {
          showInfoModal(
            "Erreur",
            (data && data.error) || "Une erreur est survenue",
            "error"
          );
          return;
        }

        const counterModal = document.getElementById("counterProposeModal");
        if (counterModal) {
          const m = bootstrap.Modal.getInstance(counterModal);
          if (m) m.hide();
        }

        const universalLabel = document.getElementById("universalModalLabel");
        const universalBody = document.getElementById("universalModalBody");
        const universalModalEl = document.getElementById("universalModal");
        if (universalLabel && universalBody && universalModalEl) {
          let slotsHTML =
            '<div class="mb-3 text-center"><i class="fas fa-check-circle" style="font-size: 3rem; color: #198754;"></i></div>';
          slotsHTML += '<div class="alert alert-warning mb-3">';
          slotsHTML +=
            "<i class=\"fas fa-exclamation-triangle\"></i> <strong>Vous vous engagez à dispenser un cours d'une heure en visio</strong> sur l'un de ces créneaux si l'élève l'accepte.";
          slotsHTML +=
            '</div><strong>Créneaux proposés:</strong><ul class="mb-3">';
          profSelectedTimeSlots.forEach((slot, index) => {
            const [y, m, d] = (slot.date || "").split("-").map(Number);
            const dateObj = new Date(y || 0, (m || 1) - 1, d || 1);
            const dateStr = dateObj.toLocaleDateString("fr-FR", {
              weekday: "long",
              year: "numeric",
              month: "long",
              day: "numeric",
            });
            slotsHTML += `<li>${index + 1}. ${dateStr} à ${slot.time}</li>`;
          });
          slotsHTML +=
            '</ul><p class="text-muted mb-2"><i class="fas fa-envelope"></i> L\'élève recevra une notification par email.</p>';
          slotsHTML +=
            '<p class="text-muted mb-0"><i class="fas fa-sync"></i> Vous pouvez modifier votre proposition à tout moment.</p>';

          const slotCount = profSelectedTimeSlots.length;
          const slotText =
            slotCount === 1 ? "Créneau proposé" : "Créneaux proposés";

          universalLabel.innerHTML = `<i class="fas fa-check-circle" style="color: #198754;"></i> ${slotText} avec succès!`;
          universalLabel.className = "modal-title text-success";
          universalBody.innerHTML = slotsHTML;
          bootstrap.Modal.getOrCreateInstance(universalModalEl).show();
        }

        const slotCount = profSelectedTimeSlots.length;
        const successText =
          slotCount === 1 ? "Créneau envoyé" : "Créneaux envoyés";
        showNotificationBadge(`${successText} avec succès!`, "success");
      },
      error: function (xhr) {
        if (btn) {
          btn.disabled = false;
          btn.textContent = "Envoyer ma contre-proposition";
        }
        if (isTokenExpiredError(xhr)) {
          handleTokenExpiredError();
          return;
        }
        showInfoModal(
          "Erreur",
          "Erreur de connexion: " + (xhr.responseText || xhr.statusText),
          "error"
        );
      },
    });
  }

  function displayProfPriorSlots(slots) {
    const modalBody = document.querySelector(
      "#counterProposeModal .modal-body"
    );
    if (!modalBody || !slots || slots.length === 0) return;

    let existingSection = modalBody.querySelector("#profPriorSlotsSection");
    if (existingSection) existingSection.remove();

    const sectionDiv = document.createElement("div");
    sectionDiv.id = "profPriorSlotsSection";
    sectionDiv.className = "alert alert-secondary mt-3 mb-3";
    sectionDiv.innerHTML =
      '<h6 class="mb-2"><i class="fas fa-history me-2"></i>Vos créneaux précédemment proposés:</h6><ul class="mb-0">';

    slots.forEach((slot, index) => {
      const dateStr = window.ParisDate.date(slot.slot_date);
      const timeStr = window.ParisDate.time(
        (slot.slot_date || "") + " " + (slot.slot_time || "")
      );
      sectionDiv.innerHTML += `<li><strong>Créneau ${
        index + 1
      }:</strong> ${dateStr} à ${timeStr}</li>`;
    });

    sectionDiv.innerHTML += "</ul>";
    const alertDiv = modalBody.querySelector(".alert-info");
    if (alertDiv) {
      alertDiv.insertAdjacentElement("afterend", sectionDiv);
    } else {
      modalBody.insertAdjacentElement("afterbegin", sectionDiv);
    }
  }

  function showNotificationBadge(message, type = "info") {
    let container = document.getElementById("toastContainer");
    if (!container) {
      container = document.createElement("div");
      container.id = "toastContainer";
      container.style.position = "fixed";
      container.style.top = "20px";
      container.style.right = "20px";
      container.style.zIndex = "9999";
      document.body.appendChild(container);
    }

    const toast = document.createElement("div");
    toast.className = `alert alert-${type} alert-dismissible fade show`;
    toast.role = "alert";
    toast.style.minWidth = "300px";
    toast.innerHTML = `${message}<button type="button" class="btn-close" data-bs-dismiss="alert" aria-label="Close"></button>`;
    container.appendChild(toast);
    setTimeout(() => toast.remove(), 5000);
  }

  window.supprimerDemande = function (id, course, username) {
    showConfirmModal(
      "Supprimer la demande",
      `<div class="text-center">
        <i class="fas fa-exclamation-triangle fa-3x text-warning mb-3"></i>
        <p><strong>Attention !</strong> Cette action est définitive.</p>
        <p>Voulez-vous <strong>supprimer définitivement</strong> la demande de :</p>
        <div class="card border-warning">
          <div class="card-body">
            <h6 class="card-title text-primary">${username}</h6>
            <p class="card-text">Cours : <strong>${course}</strong></p>
          </div>
        </div>
        <div class="alert alert-warning mt-3 mb-0">
          <small><i class="fas fa-info-circle me-1"></i>
          Cette demande sera supprimée de votre liste et ne pourra pas être récupérée.</small>
        </div>
      </div>`,
      function () {
        var accessToken = localStorage.getItem("access_token");
        if (!accessToken) {
          showInfoModal(
            "Connexion requise",
            "Vous devez être connecté pour supprimer une demande.",
            "warning"
          );
          return;
        }

        $.ajax({
          url: url + "/pDemandesCours.php",
          method: "DELETE",
          data: {
            access_token: accessToken,
            inscription_id: id,
          },
          success: function (response) {
            try {
              const result =
                typeof response === "string" ? JSON.parse(response) : response;
              if (result.success) {
                showInfoModal(
                  "Demande supprimée",
                  result.message ||
                    "La demande a été supprimée définitivement.",
                  "success"
                );
                // Recharger la page
                window.location.hash = "#pDemandesCours";
                route();
              } else {
                showInfoModal(
                  "Erreur",
                  result.error || "Erreur lors de la suppression",
                  "error"
                );
              }
            } catch (e) {
              showInfoModal("Erreur", "Erreur de réponse du serveur", "error");
            }
          },
          error: function (xhr, status, error) {
            showInfoModal("Erreur de connexion", error, "error");
          },
        });
      },
      "Supprimer définitivement",
      "Annuler"
    );
  };

  // Fonction pour faire une demande de cours depuis les offres
  window.faireDemandeCours = function (
    profCourseId,
    courseName,
    profName,
    tarif
  ) {
    showConfirmModal(
      "Demande de cours",
      `<div class="text-center">
            <div class="mb-3">
                <i class="fas fa-graduation-cap fa-3x text-primary mb-3"></i>
                <h6>Voulez-vous faire une demande pour :</h6>
            </div>
            <div class="card">
                <div class="card-body">
                    <h5 class="card-title text-primary">${courseName}</h5>
                    <p class="card-text">
                        <strong>Professeur:</strong> ${profName}<br>
                        <strong>Tarif:</strong> <span class="text-success">${tarif}€/heure</span>
                    </p>
                </div>
            </div>
        </div>`,
      function () {
        const accessToken = localStorage.getItem("access_token");
        const username = localStorage.getItem("username");

        if (!accessToken || !username) {
          showInfoModal(
            "Connexion requise",
            "Vous devez être connecté pour faire une demande de cours.",
            "warning"
          );
          window.location.hash = "#login";
          return;
        }

        $.ajax({
          url: url + "/sDemanderCours.php",
          method: "POST",
          data: {
            prof_course_id: profCourseId,
            username: username,
            access_token: accessToken,
          },
          success: function (response) {
            let result =
              typeof response === "string" ? JSON.parse(response) : response;

            // Si le serveur renvoie un tableau, prendre le premier élément
            if (Array.isArray(result)) {
              result = result[0];
            }

            console.log("Course request response:", result);

            if (result && result.success === true) {
              // Determine email notification status if present
              let emailMsg = "";
              if (result.email_notification) {
                if (result.email_notification.success) {
                  emailMsg =
                    '<p class="mb-0 text-success">Un email de notification a été envoyé au professeur.</p>';
                } else if (
                  result.email_notification.error === "prof_email_missing"
                ) {
                  emailMsg =
                    '<p class="mb-0 text-warning">Le professeur ne possède pas d\'adresse email configurée. Aucune notification par email envoyée.</p>';
                } else {
                  const err =
                    result.email_notification.error ||
                    "Erreur lors de l'envoi de l'email";
                  emailMsg = `<p class="mb-0 text-danger">Impossible d'envoyer l'email de notification: ${err}</p>`;
                }
              }

              showConfirmModal(
                "Demande envoyée !",
                `<div class="text-center">
                                <i class="fas fa-check-circle fa-3x text-success mb-3"></i>
                                <p>${
                                  result.message ||
                                  "Demande envoyée avec succès !"
                                }</p>
                                ${emailMsg}
                                <p class="text-muted">Voulez-vous voir vos demandes de cours ?</p>
                            </div>`,
                function () {
                  window.location.hash = "#sMesPreferences";
                  route();
                },
                "Voir mes demandes",
                "Rester ici"
              );
            } else {
              showInfoModal(
                "Erreur",
                result.error || "Erreur inconnue",
                "error"
              );
            }
          },
          error: function (xhr) {
            let result = null;
            try {
              result = JSON.parse(xhr.responseText);
              if (Array.isArray(result)) result = result[0];
            } catch (e) {
              // Si la réponse n'est pas JSON, rester null
            }

            if (xhr.status === 401) {
              showInfoModal(
                "Session expirée",
                "Veuillez vous reconnecter.",
                "warning"
              );
              window.location.hash = "#login";
            } else if (result && result.error) {
              showInfoModal("Erreur", result.error, "error");
            } else {
              showInfoModal(
                "Erreur de connexion",
                xhr.statusText ||
                  "Une erreur est survenue. Veuillez réessayer.",
                "error"
              );
            }
          },
        });
      },
      "Envoyer la demande",
      "Annuler"
    );
  };

  // Event listeners pour les demandes de cours (page professeur)
  function addDemandesEventListeners() {
    const container = document.getElementById("my-content");
    if (!container) return;

    // "Voir créneaux" button - requires viewProposedSlots to be defined
    container.addEventListener("click", function (e) {
      const target = e.target.closest(".btn-voir-creneaux");
      if (target) {
        if (typeof window.viewProposedSlots !== "function") {
          console.warn("viewProposedSlots not yet defined, retrying...");
          setTimeout(addDemandesEventListeners, 100);
          return;
        }
        const id = target.dataset.demandeId;
        const course = target.dataset.course;
        const username = target.dataset.username;
        window.viewProposedSlots(id, course, username);
      }
    });

    // "Approver" button
    container.addEventListener("click", function (e) {
      const target = e.target.closest(".btn-approuver");
      if (target) {
        const id = target.dataset.demandeId;
        const course = target.dataset.course;
        const username = target.dataset.username;
        if (typeof window.approuverDemande === "function") {
          window.approuverDemande(id, course, username);
        }
      }
    });

    // "Rejeter" button
    container.addEventListener("click", function (e) {
      const target = e.target.closest(".btn-rejeter");
      if (target) {
        const id = target.dataset.demandeId;
        const course = target.dataset.course;
        const username = target.dataset.username;
        if (typeof window.rejeterDemande === "function") {
          window.rejeterDemande(id, course, username);
        }
      }
    });

    // "Repondre" button (if it exists)
    container.addEventListener("click", function (e) {
      const target = e.target.closest(".btn-repondre");
      if (target) {
        const id = target.dataset.demandeId;
        const course = target.dataset.course;
        const username = target.dataset.username;
        if (typeof window.repondreMessage === "function") {
          window.repondreMessage(id, course, username);
        }
      }
    });

    // "Supprimer rejetée" button
    container.addEventListener("click", function (e) {
      const target = e.target.closest(".btn-supprimer-rejetee");
      if (target) {
        const id = target.dataset.demandeId;
        const course = target.dataset.course;
        const username = target.dataset.username;
        if (typeof window.supprimerDemandeRejeteeProf === "function") {
          window.supprimerDemandeRejeteeProf(id, course, username);
        }
      }
    });
  }

  // Event listeners pour les offres de cours (page étudiants)
  function addOffreEventListeners() {
    console.debug("Adding event listeners to demand buttons");
    const buttons = $(".btn-demander-cours");
    console.debug("Found demand buttons:", buttons.length);
    buttons.on("click", function () {
      console.debug("Demand button clicked");
      const courseId = $(this).data("course-id");
      const course = $(this).data("course");
      const prof = $(this).data("prof");
      const tarif = $(this).data("tarif");
      const profUsername = $(this).data("prof-username");
      console.debug("Course request data:", {
        courseId,
        course,
        prof,
        tarif,
        profUsername,
      });
      faireDemandeCours(courseId, course, prof, tarif, profUsername);
    });
  }

  // Event listeners pour les cours étudiants (page sMesPreferences)
  function addStudentCoursEventListeners() {
    $(".btn-student-voir-creneaux").on("click", function () {
      const id = $(this).data("demande-id");
      const course = $(this).data("course");
      const profUsername = $(this).data("prof-username");
      studentViewSlots(id, course, profUsername);
    });

    $(".btn-envoyer-message").on("click", function () {
      const id = $(this).data("demande-id");
      const course = $(this).data("course");
      const profName = $(this).data("prof-name");
      envoyerMessageDemande(id, course, profName);
    });

    $(".btn-annuler-demande").on("click", function () {
      const id = $(this).data("demande-id");
      const course = $(this).data("course");
      const profName = $(this).data("prof-name");
      supprimerInscription(id, course, profName);
    });

    $(".btn-supprimer-demande-rejetee").on("click", function () {
      const id = $(this).data("demande-id");
      const course = $(this).data("course");
      const profName = $(this).data("prof-name");
      supprimerDemandeRejetee(id, course, profName);
    });

    // Payment button for approved requests
    $(".btn-payer-maintenant").on("click", function () {
      const demandeId = $(this).data("demande-id");
      const profUsername = $(this).data("prof-username");
      const course = $(this).data("course");
      const profName = $(this).data("prof-name");
      const profCoursesId = $(this).data("prof-courses-id");
      const approvedDateRaw = $(this).data("approved-date-raw") || "";
      const approvedTimeRaw = $(this).data("approved-time-raw") || "";

      initiatePayment(
        demandeId,
        profUsername,
        course,
        profName,
        profCoursesId,
        approvedDateRaw,
        approvedTimeRaw
      );
    });
  }

  // Fonction pour faire une demande de cours (avec sélection de créneaux)
  function faireDemandeCours(
    courseId,
    course,
    prof,
    tarif,
    profUsernameFromBtn
  ) {
    var accessToken = localStorage.getItem("access_token");
    var username = localStorage.getItem("username");
    if (!accessToken) {
      showInfoModal(
        "Connexion requise",
        '<div class="alert alert-warning">Vous devez être connecté pour faire une demande de cours.</div>',
        "warning"
      );
      return;
    }

    // Récupérer le nom d'utilisateur du professeur depuis le bouton
    let profUsername =
      profUsernameFromBtn ||
      $(`[data-course-id="${courseId}"]`).data("prof-username");

    // Fallback: récupérer sur l'item d'accordéon si absent sur le bouton
    if (!profUsername) {
      profUsername = $(`[data-course-id="${courseId}"]`)
        .closest(".accordion-item")
        .data("prof-username");
    }

    if (!profUsername) {
      showInfoModal(
        "Erreur",
        "Impossible de récupérer les informations du professeur",
        "error"
      );
      return;
    }

    // Ouvrir le modal de sélection de créneaux
    openTimeSlotsModal(courseId, profUsername);
  }

  // Ancienne fonction pour compatibilité avec l'ancien système (si besoin)
  function faireDemandeCoursSansCreneaux(courseId, course, prof, tarif) {
    var accessToken = localStorage.getItem("access_token");
    var username = localStorage.getItem("username");
    if (!accessToken) {
      showInfoModal(
        "Connexion requise",
        '<div class="alert alert-warning">Vous devez être connecté pour faire une demande de cours.</div>',
        "warning"
      );
      return;
    }

    // Appel au serveur pour faire la demande (ancien système)
    $.ajax({
      url: url + "/sDemanderCours.php",
      type: "POST",
      data: {
        username: username,
        prof_course_id: courseId,
        course: course,
        prof: prof,
        tarif: tarif,
        access_token: accessToken,
      },
      success: function (response) {
        console.debug("Course request response:", response);
        try {
          const result =
            typeof response === "string" ? JSON.parse(response) : response;
          console.debug("Course request parsed result:", result);

          if (result.success) {
            // Succès : afficher le message de confirmation et le statut d'email
            let emailMsgHtml = "";
            if (result.email_notification) {
              if (result.email_notification.success) {
                emailMsgHtml =
                  '<p class="mb-0 text-success">Un email de notification a été envoyé au professeur.</p>';
              } else if (
                result.email_notification.error === "prof_email_missing"
              ) {
                emailMsgHtml =
                  '<p class="mb-0 text-warning">Le professeur ne possède pas d\'adresse email configurée. Aucune notification par email envoyée.</p>';
              } else {
                const err =
                  result.email_notification.error ||
                  "Erreur lors de l'envoi de l'email";
                emailMsgHtml = `<p class="mb-0 text-danger">Impossible d'envoyer l'email de notification: ${err}</p>`;
              }
            }

            showInfoModal(
              "Demande envoyée !",
              `<div class="alert alert-success">
                <p class="mb-1"><strong>Félicitations !</strong></p>
                <p class="mb-1">Votre demande pour le cours <strong>${course}</strong> avec <strong>${prof}</strong> a été envoyée avec succès.</p>
                ${emailMsgHtml}
                <p class="mb-0">Le professeur pourra accepter ou refuser votre demande.</p>
              </div>`,
              "success"
            );
          } else {
            // Échec : afficher le message d'erreur du serveur
            console.error("Course request failed:", result);
            showInfoModal(
              "Erreur",
              `<div class="alert alert-danger">
                <p class="mb-0">${
                  result.error ||
                  "Une erreur est survenue lors de la demande. Veuillez réessayer."
                }</p>
              </div>`,
              "error"
            );
          }
        } catch (e) {
          // Erreur de parsing JSON
          console.error(
            "Course request parsing error:",
            e,
            "Response:",
            response
          );
          showInfoModal(
            "Erreur",
            `<div class="alert alert-danger">
              <p class="mb-0">Une erreur est survenue lors du traitement de la réponse. Veuillez réessayer.</p>
            </div>`,
            "error"
          );
        }
      },
      error: function (xhr, status, error) {
        // Erreur de requête AJAX
        console.error("Course request error:", {
          status: xhr.status,
          error: error,
          response: xhr.responseText,
        });
        showInfoModal(
          "Erreur",
          `<div class="alert alert-danger">
            <p class="mb-0">Une erreur est survenue lors de la demande. ${
              xhr.responseText || error
            }</p>
          </div>`,
          "error"
        );
      },
    });
  }

  // Fonction pour supprimer définitivement une demande rejetée
  window.supprimerDemandeRejetee = function (id, course, profName) {
    var accessToken = localStorage.getItem("access_token");
    var username = localStorage.getItem("username");

    if (!accessToken) {
      showInfoModal(
        "Connexion requise",
        "Vous devez être connecté pour supprimer une demande.",
        "warning"
      );
      return;
    }

    // Désactiver les boutons supprimer pendant la requête pour éviter le spam
    $(".btn-supprimer-demande-rejetee").prop("disabled", true);

    // Ajouter un message de confirmation
    showConfirmModal(
      "Supprimer la demande",
      `<div class="text-center">
        <i class="fas fa-trash-alt fa-3x text-danger mb-3"></i>
        <p>Voulez-vous supprimer définitivement la demande pour :</p>
        <div class="card border-danger">
          <div class="card-body">
            <h6 class="card-title text-primary">${course}</h6>
            <p class="card-text">Professeur : <strong>${profName}</strong></p>
          </div>
        </div>
      </div>`,
      function () {
        $.ajax({
          url: url + "/sAnnulerDemande.php",
          method: "POST",
          global: false,
          headers: {
            Authorization: "Bearer " + accessToken,
          },
          data: {
            inscription_id: id,
            username: username,
            access_token: accessToken,
          },
          success: function (response) {
            try {
              const result =
                typeof response === "string" ? JSON.parse(response) : response;
              if (result.success) {
                showInfoModal(
                  "Demande supprimée",
                  "La demande rejetée a été supprimée avec succès.",
                  "success"
                );
                // Recharger la page pour actualiser la liste
                window.location.hash = "#sDemandesCours";
                route();
              } else {
                showInfoModal(
                  "Erreur",
                  result.error || "Erreur lors de la suppression",
                  "error"
                );
                // Réactiver les boutons en cas d'erreur
                $(".btn-supprimer-demande-rejetee").prop("disabled", false);
              }
            } catch (e) {
              showInfoModal(
                "Erreur",
                "Erreur de réponse du serveur: " + e.message,
                "error"
              );
              // Réactiver les boutons en cas d'erreur
              $(".btn-supprimer-demande-rejetee").prop("disabled", false);
            }
          },
          error: function (xhr, status, error) {
            // Essayer de parser le message d'erreur du serveur
            let errorMsg = error || "Erreur lors de la suppression";
            try {
              if (xhr.responseText) {
                const response = JSON.parse(xhr.responseText);
                errorMsg = response.error || errorMsg;
              }
            } catch (e) {
              // Ignorer l'erreur de parsing
            }

            showInfoModal("Erreur", errorMsg, "error");
            // Réactiver les boutons en cas d'erreur
            $(".btn-supprimer-demande-rejetee").prop("disabled", false);
          },
        });
      },
      "Supprimer",
      "Annuler"
    );
  };

  // Fonction pour supprimer définitivement une demande rejetée (côté professeur)
  window.supprimerDemandeRejeteeProf = function (id, course, studentUsername) {
    var accessToken = localStorage.getItem("access_token");
    var username = localStorage.getItem("username");
    if (!accessToken) {
      showInfoModal(
        "Connexion requise",
        "Vous devez être connecté pour supprimer une demande.",
        "warning"
      );
      return;
    }

    $.ajax({
      url: url + "/pSupprimerDemandeRejetee.php",
      method: "POST",
      global: false,
      headers: {
        Authorization: "Bearer " + accessToken,
      },
      data: {
        inscription_id: id,
        username: username,
        access_token: accessToken,
      },
      success: function (response) {
        try {
          const result =
            typeof response === "string" ? JSON.parse(response) : response;
          if (result.success) {
            showInfoModal(
              "Demande supprimée",
              `La demande rejetée de <strong>${studentUsername}</strong> pour le cours <strong>${course}</strong> a été supprimée définitivement.`,
              "success"
            );
            // Recharger la page pour actualiser la liste
            setTimeout(() => {
              window.location.hash = "#pDemandesCours";
              route();
            }, 500);
          } else {
            showInfoModal(
              "Erreur",
              result.error || "Erreur lors de la suppression",
              "error"
            );
          }
        } catch (e) {
          showInfoModal("Erreur", "Erreur de réponse du serveur", "error");
        }
      },
      error: function (xhr, status, error) {
        // Essayer de parser le message d'erreur du serveur
        let errorMsg = error || "Erreur lors de la suppression";
        try {
          if (xhr.responseText) {
            const response = JSON.parse(xhr.responseText);
            errorMsg = response.error || errorMsg;
          }
        } catch (e) {
          // Ignorer l'erreur de parsing
        }

        showInfoModal("Erreur", errorMsg, "error");
      },
    });
  };

  // Fonction pour initier un paiement Stripe
  function initiatePayment(
    demandeId,
    profUsername,
    course,
    profName,
    profCoursesId,
    approvedDateRaw,
    approvedTimeRaw
  ) {
    const accessToken = (localStorage.getItem("access_token") || "").trim();
    const username = localStorage.getItem("username");

    if (!accessToken || accessToken === "undefined" || accessToken === "null") {
      showInfoModal("Erreur", "Vous devez être connecté pour payer", "error");
      return;
    }

    // Calculer courseDatetime
    let courseDatetime = "";
    if (approvedDateRaw && approvedTimeRaw) {
      let t = String(approvedTimeRaw).trim();
      if (/^\d{2}:\d{2}$/.test(t)) {
        t = `${t}:00`;
      } else if (t.length >= 8 && /^\d{2}:\d{2}:\d{2}/.test(t)) {
        t = t.substring(0, 8);
      }
      courseDatetime = `${approvedDateRaw} ${t}`;
    }

    // Afficher la modale avec le formulaire Stripe
    showInfoModal(
      "Paiement sécurisé",
      `<div style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); border-radius: 12px; padding: 30px; color: white; text-align: center;">
        <div style="margin-bottom: 20px;">
          <div style="font-size: 14px; opacity: 0.9; margin-bottom: 8px;">RÉCAPITULATIF DU COURS</div>
          <div style="background: rgba(255,255,255,0.15); padding: 15px; border-radius: 8px; margin-bottom: 15px;">
            <p style="margin: 8px 0; font-size: 16px;"><strong>${course}</strong></p>
            <p style="margin: 8px 0; font-size: 14px; opacity: 0.9;">Professeur: ${profName}</p>
            <p style="margin: 8px 0; font-size: 24px; font-weight: bold; color: #ffd700;">${window.PAYMENT_AMOUNT_EURO}€</p>
            <p style="margin: 6px 0; font-size: 12px; opacity: 0.9;">Frais de mise en relation plateforme.</p>
          </div>
        </div>

        <div class="form-check mb-3" style="text-align: left; color: #fff;">
          <input class="form-check-input" type="checkbox" id="acceptCGV" required>
          <label class="form-check-label small" for="acceptCGV">
            J'ai lu et j'accepte sans réserve les
            <a href="#Legal" target="_blank" style="color:#ffffff; text-decoration: underline; font-weight:600;">CGU/CGV</a>
            et la <a href="#Legal" target="_blank" style="color:#ffffff; text-decoration: underline; font-weight:600;">Politique de Confidentialité</a>.
            <br>
            <span style="color: rgba(255,255,255,0.8); font-size:11px;">
              Je demande l'exécution immédiate du service et renonce à mon droit de rétractation (art. L221-28 Code de la consommation).
            </span>
          </label>
          <div id="acceptCGVError" class="mt-2" style="display:none; color:#ffdddd; font-size: 12px;">Vous devez cocher la case pour continuer.</div>
        </div>

        <div id="stripe-payment-container" style="margin-top: 10px;"></div>

        <div style="margin-top: 16px; padding: 10px; background: rgba(0,128,0,0.2); border-radius: 6px; border: 1px solid rgba(0,255,0,0.3);">
          <p style="font-size: 12px; margin: 0;"><i class="fas fa-lock me-2"></i>Paiement sécurisé par Stripe · Après paiement: accès à la messagerie</p>
        </div>
      </div>`,
      "info"
    );

    setTimeout(function () {
      renderStripePaymentForm("#stripe-payment-container", {
        professor_username: profUsername,
        prof_course_id: profCoursesId,
        course_datetime: courseDatetime,
        demande_id: demandeId,
        navigateToMessages: true,
      });
    }, 0);

  }

  // Fonction pour vérifier le statut du paiement
  function checkPaymentStatus(profUsername) {
    const accessToken = localStorage.getItem("access_token");

    $.ajax({
      url: url + "/managePayment.php",
      method: "GET",
      data: {
        professor_username: profUsername,
        access_token: accessToken,
      },
      success: function (response) {
        try {
          const result =
            typeof response === "string" ? JSON.parse(response) : response;

          if (result.is_paid) {
            showInfoModal(
              "Paiement confirmé !",
              "Votre paiement a été confirmé. Vous avez accès à la messagerie et à Mes contacts.",
              "success"
            );
            // Recharger la page pour actualiser
            setTimeout(() => {
              window.location.hash = "#MesContacts";
              route();
            }, 2000);
          }
        } catch (e) {
          console.warn("Erreur vérification paiement:", e);
        }
      },
      error: function () {
        console.warn("Erreur lors de la vérification du paiement");
      },
    });
  }

  $.post(url + "/matieres.php", function (data) {
    // data doit être un tableau JSON
    // Stocker dans sessionStorage après stringify
    sessionStorage.setItem("liste_matieres", JSON.stringify(data));
  });
  route();
  updateConnectedMenu();
});
