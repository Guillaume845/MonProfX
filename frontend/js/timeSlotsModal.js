// Extracted from TimeSlotsModal.tpl.html for global availability
let selectedTimeSlots = [];
let professorAvailability = [];
let currentProfCourseId = null;
let currentProfessorUsername = null;
let selectedCalendarDate = null;

const timeSlotsModalTemplate = `
<div class="modal fade" id="timeSlotsModal" tabindex="-1" aria-labelledby="timeSlotsModalLabel" aria-hidden="true">
  <div class="modal-dialog modal-xl">
    <div class="modal-content">
      <div class="modal-header">
        <div class="w-100 text-center">
          <div class="alert alert-info mb-0 mx-auto" style="max-width: 90%; font-size: 1rem; padding: 12px;">
            <span id="instructionText">Proposez <strong>1 à 3 créneaux d'une heure</strong> au professeur. Le professeur pourra accepter un de vos créneaux ou en proposer d'autres.</span>
          </div>
        </div>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
      </div>
      <div class="modal-body">
        <div class="alert alert-secondary mb-3">
          <div id="selectedSlotsDisplay">
            <ul id="selectedSlotsList" class="list-group list-group-flush"></ul>
            <div id="noSlotsMessage" class="text-muted fst-italic">Aucun créneau sélectionné</div>
          </div>
        </div>
        <div class="row">
          <div class="col-md-6">
            <h6>Sélectionnez une date</h6>
            <div id="calendar"></div>
          </div>
          <div class="col-md-6">
            <h6><span id="timeSlotsTitle">Disponibilités du professeur en vert (à privilégier)</span></h6>
            <div id="selectedDate" class="alert alert-secondary mb-2">Aucune date sélectionnée</div>
            <div id="timeSlotGrid" class="time-grid"></div>
          </div>
        </div>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Annuler</button>
        <button type="button" class="btn btn-primary" id="submitTimeSlotsBtn" disabled>Envoyer la demande</button>
      </div>
    </div>
  </div>
</div>
<style>
  #calendar { display: grid; grid-template-columns: repeat(7, 1fr); gap: 5px; margin-bottom: 20px; }
  .calendar-month-header { grid-column: 1 / -1; text-align: center; font-size: 1.2rem; font-weight: bold; padding: 15px; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; border-radius: 10px; margin-bottom: 10px; }
  .calendar-header { text-align: center; font-weight: bold; padding: 12px 5px; background: linear-gradient(135deg, #f093fb 0%, #f5576c 100%); color: white; border-radius: 8px; font-size: 0.9rem; }
  .calendar-day { text-align: center; padding: 12px 8px; border: 2px solid #e0e0e0; cursor: pointer; border-radius: 10px; transition: all 0.3s; background: white; box-shadow: 0 2px 4px rgba(0,0,0,0.1); }
  .calendar-day:hover:not(.disabled) { background: linear-gradient(135deg, #a8edea 0%, #fed6e3 100%); transform: translateY(-3px); box-shadow: 0 4px 8px rgba(0,0,0,0.2); }
  .calendar-day.disabled { color: #ccc; cursor: not-allowed; background-color: #f8f9fa; opacity: 0.5; }
  .calendar-day.selected { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; font-weight: bold; transform: scale(1.05); box-shadow: 0 4px 12px rgba(102, 126, 234, 0.4); }
  .calendar-day.has-availability { border-color: #28a745; border-width: 3px; background: linear-gradient(135deg, #28a745 0%, #20c997 100%); color: white; font-weight: bold; box-shadow: 0 3px 8px rgba(40, 167, 69, 0.4); }
  .calendar-day.has-availability .calendar-day-name { color: white; font-weight: bold; }
  .calendar-day-number { font-size: 1.1rem; font-weight: bold; }
  .calendar-day-name { font-size: 0.75rem; color: #666; margin-top: 2px; }
  .time-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 12px; max-height: 400px; overflow-y: auto; padding: 10px; }
  .time-slot { padding: 15px 10px; border: 2px solid #dee2e6; text-align: center; border-radius: 10px; cursor: pointer; transition: all 0.3s; background: white; font-weight: 500; font-size: 1rem; box-shadow: 0 2px 4px rgba(0,0,0,0.1); }
  .time-slot:hover:not(.past) { background: linear-gradient(135deg, #a8edea 0%, #fed6e3 100%); transform: translateY(-2px); box-shadow: 0 4px 8px rgba(0,0,0,0.2); }
  .time-slot.available { background: linear-gradient(135deg, #28a745 0%, #20c997 100%); border-color: #28a745; border-width: 3px; color: white; font-weight: bold; box-shadow: 0 3px 8px rgba(40, 167, 69, 0.4); }
  .time-slot.unavailable { background: linear-gradient(135deg, #ffecd2 0%, #fcb69f 100%); color: #666; cursor: pointer; opacity: 0.8; border-color: #ff9a76; }
  .time-slot.past { background: #f8d7da; color: #842029; cursor: not-allowed; opacity: 0.4; }
  .time-slot.selected { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; font-weight: bold; transform: scale(1.05); box-shadow: 0 4px 12px rgba(102, 126, 234, 0.4); }
  #selectedSlotsList .list-group-item { display: flex; justify-content: space-between; align-items: center; border-radius: 8px; margin-bottom: 8px; background: linear-gradient(135deg, #ffecd2 0%, #fcb69f 100%); border: none; }
</style>`;

