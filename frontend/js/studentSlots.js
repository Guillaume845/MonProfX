// Student negotiation (view/counter-propose) extracted from template for global availability
(function () {
  let studentCurrentRequestId = null;
  let studentCurrentProfUsername = null;
  let studentSelectedTimeSlots2 = [];
  let studentSelectedCalendarDate2 = null;
  let studentProfessorAvailability = [];
  let studentOwnAvailability = [];

  function updateStudentSlotBadgeFromDom() {
    const container = document.querySelector("#my-content") || document;
    const unread = container.querySelectorAll(".slot-unread-badge").length;
    const badge = document.getElementById("studentSlotsBadge");
    if (!badge) return;
    if (unread > 0) {
      badge.style.display = "";
      badge.textContent = unread > 9 ? "9+" : String(unread);
    } else {
      badge.style.display = "none";
    }
  }

  function clearStudentSlotBadge(requestId) {
    const courseCard = document.querySelector(`[data-id="${requestId}"]`);
    if (courseCard) {
      const badge = courseCard.querySelector(".slot-unread-badge");
      if (badge) badge.remove();
    }
    updateStudentSlotBadgeFromDom();
  }

  function markStudentProposalsAsRead(requestId) {
    const token = localStorage.getItem("access_token");
    if (!token) return;

    $.ajax({
      url: url + "/negotiateTimeSlots.php",
      method: "POST",
      data: {
        access_token: token,
        action: "mark_proposals_read",
        request_id: requestId,
      },
      complete: function () {
        clearStudentSlotBadge(requestId);
      },
    });
  }

  const studentSlotsTemplate = `
  <div class="modal fade" id="studentViewSlotsModal" tabindex="-1" aria-labelledby="studentViewSlotsModalLabel" aria-hidden="true">
    <div class="modal-dialog modal-lg">
      <div class="modal-content">
        <div class="modal-header">
          <h5 class="modal-title" id="studentViewSlotsModalLabel">Créneaux proposés</h5>
          <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
        </div>
        <div class="modal-body">
          <div id="studentProposedSlotsContent"></div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Fermer</button>
          <button type="button" class="btn btn-warning" id="studentCounterProposeBtn">
            <i class="fas fa-reply"></i> Proposer 3 autres créneaux
          </button>
        </div>
      </div>
    </div>
  </div>

  <div class="modal fade" id="studentCounterProposeModal" tabindex="-1" aria-labelledby="studentCounterProposeModalLabel" aria-hidden="true">
    <div class="modal-dialog modal-xl">
      <div class="modal-content">
        <div class="modal-header">
          <h5 class="modal-title" id="studentCounterProposeModalLabel">Proposer 3 nouveaux créneaux</h5>
          <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
        </div>
        <div class="modal-body">
          <div class="alert alert-info">
            <i class="bi bi-info-circle"></i> Sélectionnez <strong>3 créneaux d'une heure</strong> pendant les disponibilités du professeur (en vert).
          </div>
          <div id="studentSelectedSlotsDisplay2" class="mb-3">
            <ul id="studentSelectedSlotsList2" class="list-group"></ul>
          </div>
          <div class="row">
            <div class="col-md-6">
              <h6>Sélectionnez une date</h6>
              <div id="studentCalendar2"></div>
            </div>
            <div class="col-md-6">
              <h6>Disponibilités du professeur en vert (à privilégier)</h6>
              <div id="studentSelectedDate2" class="alert alert-secondary mb-2">Aucune date sélectionnée</div>
              <div id="studentTimeSlotGrid2" class="time-grid"></div>
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Annuler</button>
          <button type="button" class="btn btn-primary" id="submitStudentCounterProposeBtn" disabled>Envoyer ma proposition</button>
        </div>
      </div>
    </div>
  </div>

  <style>
    #studentCalendar2 { display: grid; grid-template-columns: repeat(7, 1fr); gap: 8px; margin-bottom: 20px; }
    #studentCalendar2 .calendar-month-header { grid-column: 1 / -1; text-align: center; font-size: 1.2rem; font-weight: bold; padding: 15px; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; border-radius: 10px; margin-bottom: 10px; }
    #studentCalendar2 .calendar-header { text-align: center; font-weight: bold; padding: 12px 5px; background: linear-gradient(135deg, #f093fb 0%, #f5576c 100%); color: white; border-radius: 8px; font-size: 0.9rem; }
    #studentCalendar2 .calendar-day { text-align: center; padding: 12px 8px; border: 2px solid #e0e0e0; cursor: pointer; border-radius: 10px; transition: all 0.3s; background: white; box-shadow: 0 2px 4px rgba(0,0,0,0.1); }
    #studentCalendar2 .calendar-day:hover:not(.disabled) { background: linear-gradient(135deg, #a8edea 0%, #fed6e3 100%); transform: translateY(-3px); box-shadow: 0 4px 8px rgba(0,0,0,0.2); }
    #studentCalendar2 .calendar-day.disabled { color: #ccc; cursor: not-allowed; background-color: #f8f9fa; opacity: 0.5; }
    #studentCalendar2 .calendar-day.selected { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; font-weight: bold; transform: scale(1.05); box-shadow: 0 4px 12px rgba(102, 126, 234, 0.4); }
    #studentCalendar2 .calendar-day.has-availability { border-color: #28a745; background: linear-gradient(135deg, #d4fc79 0%, #96e6a1 100%); color: #155724; font-weight: 600; }
    #studentCalendar2 .calendar-day.has-availability::after { content: '✓'; display: block; color: #28a745; font-weight: bold; font-size: 0.8rem; }
    #studentCalendar2 .calendar-day.has-availability .calendar-day-name { color: #28a745; font-weight: 600; }
    #studentCalendar2 .calendar-day-number { font-size: 1.1rem; font-weight: bold; }
    #studentCalendar2 .calendar-day-name { font-size: 0.75rem; color: #666; margin-top: 2px; }
    #studentTimeSlotGrid2 { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 12px; max-height: 400px; overflow-y: auto; padding: 10px; }
    #studentTimeSlotGrid2 .time-slot { padding: 15px 10px; border: 2px solid #dee2e6; text-align: center; border-radius: 10px; cursor: pointer; transition: all 0.3s; background: white; font-weight: 500; font-size: 1rem; box-shadow: 0 2px 4px rgba(0,0,0,0.1); }
    #studentTimeSlotGrid2 .time-slot:hover:not(.past) { background: linear-gradient(135deg, #a8edea 0%, #fed6e3 100%); transform: translateY(-2px); box-shadow: 0 4px 8px rgba(0,0,0,0.2); }
    #studentTimeSlotGrid2 .time-slot.available { background: linear-gradient(135deg, #d4fc79 0%, #96e6a1 100%); border-color: #28a745; }
    #studentTimeSlotGrid2 .time-slot.available::before { content: '✓ '; color: #28a745; font-weight: bold; }
    #studentTimeSlotGrid2 .time-slot.unavailable { background: linear-gradient(135deg, #ffecd2 0%, #fcb69f 100%); color: #666; cursor: pointer; opacity: 0.8; border-color: #ff9a76; }
    #studentTimeSlotGrid2 .time-slot.past { background: #f8d7da; color: #842029; cursor: not-allowed; opacity: 0.4; }
    #studentTimeSlotGrid2 .time-slot.selected { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; font-weight: bold; transform: scale(1.05); box-shadow: 0 4px 12px rgba(102, 126, 234, 0.4); }
    .time-slot-card { border: 1px solid #dee2e6; border-radius: 8px; padding: 12px; margin-bottom: 10px; cursor: pointer; transition: all 0.2s; }
    .time-slot-card:hover { background: #f8f9fa; }
  </style>
  `;

  function ensureStudentModals() {
    if (!document.getElementById("studentViewSlotsModal")) {
      document.body.insertAdjacentHTML("beforeend", studentSlotsTemplate);
      bindStudentCounterProposeButtons();
    }
  }

  // Public function
  window.studentViewSlots = function (requestId, courseName, profUsername) {
    ensureStudentModals();
    studentCurrentRequestId = requestId;
    studentCurrentProfUsername = profUsername;
    const token = localStorage.getItem("access_token");
    loadStudentProfessorAvailability(profUsername);

    $.ajax({
      url: url + "/negotiateTimeSlots.php",
      method: "GET",
      data: { access_token: token, request_id: requestId },
      success: function (response) {
        if (response.success) {
          displayStudentProposedSlots(response, courseName);
          markStudentProposalsAsRead(requestId);
          const modal = new bootstrap.Modal(
            document.getElementById("studentViewSlotsModal")
          );
          modal.show();
        } else {
          if (typeof window.showInfoModal === "function") {
            window.showInfoModal(
              "Erreur",
              "Erreur: " +
                (response.error || "Impossible de charger les créneaux"),
              "error"
            );
          } else if (typeof window.showModal === "function") {
            window.showModal(
              "Erreur",
              "Erreur: " +
                (response.error || "Impossible de charger les créneaux"),
              "error"
            );
          }
        }
      },
      error: function (xhr, status, error) {
        if (typeof window.showInfoModal === "function") {
          window.showInfoModal(
            "Erreur",
            "Erreur de connexion: " + error,
            "error"
          );
        } else if (typeof window.showModal === "function") {
          window.showModal("Erreur", "Erreur de connexion: " + error, "error");
        }
      },
    });
  };

  function loadStudentProfessorAvailability(professorUsername) {
    const token = localStorage.getItem("access_token");
    $.ajax({
      url: url + "/getAvailability.php",
      method: "GET",
      data: { access_token: token, professor_username: professorUsername },
      success: function (response) {
        if (response.success && response.availability) {
          studentProfessorAvailability = response.availability;
        } else {
          studentProfessorAvailability = [];
        }
      },
      error: function () {
        studentProfessorAvailability = [];
      },
    });
  }

  function loadStudentOwnAvailability(callback) {
    const token = localStorage.getItem("access_token");
    const username = localStorage.getItem("username");
    $.ajax({
      url: url + "/getAvailability.php",
      method: "GET",
      data: { access_token: token, professor_username: username },
      success: function (response) {
        console.log(
          "✅ Disponibilités chargées pour",
          username,
          ":",
          response.availability
        );
        if (response.success && response.availability) {
          studentOwnAvailability = response.availability;
        } else {
          studentOwnAvailability = [];
        }
        if (callback) callback();
      },
      error: function (xhr, status, error) {
        console.error(
          "❌ Erreur chargement disponibilités:",
          error,
          xhr.responseText
        );
        studentOwnAvailability = [];
        if (callback) callback();
      },
    });
  }
  function displayStudentProposedSlots(data, courseName) {
    ensureStudentModals();
    const container = document.getElementById("studentProposedSlotsContent");
    if (!container) return;

    const professorSlots = data.slots
      .filter((s) => s.proposed_by === "professor")
      .slice(0, 3);
    const studentSlots = data.slots
      .filter((s) => s.proposed_by === "student")
      .slice(0, 3);

    let html = `<h6>Cours: <strong>${courseName}</strong></h6><hr>`;

    if (professorSlots.length > 0) {
      html += `<h6 class="mb-3"><i class="fas fa-chalkboard-teacher text-primary me-2"></i>Créneaux proposés par le professeur:</h6>`;
      professorSlots.forEach((slot, index) => {
        const s = (slot.slot_date || "") + " " + (slot.slot_time || "");
        const dateFormatted = window.ParisDate.date(s);
        const timeFormatted = window.ParisDate.time(s);
        html += `
          <div class="time-slot-card" onclick="studentAcceptSlot(${
            slot.id
          }, '${slot.slot_date}', '${slot.slot_time}', '${dateFormatted}', '${timeFormatted}')">
            <div class="d-flex justify-content-between align-items-center">
              <div>
                <strong>Créneau ${index + 1}</strong><br>
                <i class="fas fa-calendar me-2"></i>${dateFormatted}<br>
                <i class="fas fa-clock me-2"></i>${timeFormatted}
              </div>
              <button class="btn btn-success btn-sm" onclick="event.stopPropagation(); studentAcceptSlot(${ 
                slot.id
              }, '${slot.slot_date}', '${slot.slot_time}', '${dateFormatted}', '${timeFormatted}')">
                <i class="fas fa-check"></i> Accepter
              </button>
            </div>
          </div>`;
      });
    }

    if (studentSlots.length > 0) {
      html += `<h6 class="mb-3"><i class="fas fa-user text-primary me-2"></i>Vos créneaux proposés:</h6>`;
      studentSlots.forEach((slot, index) => {
        const s = (slot.slot_date || "") + " " + (slot.slot_time || "");
        const dateFormatted = window.ParisDate.date(s);
        const timeFormatted = window.ParisDate.time(s);
        html += `
          <div class="time-slot-card" style="opacity: 0.7;">
            <div>
              <strong>Créneau ${index + 1}</strong><br>
              <i class="fas fa-calendar me-2"></i>${dateFormatted}<br>
              <i class="fas fa-clock me-2"></i>${timeFormatted}
              <span class="badge bg-info ms-2">En attente de réponse</span>
            </div>
          </div>`;
      });
    }

    container.innerHTML = html;
  }

  window.studentAcceptSlot = function (slotId, rawDate, rawTime, dateFormatted, timeFormatted) {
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
              "Ce créneau est entièrement dépassé. Proposez de nouveaux créneaux au professeur.",
              "warning"
            );
            return;
          }
        }
      }
    } catch (e) {
      // If parsing fails, fall through to normal confirm flow
    }
    // Fermer d'abord le modal de visualisation des créneaux
    const viewModal = bootstrap.Modal.getInstance(
      document.getElementById("studentViewSlotsModal")
    );
    if (viewModal) {
      viewModal.hide();
    }

    // Attendre que le modal se ferme avant d'afficher le modal de confirmation
    setTimeout(function () {
      const confirmLabel = document.getElementById("confirmModalLabel");
      const confirmBody = document.getElementById("confirmModalBody");
      const confirmBtn = document.getElementById("confirmModalConfirm");

      if (confirmLabel && confirmBody) {
        confirmLabel.innerHTML =
          '<i class="fas fa-calendar-check text-primary me-2"></i>Accepter ce créneau ?';
        confirmBody.innerHTML = `
          <div class="alert alert-info mb-3">
            <i class="fas fa-calendar me-2"></i><strong>${dateFormatted}</strong><br>
            <i class="fas fa-clock me-2"></i><strong>${timeFormatted}</strong>
          </div>
          <p class="text-muted"><small>Vous devrez ensuite payer <strong>${window.PAYMENT_AMOUNT_EURO}€</strong> pour finaliser la réservation.</small></p>
        `;

        // Détacher tous les anciens listeners
        confirmBtn.replaceWith(confirmBtn.cloneNode(true));
        const newConfirmBtn = document.getElementById("confirmModalConfirm");

        // Ajouter le nouveau listener
        newConfirmBtn.addEventListener("click", function () {
          const token = localStorage.getItem("access_token");
          $.ajax({
            url: url + "/negotiateTimeSlots.php",
            method: "POST",
            data: {
              access_token: token,
              action: "accept_slot",
              request_id: studentCurrentRequestId,
              slot_id: slotId,
            },
            success: function (response) {
              if (response.success) {
                // Fermer le modal de confirmation
                const confirmModal = bootstrap.Modal.getInstance(
                  document.getElementById("confirmModal")
                );
                if (confirmModal) confirmModal.hide();

                // Afficher un modal de succès
                showInfoModal(
                  "Succès",
                  "Créneau accepté! Vous devez maintenant effectuer le paiement pour finaliser votre réservation.",
                  "success"
                );

                // Recharger après 2 secondes
                setTimeout(function () {
                  // Fermer tous les modals avant le reload
                  const universalModal =
                    document.getElementById("universalModal");
                  if (universalModal) {
                    const instance =
                      bootstrap.Modal.getInstance(universalModal);
                    if (instance) instance.hide();
                  }
                  // Forcer le reload après une courte pause
                  setTimeout(function () {
                    location.reload();
                  }, 200);
                }, 2000);
              } else {
                showInfoModal(
                  "Erreur",
                  response.error || "Impossible d'accepter le créneau",
                  "error"
                );
              }
            },
            error: function (xhr, status, error) {
              showInfoModal("Erreur", "Erreur de connexion: " + error, "error");
            },
          });
        });

        const confirmModal = new bootstrap.Modal(
          document.getElementById("confirmModal")
        );
        confirmModal.show();
      }
    }, 300);
  };

  function bindStudentCounterProposeButtons() {
    const btn = document.getElementById("studentCounterProposeBtn");
    if (btn) {
      btn.addEventListener("click", function () {
        console.log("🔵 Bouton contre-proposition cliqué");
        const viewModal = bootstrap.Modal.getInstance(
          document.getElementById("studentViewSlotsModal")
        );
        if (viewModal) viewModal.hide();
        studentSelectedTimeSlots2 = [];
        studentSelectedCalendarDate2 = null;
        // Charger les disponibilités du PROFESSEUR (pas de l'élève)
        console.log(
          "🔵 Appel loadStudentProfessorAvailability pour",
          studentCurrentProfUsername
        );
        loadStudentProfessorAvailability(studentCurrentProfUsername);
        // Attendre un peu et générer le calendrier
        setTimeout(() => {
          console.log(
            "🔵 Callback après chargement, studentProfessorAvailability:",
            studentProfessorAvailability
          );
          generateStudentCalendar2();
          updateStudentSelectedSlotsDisplay2();
          const modalEl = document.getElementById("studentCounterProposeModal");
          const modal = new bootstrap.Modal(modalEl);
          // Nettoyage du backdrop noir éventuel avant d'afficher le modal
          document.querySelectorAll('.modal-backdrop').forEach(el => el.remove());
          document.body.classList.remove('modal-open');
          document.body.style.overflow = '';
          document.body.style.paddingRight = '';
          modal.show();
          // Nettoyage aussi à la fermeture du modal
          modalEl.addEventListener('hidden.bs.modal', function cleanupBackdrop() {
            document.querySelectorAll('.modal-backdrop').forEach(el => el.remove());
            document.body.classList.remove('modal-open');
            document.body.style.overflow = '';
            document.body.style.paddingRight = '';
            modalEl.removeEventListener('hidden.bs.modal', cleanupBackdrop);
          });
        }, 300);
      });
    }
  }

  function bindStudentSubmitCounter() {
    const btn = document.getElementById("submitStudentCounterProposeBtn");
    if (!btn) return;
    btn.addEventListener("click", function () {
      if (
        studentSelectedTimeSlots2.length < 1 ||
        studentSelectedTimeSlots2.length > 3
      ) {
        if (typeof window.showInfoModal === "function") {
          window.showInfoModal(
            "Créneaux",
            "Veuillez sélectionner entre 1 et 3 créneaux.",
            "warning"
          );
        } else if (typeof window.showModal === "function") {
          window.showModal(
            "Créneaux",
            "Veuillez sélectionner entre 1 et 3 créneaux.",
            "warning"
          );
        }
        return;
      }
      const token = localStorage.getItem("access_token");
      const originalText = btn.textContent;
      btn.disabled = true;
      btn.innerHTML =
        '<span class="spinner-border spinner-border-sm"></span> Envoi...';

      $.ajax({
        url: url + "/negotiateTimeSlots.php",
        method: "POST",
        data: {
          access_token: token,
          action: "counter_propose",
          request_id: studentCurrentRequestId,
          new_slots: JSON.stringify(studentSelectedTimeSlots2),
        },
        success: function (response) {
          btn.disabled = false;
          btn.textContent = originalText;

          if (response.success) {
            // 1. Récupérer l'instance du modal et la fermer
            const modalEl = document.getElementById(
              "studentCounterProposeModal"
            );
            const modalInstance = bootstrap.Modal.getInstance(modalEl);
            if (modalInstance) {
              modalInstance.hide();
            }

            // 2. NETTOYAGE FORCE DU BACKDROP (Correction de l'écran noir)
            // On attend un tout petit peu que l'animation de fermeture commence
            setTimeout(() => {
              document
                .querySelectorAll(".modal-backdrop")
                .forEach((el) => el.remove());
              document.body.classList.remove("modal-open");
              document.body.style.overflow = "";
              document.body.style.paddingRight = "";

              // 3. Affichage du succès après nettoyage
              showSuccessUniversalModal();
            }, 300);
          } else {
            if (typeof window.showInfoModal === "function") {
              window.showInfoModal(
                "Erreur",
                "Erreur: " + (response.error || "Une erreur est survenue"),
                "error"
              );
            } else if (typeof window.showModal === "function") {
              window.showModal(
                "Erreur",
                "Erreur: " + (response.error || "Une erreur est survenue"),
                "error"
              );
            }
          }
        },
        error: function (xhr, status, error) {
          btn.disabled = false;
          btn.textContent = originalText;
          if (typeof window.showInfoModal === "function") {
            window.showInfoModal(
              "Erreur",
              "Erreur de connexion: " + error,
              "error"
            );
          } else if (typeof window.showModal === "function") {
            window.showModal(
              "Erreur",
              "Erreur de connexion: " + error,
              "error"
            );
          }
        },
      });
    });
  }

  // Fonction isolée pour afficher le modal de succès final
  function showSuccessUniversalModal() {
    let slotsHTML =
      '<div class="mb-3 text-center"><i class="fas fa-check-circle" style="font-size: 3rem; color: #198754;"></i></div>';
    slotsHTML += '<strong>Créneaux proposés:</strong><ul class="mb-0">';
    studentSelectedTimeSlots2.forEach((slot, index) => {
      const dateStr = window.ParisDate.date(slot.date);
      slotsHTML += `<li>${index + 1}. ${dateStr} à ${slot.time}</li>`;
    });
    slotsHTML += "</ul>";

    const universalModalLabel = document.getElementById("universalModalLabel");
    const universalModalBody = document.getElementById("universalModalBody");

    if (universalModalLabel && universalModalBody) {
      universalModalLabel.innerHTML =
        '<i class="fas fa-check-circle" style="color: #198754;"></i> Proposition envoyée !';
      universalModalBody.innerHTML = slotsHTML;

      const universalModal = new bootstrap.Modal(
        document.getElementById("universalModal")
      );
      universalModal.show();
    }
  }

  function generateStudentCalendar2() {
    const calendarDiv = document.getElementById("studentCalendar2");
    if (!calendarDiv) return;
    calendarDiv.innerHTML = "";
    const dayHeaders = ["Dim", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam"];
    const dayMapping = {
      0: "dimanche",
      1: "lundi",
      2: "mardi",
      3: "mercredi",
      4: "jeudi",
      5: "vendredi",
      6: "samedi",
    };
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

    const tp = window.ParisDate.todayParts();
    const today = new Date(tp.y, tp.mo - 1, tp.d);
    today.setHours(0, 0, 0, 0);

    let currentMonth = null;
    let firstDayAdded = false;

    // Limiter aux prochains 27 jours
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
            calendarDiv.appendChild(document.createElement("div"));
          }
          firstDayAdded = true;
        }
      }

      const dayOfWeek = date.getDay();
      const dayName = dayMapping[dayOfWeek];
      const hasStudentAvailability = studentProfessorAvailability.some(
        (slot) => slot.day_of_week.toLowerCase() === dayName
      );
      console.log(
        `Jour ${dayName}:`,
        hasStudentAvailability ? "✅ HAS AVAILABILITY" : "❌ NO AVAILABILITY",
        "disponibilités:",
        studentProfessorAvailability
      );
      const dayDiv = document.createElement("div");
      dayDiv.className = "calendar-day";
      if (hasStudentAvailability) dayDiv.classList.add("has-availability");
      // On n'interdit plus la sélection du jour même (i === 0)
      // Créer dateStr en heure locale, pas en UTC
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
        if (!dayDiv.classList.contains("disabled"))
          selectStudentDate2(dateStr, dayName, dayDiv);
      });
      calendarDiv.appendChild(dayDiv);
    }
  }

  function selectStudentDate2(dateStr, dayOfWeek, element) {
    document
      .querySelectorAll("#studentCalendar2 .calendar-day")
      .forEach((d) => d.classList.remove("selected"));
    element.classList.add("selected");
    studentSelectedCalendarDate2 = { date: dateStr, dayOfWeek: dayOfWeek };
    // Parse date without timezone offset to avoid day shift
    const [year, month, day] = dateStr.split("-").map(Number);
    const dateObj = new Date(year, month - 1, day);
    const formatted = dateObj.toLocaleDateString("fr-FR", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    });
    const label = document.getElementById("studentSelectedDate2");
    if (label)
      label.innerHTML = `<strong>Date sélectionnée:</strong> ${formatted}`;
    generateStudentTimeSlots2(dayOfWeek, dateStr);
  }

  function generateStudentTimeSlots2(dayOfWeek, dateStr) {
    const gridDiv = document.getElementById("studentTimeSlotGrid2");
    if (!gridDiv) return;
    gridDiv.innerHTML = "";
    const availableSlots = studentProfessorAvailability.filter(
      (slot) => slot.day_of_week.toLowerCase() === dayOfWeek.toLowerCase()
    );
    const now = new Date();

    // Générer tous les créneaux de 8h à 20h
    for (let hour = 8; hour < 20; hour++) {
      const timeStr = `${String(hour).padStart(2, "0")}:00:00`;
      const displayTime = `${String(hour).padStart(2, "0")}:00`;
      // Fin du créneau en heure de Paris → instant réel
      const slotStartTime = window.ParisDate.instant(dateStr + " " + timeStr);
      const slotEndTime = slotStartTime
        ? new Date(slotStartTime.getTime() + 3600000)
        : null;
      // Considérer passé uniquement si la fin de créneau est passée
      const isPast = slotEndTime ? slotEndTime <= now : false;
      const isSelected = studentSelectedTimeSlots2.some(
        (s) => s.date === dateStr && s.time === timeStr
      );

      // Vérifier si ce créneau est dans les disponibilités du PROFESSEUR
      const isAvailable = availableSlots.some((slot) => {
        const slotStart = parseInt(slot.start_time.split(":")[0]);
        const slotEnd = parseInt(slot.end_time.split(":")[0]);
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
          slotDiv.title = "Disponibilité du professeur";
        } else {
          slotDiv.classList.add("unavailable");
          slotDiv.title =
            "Hors disponibilités (vous pouvez quand même proposer)";
        }

        if (isSelected) slotDiv.classList.add("selected");

        slotDiv.addEventListener("click", function () {
          toggleStudentTimeSlot2(dateStr, timeStr, displayTime, slotDiv);
        });
      }

      gridDiv.appendChild(slotDiv);
    }
  }

  function toggleStudentTimeSlot2(date, time, displayTime, element) {
    const index = studentSelectedTimeSlots2.findIndex(
      (s) => s.date === date && s.time === time
    );
    if (index >= 0) {
      studentSelectedTimeSlots2.splice(index, 1);
      element.classList.remove("selected");
    } else {
      if (studentSelectedTimeSlots2.length >= 3) {
        if (typeof window.showInfoModal === "function") {
          window.showInfoModal(
            "Créneaux",
            "Vous pouvez sélectionner au maximum 3 créneaux.",
            "warning"
          );
        } else if (typeof window.showModal === "function") {
          window.showModal(
            "Créneaux",
            "Vous pouvez sélectionner au maximum 3 créneaux.",
            "warning"
          );
        }
        return;
      }
      studentSelectedTimeSlots2.push({ date, time, displayTime });
      element.classList.add("selected");
    }
    updateStudentSelectedSlotsDisplay2();
  }

  function updateStudentSelectedSlotsDisplay2() {
    const countSpan = document.getElementById("studentSlotCount2");
    const listUl = document.getElementById("studentSelectedSlotsList2");
    const submitBtn = document.getElementById("submitStudentCounterProposeBtn");
    if (!listUl || !submitBtn) return;
    if (countSpan) countSpan.textContent = studentSelectedTimeSlots2.length;
    listUl.innerHTML = "";
    studentSelectedTimeSlots2.forEach((slot, index) => {
      const li = document.createElement("li");
      li.className = "list-group-item";
      const dayName = window.ParisDate.date(slot.date, { weekday: "long" });
      const dayNameDisplay = dayName.charAt(0).toUpperCase() + dayName.slice(1);
      const formatted = window.ParisDate.date(slot.date, {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      });
      li.innerHTML = `<span><strong>Créneau ${
        index + 1
      }:</strong> ${dayNameDisplay} ${formatted} à ${
        slot.displayTime
      }</span><button class="btn btn-sm btn-danger" onclick="removeStudentSlot2(${index})"><i class="bi bi-trash me-1"></i> Retirer</button>`;
      listUl.appendChild(li);
    });
    submitBtn.disabled =
      studentSelectedTimeSlots2.length < 1 ||
      studentSelectedTimeSlots2.length > 3;
  }

  window.removeStudentSlot2 = function (index) {
    studentSelectedTimeSlots2.splice(index, 1);
    updateStudentSelectedSlotsDisplay2();
    if (studentSelectedCalendarDate2) {
      generateStudentTimeSlots2(
        studentSelectedCalendarDate2.dayOfWeek,
        studentSelectedCalendarDate2.date
      );
    }
  };

  document.addEventListener("DOMContentLoaded", () => {
    ensureStudentModals();
    bindStudentCounterProposeButtons();
    bindStudentSubmitCounter();
  });
})();