const dayMapping = {
  0: "dimanche",
  1: "lundi",
  2: "mardi",
  3: "mercredi",
  4: "jeudi",
  5: "vendredi",
  6: "samedi",
};

function openTimeSlotsModal(profCourseId, professorUsername) {
  currentProfCourseId = profCourseId;
  currentProfessorUsername = professorUsername;
  selectedTimeSlots = [];
  selectedCalendarDate = null;

  let modalEl = document.getElementById("timeSlotsModal");
  if (!modalEl) {
    console.warn(
      "timeSlotsModal introuvable dans le DOM, injection du template par défaut"
    );
    document.body.insertAdjacentHTML("beforeend", timeSlotsModalTemplate);
    modalEl = document.getElementById("timeSlotsModal");
    bindSubmitTimeSlots();
  }
  const modal = new bootstrap.Modal(modalEl);

  // Mettre à jour le texte d'instruction avec le nom du professeur
  const instructionElement = document.getElementById("instructionText");
  if (instructionElement) {
    instructionElement.innerHTML = `Proposez <strong>1 à 3 créneaux d'une heure</strong> à ${professorUsername}. Le professeur pourra accepter un de vos créneaux ou en proposer d'autres.`;
  }

  // Mettre à jour le titre des créneaux avec le nom du professeur
  const timeSlotsTitle = document.getElementById("timeSlotsTitle");
  if (timeSlotsTitle) {
    timeSlotsTitle.textContent = `Disponibilités de ${professorUsername} en vert (à privilégier)`;
  }

  modal.show();

  // Charger les disponibilités PUIS générer le calendrier
  loadProfessorAvailability(professorUsername, function () {
    generateCalendar();
    updateSelectedSlotsDisplay();
  });
}

function loadProfessorAvailability(professorUsername, callback) {
  const token = localStorage.getItem("access_token");
  $.ajax({
    url: url + "/getAvailability.php",
    method: "GET",
    data: {
      access_token: token,
      professor_username: professorUsername,
    },
    success: function (response) {
      if (response.success && response.availability) {
        professorAvailability = response.availability;
        console.log(
          "✅ Disponibilités chargées pour",
          professorUsername,
          ":",
          professorAvailability
        );
      } else {
        console.error("❌ Erreur chargement disponibilités:", response.error);
        professorAvailability = [];
      }
      if (callback) callback();
    },
    error: function (xhr, status, error) {
      console.error("❌ Erreur AJAX:", error, xhr.responseText);
      professorAvailability = [];
      if (callback) callback();
    },
  });
}

function generateCalendar() {
  const calendarDiv = document.getElementById("calendar");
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

    // Ajouter l'en-tête du mois si changement de mois
    if (currentMonth !== monthYear) {
      currentMonth = monthYear;

      // Ajouter l'en-tête du mois
      const monthHeader = document.createElement("div");
      monthHeader.className = "calendar-month-header";
      monthHeader.textContent = `${
        monthNames[date.getMonth()]
      } ${date.getFullYear()}`;
      calendarDiv.appendChild(monthHeader);

      // Ajouter les en-têtes des jours
      dayHeaders.forEach((day) => {
        const header = document.createElement("div");
        header.className = "calendar-header";
        header.textContent = day;
        calendarDiv.appendChild(header);
      });

      // Ajouter des cellules vides pour aligner le premier jour du mois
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
    const hasAvailability = professorAvailability.some(
      (slot) => slot.day_of_week.toLowerCase() === dayName
    );

    const dayDiv = document.createElement("div");
    dayDiv.className = "calendar-day";
    if (hasAvailability) dayDiv.classList.add("has-availability");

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
      if (!dayDiv.classList.contains("disabled")) {
        selectDate(dateStr, dayName, dayDiv);
      }
    });

    calendarDiv.appendChild(dayDiv);
  }
}

function selectDate(dateStr, dayOfWeek, element) {
  document
    .querySelectorAll(".calendar-day")
    .forEach((d) => d.classList.remove("selected"));
  element.classList.add("selected");
  selectedCalendarDate = { date: dateStr, dayOfWeek: dayOfWeek };

  // Parser la date correctement sans décalage de fuseau horaire
  const [year, month, day] = dateStr.split("-").map(Number);
  const dateObj = new Date(year, month - 1, day);
  const formatted = dateObj.toLocaleDateString("fr-FR", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  const selectedDateEl = document.getElementById("selectedDate");
  if (selectedDateEl)
    selectedDateEl.innerHTML = `<strong>Date sélectionnée:</strong> ${formatted}`;

  generateTimeSlots(dayOfWeek, dateStr);
}

function generateTimeSlots(dayOfWeek, dateStr) {
  const gridDiv = document.getElementById("timeSlotGrid");
  if (!gridDiv) return;
  gridDiv.innerHTML = "";

  // Parser la date correctement pour éviter les décalages de fuseau horaire
  const [year, month, day] = dateStr.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  const actualDayOfWeek = date.getDay();
  const actualDayName = dayMapping[actualDayOfWeek];

  console.log(
    "📅 Génération créneaux pour:",
    dateStr,
    "Jour attendu:",
    dayOfWeek,
    "Jour réel:",
    actualDayName,
    "Décalage:",
    dayOfWeek !== actualDayName
  );

  const availableSlots = professorAvailability.filter(
    (slot) => slot.day_of_week.toLowerCase() === actualDayName.toLowerCase()
  );
  console.log(
    "🔍 Créneaux disponibles pour",
    actualDayName,
    ":",
    availableSlots
  );

  const now = new Date();
  // Jour courant à Paris (pas le fuseau de l'appareil)
  const todayStr = window.ParisDate.dayKey(now);

  // Générer tous les créneaux sur 24h (00:00 à 23:00)
  for (let hour = 0; hour < 24; hour++) {
    const timeStr = `${String(hour).padStart(2, "0")}:00:00`;
    const displayTime = `${String(hour).padStart(2, "0")}:00`;
    // Fin du créneau en heure de Paris → instant réel (comparaison fiable)
    const slotStart = window.ParisDate.instant(dateStr + " " + timeStr);
    const slotEndTime = slotStart
      ? new Date(slotStart.getTime() + 3600000)
      : null;
    // Désactiver les créneaux passés pour aujourd'hui et avant
    let isPast = false;
    if (dateStr < todayStr) {
      isPast = true;
    } else if (dateStr === todayStr) {
      isPast = slotEndTime ? slotEndTime <= now : false;
    }
    const isSelected = selectedTimeSlots.some(
      (s) => s.date === dateStr && s.time === timeStr
    );

    // Vérifier si ce créneau est dans les disponibilités du prof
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
        slotDiv.title = "Hors disponibilités (vous pouvez quand même proposer)";
      }

      if (isSelected) slotDiv.classList.add("selected");

      slotDiv.addEventListener("click", function () {
        toggleTimeSlot(dateStr, timeStr, displayTime);
      });
    }

    gridDiv.appendChild(slotDiv);
  }
}

function toggleTimeSlot(dateStr, timeStr, displayTime) {
  const index = selectedTimeSlots.findIndex(
    (slot) => slot.date === dateStr && slot.time === timeStr
  );
  if (index !== -1) {
    selectedTimeSlots.splice(index, 1);
  } else {
    if (selectedTimeSlots.length >= 3) {
      if (typeof window.showInfoModal === "function") {
        window.showInfoModal(
          "Créneaux",
          "Vous ne pouvez sélectionner que 3 créneaux maximum.",
          "warning"
        );
      } else if (typeof window.showModal === "function") {
        window.showModal(
          "Créneaux",
          "Vous ne pouvez sélectionner que 3 créneaux maximum.",
          "warning"
        );
      }
      return;
    }
    // Récupérer le nom du jour
    const [year, month, day] = dateStr.split("-").map(Number);
    const dateObj = new Date(year, month - 1, day);
    const dayOfWeekName = dateObj.toLocaleDateString("fr-FR", {
      weekday: "long",
    });
    selectedTimeSlots.push({
      date: dateStr,
      time: timeStr,
      display: displayTime,
      dayName: dayOfWeekName,
    });
  }
  updateSelectedSlotsDisplay();
  
  // Utiliser la date passée en paramètre au lieu de selectedCalendarDate qui peut être null
  if (selectedCalendarDate) {
    generateTimeSlots(selectedCalendarDate.dayOfWeek, selectedCalendarDate.date);
  } else {
    // Fallback: recalculer le jour de la semaine à partir de dateStr
    const [year, month, day] = dateStr.split("-").map(Number);
    const dateObj = new Date(year, month - 1, day);
    const dayOfWeek = dayMapping[dateObj.getDay()];
    generateTimeSlots(dayOfWeek, dateStr);
  }
}

function updateSelectedSlotsDisplay() {
  const list = document.getElementById("selectedSlotsList");
  const noSlotsMessage = document.getElementById("noSlotsMessage");
  const submitBtn = document.getElementById("submitTimeSlotsBtn");
  if (!list || !noSlotsMessage || !submitBtn) return;

  list.innerHTML = "";

  if (selectedTimeSlots.length === 0) {
    noSlotsMessage.style.display = "block";
  } else {
    noSlotsMessage.style.display = "none";
    selectedTimeSlots.forEach((slot) => {
      const item = document.createElement("li");
      item.className = "list-group-item";
      const dayNameDisplay = slot.dayName
        ? slot.dayName.charAt(0).toUpperCase() + slot.dayName.slice(1)
        : "";
      item.innerHTML = `<span>📅 ${dayNameDisplay} ${slot.date} à ${slot.display}</span><button class="btn btn-sm btn-outline-danger">Retirer</button>`;
      item.querySelector("button").addEventListener("click", function () {
        removeSlot(slot.date, slot.time);
      });
      list.appendChild(item);
    });
  }

  submitBtn.disabled =
    selectedTimeSlots.length < 1 || selectedTimeSlots.length > 3;
}

function removeSlot(date, time) {
  const index = selectedTimeSlots.findIndex(
    (slot) => slot.date === date && slot.time === time
  );
  if (index !== -1) {
    selectedTimeSlots.splice(index, 1);
    updateSelectedSlotsDisplay();
    if (selectedCalendarDate)
      generateTimeSlots(
        selectedCalendarDate.dayOfWeek,
        selectedCalendarDate.date
      );
  }
}

function bindSubmitTimeSlots() {
  const btn = document.getElementById("submitTimeSlotsBtn");
  if (!btn) return;
  btn.addEventListener("click", function () {
    const token = localStorage.getItem("access_token");
    const username = localStorage.getItem("username");

    if (selectedTimeSlots.length < 1 || selectedTimeSlots.length > 3) {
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

    const originalText = btn.textContent;
    btn.disabled = true;
    btn.innerHTML =
      '<span class="spinner-border spinner-border-sm"></span> Envoi...';

    console.log("🚀 Envoi demande de cours...", {
      url: url + "/sDemanderCoursAvecCreneaux.php",
      prof_course_id: currentProfCourseId,
      username: username,
      time_slots: selectedTimeSlots,
      token_exists: !!token,
      token_length: token ? token.length : 0
    });

    const postData = {
      access_token: token,
      username: username,
      prof_course_id: currentProfCourseId,
      time_slots: JSON.stringify(selectedTimeSlots),
    };
    console.log("📦 Données POST:", postData);

    $.ajax({
      url: url + "/sDemanderCoursAvecCreneaux.php",
      method: "POST",
      contentType: "application/x-www-form-urlencoded; charset=UTF-8",
      dataType: "json",
      data: postData,
      timeout: 30000,
      success: function (response) {
        console.log("✅ Réponse reçue (brute):", response);
        btn.disabled = false;
        btn.textContent = originalText;
        
        // Parser la réponse si c'est une chaîne
        if (typeof response === "string") {
          try {
            response = JSON.parse(response);
          } catch (e) {
            console.error("Erreur parsing réponse:", e);
          }
        }
        
        console.log("Réponse demande cours:", response);

        if (response && response.success) {
          const modal = bootstrap.Modal.getInstance(
            document.getElementById("timeSlotsModal")
          );
          if (modal) modal.hide();

          // Attendre que le modal timeSlotsModal soit complètement fermé avant d'afficher le succès
          const timeSlotsModalEl = document.getElementById("timeSlotsModal");
          
          function showSuccessAndReload() {
            console.log("🎉 Affichage modal de succès...");
            console.log("window.showInfoModal disponible:", typeof window.showInfoModal === "function");
            if (typeof window.showInfoModal === "function") {
              window.showInfoModal(
                "Demande envoyée !",
                "<p>" + (response.message || "Votre demande a été envoyée avec succès !") + "</p>" +
                "<p class='text-muted small'>Le professeur recevra une notification avec vos propositions de créneaux.</p>",
                "success"
              );
              console.log("✅ showInfoModal appelé");
            } else {
              console.log("⚠️ showInfoModal non disponible, utilisation de alert()");
              alert(response.message || "Demande envoyée avec succès !");
            }
            // Recharger la page après un délai suffisant pour voir le modal,
            // sauf si le mode debug est activé via localStorage
            try {
              var skipReload = (localStorage.getItem('no_reload_after_request') === '1');
              if (skipReload) {
                console.log('⏸️ Debug: auto-reload désactivé (no_reload_after_request=1)');
              } else {
                setTimeout(function() {
                  window.location.reload();
                }, 6000); // délai allongé pour permettre l'inspection Réseau
              }
            } catch (e) {
              setTimeout(function() { window.location.reload(); }, 6000);
            }
          }
          
          // Attendre l'événement hidden.bs.modal ou un timeout de sécurité
          if (timeSlotsModalEl) {
            const onHidden = function() {
              timeSlotsModalEl.removeEventListener("hidden.bs.modal", onHidden);
              setTimeout(showSuccessAndReload, 100);
            };
            timeSlotsModalEl.addEventListener("hidden.bs.modal", onHidden);
            // Timeout de sécurité si l'événement ne se déclenche pas
            setTimeout(function() {
              timeSlotsModalEl.removeEventListener("hidden.bs.modal", onHidden);
              showSuccessAndReload();
            }, 800);
          } else {
            setTimeout(showSuccessAndReload, 500);
          }
        } else {
          // Fermer le modal avant d'afficher l'erreur
          const modal = bootstrap.Modal.getInstance(
            document.getElementById("timeSlotsModal")
          );
          if (modal) modal.hide();
          
          // Attendre que le modal soit fermé avant d'afficher l'erreur
          setTimeout(function() {
            console.log("❌ Affichage erreur:", response.error);
            if (typeof window.showInfoModal === "function") {
              window.showInfoModal(
                "Erreur",
                response.error || "Une erreur est survenue",
                "error"
              );
            } else if (typeof window.showModal === "function") {
              window.showModal(
                "Erreur",
                response.error || "Une erreur est survenue",
                "error"
              );
            } else {
              alert(response.error || "Une erreur est survenue");
            }
          }, 400);
        }
      },
      error: function (xhr, status, error) {
        btn.disabled = false;
        btn.textContent = originalText;
        
        // Fermer le modal avant d'afficher l'erreur
        const modal = bootstrap.Modal.getInstance(
          document.getElementById("timeSlotsModal")
        );
        if (modal) modal.hide();
        
        // Essayer de parser la réponse JSON pour récupérer le message d'erreur
        let errorMessage = "Erreur de connexion: " + error;
        try {
          if (xhr.responseText) {
            const jsonResponse = JSON.parse(xhr.responseText);
            if (jsonResponse && jsonResponse.error) {
              errorMessage = jsonResponse.error;
            }
          }
        } catch (e) {
          console.log("Impossible de parser la réponse d'erreur:", e);
        }
        
        setTimeout(function() {
          if (typeof window.showInfoModal === "function") {
            window.showInfoModal("Erreur", errorMessage, "error");
          } else if (typeof window.showModal === "function") {
            window.showModal("Erreur", errorMessage, "error");
          } else {
            alert(errorMessage);
          }
        }, 400);
      },
    });
  });
}

document.addEventListener("DOMContentLoaded", () => {
  bindSubmitTimeSlots();
});
