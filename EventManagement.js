/* Event Management - standalone application.
 * This file does not modify or depend on the NKD Sadhna App's JavaScript files.
 */
"use strict";

const CONTACTS = {
  Prabhuji: "9818309304",
  MSP: "7503608364",
};

const SEWA_CONFIG = {
  SESSION_KEY: "EVENT_MANAGEMENT_LOGIN",
  TIME_ZONE: "Asia/Kolkata",
};

const SEWA_ROLES = {
  "Luggage Coordinator": "Luggage",
  "Cooking Coordinator": "Cooking",
  "Prasadam Coordinator": "Prasad Distribution",
  "Windup Coordinator": "Windup",
};

const BUTTON_VISIBILITY_MAP = {
  createEventMenu: ["Organiser"],
  attendanceMenu: [
    "Prasadam Coordinator",
    "Prasadam Admin",
    "Luggage Coordinator",
    "Cooking Coordinator",
    "Windup Coordinator",
  ],
  openPrasadam: ["Prasadam Admin"],
  markPrasadamCoupon: ["Prasadam Coordinator", "Prasadam Admin"],
};

const SEWA_TYPES = ["Luggage", "Cooking", "Prasad Distribution", "Windup"];
let currentUser = null;
let todaysEvents = [];
let selectedEvent = null;
let devotees = [];
let selectedDevoteeIds = new Set();
let existingEvents = [];
let editingEventRowNum = null;

const $ = (id) => document.getElementById(id);
const getRoles = (user) => (Array.isArray(user?.roles) ? user.roles : []);
const hasRole = (role) => getRoles(currentUser).includes(role);
const isAdmin = () => hasRole("Admin");
const isOrganiser = () => isAdmin() || hasRole("Organiser");
const allowedSewaTypes = () =>
  isAdmin()
    ? [...SEWA_TYPES]
    : SEWA_TYPES.filter((type) =>
        Object.entries(SEWA_ROLES).some(
          ([role, mappedType]) => mappedType === type && hasRole(role),
        ),
      );

let loginData = null;

//Event Listeners

$("togglePassword").addEventListener("click", () => {
  const passwordInput = $("passwordInput");
  const button = $("togglePassword");

  const showPassword = passwordInput.type === "password";

  passwordInput.type = showPassword ? "text" : "password";
  button.textContent = "👁";
  button.setAttribute(
    "aria-label",
    showPassword ? "Hide password" : "Show password",
  );
  button.title = showPassword ? "Hide password" : "Show password";
});

$("loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  await submitPass();
});

$("brandHome").addEventListener("click", (event) => {
  event.preventDefault();
  if (!$("loginView").hidden) return;
  showHome();
});

$("eventSearch").addEventListener("input", (event) => {
  renderExistingEvents(event.target.value);
});

$("eventForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  showMessage("eventMessage", "");

  const isEditing = editingEventRowNum !== null;
  const eventType = $("eventType").value;
  const start = $("startDateTime").value;
  const end = $("endDateTime").value;
  const programType = $("programType").value || "";
  const eventDescription = $("eventDescription").value.trim();
  const location = $("eventLocation").value.trim();

  const startMs = parseLocalDateTime(start);
  const endMs = parseLocalDateTime(end);
  const minMs = parseLocalDateTime(tomorrowMinimum());

  // Check mandatory fields
  if (
    !eventType ||
    !start ||
    !end ||
    !eventDescription ||
    !location ||
    (eventType === "Festival" && !programType)
  ) {
    return showMessage("eventMessage", "Please complete all required fields.");
  }

  if (eventDescription.length < 10) {
    return showMessage(
      "eventMessage",
      "Event description must be at least 10 characters long.",
    );
  }

  // Start date must be tomorrow or later
  if (startMs < minMs) {
    return showMessage(
      "eventMessage",
      "The event must start tomorrow or later (IST).",
    );
  }

  // End date must be the same as start date for Festival
  if (eventType === "Festival" && start.split("T")[0] !== end.split("T")[0]) {
    return showMessage(
      "eventMessage",
      "Festival end date must be the same as the start date.",
    );
  }

  // End date and time must be later than start date and time
  if (endMs <= startMs) {
    return showMessage(
      "eventMessage",
      "End date and time must be after the start date and time.",
    );
  }

  if (location.length < 5) {
    return showMessage(
      "eventMessage",
      "Location must be at least 5 characters long.",
    );
  }

  const payload = {
    submissionArray: [
      `Event Input${isEditing ? ` - ${editingEventRowNum}` : ""}`,
      currentUser.loginUser,
      eventType,
      programType,
      start,
      end,
      eventDescription,
      location,
      "Pending",
    ],
  };

  const button = $("eventForm").querySelector('button[type="submit"]');
  button.disabled = true;
  button.textContent = "Saving…";

  try {
    const outputData = await CALL_API_WRITE("SAVE_DETAILS", payload);

    // Check whether the API returned an error
    if (
      typeof outputData.response === "string" &&
      outputData.response.includes("ERR:")
    ) {
      const errorMessage = outputData.response.split("ERR:")[1].trim();
      throw new Error(errorMessage);
    }

    CALL_API_WITHOUT_LOADING("SEND_NOTIFICATION", {
      type: "individual",
      contact: CONTACTS.Prabhuji,
      message: `Hare Krishna Prabhuji. Dandwat Pranaam.\n\nPlease review the below event:\n\nEvent: ${eventDescription} (${formatDateTime(start)} – ${formatDateTime(end)}) at ${location}\nRaised by: ${currentUser.loginUser}\n\nClick on *"Manage Events"* on https://events.nkdcommunity.in\n\nYour servant`,
    });

    SHOW_SUCCESS_POPUP(
      editingEventRowNum !== null
        ? "Event updated successfully."
        : "Event saved successfully.",
    );

    editingEventRowNum = null;
    showView("eventListView");
    await loadExistingEvents();
  } catch (error) {
    SHOW_ERROR_POPUP(error.message);
  } finally {
    button.disabled = false;
    button.textContent =
      editingEventRowNum !== null ? "Update Event" : "Save Event";
  }
});

$("devoteeSearch").addEventListener("input", renderDevotees);

$("selectVisibleBtn").addEventListener("click", () => {
  const query = $("devoteeSearch").value.trim().toLowerCase();
  devotees.forEach((p) => {
    const name = String(p.devoteeName || p.name || "").toLowerCase();
    const assigned = p.assignedToSelectedSewa === true || p.isAssigned === true;
    if (!assigned && String(p.devoteeId ?? p.id ?? "") && name.includes(query))
      selectedDevoteeIds.add(String(p.devoteeId ?? p.id));
  });
  renderDevotees();
});

$("eventType").addEventListener("change", setEndDateRule);

$("startDateTime").addEventListener("change", () => {
  setEndDateRule();
});

// API Call Functions`

async function submitPass() {
  const errorDiv = $("loginMessage");
  errorDiv.textContent = "";

  let password = GetControlValue("passwordInput");

  if (!password) {
    errorDiv.textContent = "Password Required!";
    return;
  }

  password = password.trim();

  const button = $("loginForm").querySelector('button[type="submit"]');

  button.disabled = true;
  button.textContent = "Signing in…";

  try {
    const inputData = {
      password: password,
      roleName: "Events App Role",
    };

    const outputData = await CALL_API(
      "GET_DEVOTEE_ACCESS_BY_PASSWORD",
      inputData,
    );

    if (outputData?.status && outputData.response) {
      loginData = outputData.response;

      // Extract assigned application roles
      const rolesValue = loginData.role?.["Events App Role"] || "";

      const roles = rolesValue
        .split(/\r?\n/)
        .map((role) => role.trim())
        .filter(Boolean);

      // Reject users without any assigned role
      if (roles.length === 0 || roles.some((role) => role === "User")) {
        currentUser = null;
        loginData = null;

        errorDiv.textContent = "Not authorised to use this application.";

        return;
      }

      currentUser = {
        ...loginData,
        loginUser: loginData.name || loginData.loginUser || loginData.devName,
        roles: roles,
      };

      // Save complete login session for 24 hours
      await DB_SET(
        INDEX_DB.storeKey,
        currentUser,
        INDEX_DB.dbName,
        INDEX_DB.storeName,
        24,
      );

      // Save session copy
      sessionStorage.setItem(
        SEWA_CONFIG.SESSION_KEY,
        JSON.stringify(currentUser),
      );

      afterLogin();
    } else {
      errorDiv.textContent = "Please enter correct password !!";
    }
  } catch (error) {
    console.error("Login error:", error);
    errorDiv.textContent =
      error.message || "Unable to login. Please try again.";
  } finally {
    button.disabled = false;
    button.textContent = "Login";
  }
}

async function updateEventStatus(eventData, newStatus, comments) {
  const eventType = eventData.eventType;
  const start = toDateTimeLocalIST(eventData.startDateTime).replace("T", " ");
  const end = toDateTimeLocalIST(eventData.endDateTime).replace("T", " ");
  const programType = eventData.programType || "—";
  const eventDescription = eventData.desc;
  const cleanComments = String(comments || "").trim();
  const actionDate = toDateTimeLocalIST(new Date()).replace("T", " ");
  const location = eventData.location || "—";
  const raisedBy = eventData.raisedBy || "—";

  if (cleanComments.length < 2) {
    return SHOW_ERROR_POPUP("Comments must contain at least 2 characters.");
  }

  const payload = {
    submissionArray: [
      `Event Input - ${eventData.rowNum}`,
      eventData.raisedBy,
      eventType,
      programType,
      start,
      end,
      eventDescription,
      location,
      newStatus,
      currentUser.loginUser,
      actionDate,
      cleanComments,
    ],
  };

  try {
    const response = await CALL_API_WRITE("SAVE_DETAILS", payload);

    if (typeof response === "string" && response.includes("ERR:")) {
      throw new Error(response.split("ERR:")[1].trim());
    }

    if (!response?.status) {
      throw new Error(response?.response || "Unable to update event status.");
    }

    CALL_API_WITHOUT_LOADING("SEND_NOTIFICATION", {
      type: "individual",
      contact: CONTACTS.MSP,
      message: `Hare Krishna Prabhuji. Dandwat Pranaam.\n\nEVENT ${newStatus.toUpperCase()}:\n\nEvent: ${eventDescription} (${formatDateTime(start)} – ${formatDateTime(end)})\n\nDetails can be checked by clicking *"Manage Events"* on https://events.nkdcommunity.in\n\nYour servant`,
    });

    if (newStatus.toLowerCase() === "approved") {
      CALL_API_WITHOUT_LOADING("SEND_NOTIFICATION", {
        type: programType,
        contact: "",
        message: `Hare Krishna. Dandwat Pranaam.\n\nNew Event Request with following details, raised by : *${raisedBy}*\n\nTitle: ${eventType} : ${eventDescription}\nStart: ${formatDateTime(start)}\nEnd: ${formatDateTime(end)}\nLocation: ${location}\n\nAll the sevakartas, Please be ready for your service.\n\nYour servant`,
        calTaskDetails: {
          title: `${eventType} : ${eventDescription}`,
          start: start,
          end: end,
        },
        eventEndDate: end,
        eventDesc: location + " : " + eventDescription,
      });
    }

    toast(`Event ${newStatus.toLowerCase()} successfully.`);

    await loadExistingEvents();
  } catch (error) {
    SHOW_ERROR_POPUP(error.message || "Unable to update event status.");
  }
}

async function logout() {
  try {
    await DB_DELETE(INDEX_DB.storeKey, INDEX_DB.dbName, INDEX_DB.storeName);
  } catch (error) {
    console.error("Unable to clear saved login data:", error);
  }

  sessionStorage.removeItem(SEWA_CONFIG.SESSION_KEY);

  loginData = null;
  currentUser = null;
  todaysEvents = [];

  $("passwordInput").value = "";
  $("accountName").hidden = true;
  $("logoutBtn").hidden = true;

  showView("loginView");
}

async function openManageEvents() {
  showView("manageEventsView");

  const container = $("eventsList");
  container.innerHTML = "<p>Loading events...</p>";

  try {
    const ouputData = await CALL_API_READ("GET_EVENTS", {});

    // Adjust this once your API response structure is final.
    const events = ouputData.response || [];

    if (!events.length) {
      container.innerHTML = "<p>No events found.</p>";
      return;
    }

    // Event table rendering will go here.
  } catch (error) {
    container.innerHTML = `<p class="error-message">${error.message}</p>`;
  }
}

async function loadAttendanceData() {
  selectedDevoteeIds.clear();
  renderDevotees();
  if (!selectedEvent) return;
  $("devoteeList").innerHTML =
    '<div class="empty-state">Loading devotees…</div>';
  $("saveAttendanceBtn").disabled = true;
  try {
    const data = await CALL_API_READ("GET_SEWA_DEVOTEE_LIST", {
      eventId: selectedEvent.eventId,
      sewaType: $("sewaType").value,
    });
    devotees = Array.isArray(data.devotees) ? data.devotees : [];
    // Expected devotee fields: devoteeId, devoteeName, assignedToSelectedSewa.
    renderDevotees();
  } catch (error) {
    $("devoteeList").innerHTML =
      `<div class="empty-state">${escapeHtml(error.message)}</div>`;
  }
}

async function saveAttendance() {
  if (!selectedEvent || !selectedDevoteeIds.size) return;
  const button = $("saveAttendanceBtn");
  button.disabled = true;
  button.textContent = "Saving…";
  try {
    await CALL_API_WRITE("SAVE_SEWA_ATTENDANCE", {
      eventId: selectedEvent.eventId,
      sewaType: $("sewaType").value,
      devoteeIds: [...selectedDevoteeIds],
      markedBy: currentUser.devName,
    });
    toast("Sewa attendance saved.");
    selectedDevoteeIds.clear();
    await loadAttendanceData();
  } catch (error) {
    showMessage("attendanceMessage", error.message);
  } finally {
    button.textContent = "Save Attendance";
    updateSaveButton();
  }
}

async function openAttendance() {
  const hint = $("attendanceMenuHint");

  const start =
    DATE_UTC instanceof Date
      ? DATE_UTC.toISOString().slice(0, 10)
      : String(DATE_UTC).slice(0, 10);

  hint.textContent = "Checking today's Festival events…";

  try {
    const outputData = await CALL_API_READ("GET_EVENTS", {
      start: start,
      eventType: "Festival",
    });

    if (outputData?.status && outputData.response) {
      if (
        typeof outputData.response === "string" &&
        outputData.response.includes("ERR:")
      ) {
        todaysEvents = [];
        SHOW_ERROR_POPUP(outputData.response.split("ERR:")[1].trim());
        hint.textContent = "Error occurred. Try again.";
        return;
      }

      todaysEvents = Array.isArray(outputData.response.events)
        ? outputData.response.events.filter(
            (ev) =>
              String(ev.status || "")
                .trim()
                .toLowerCase() === "approved",
          )
        : [];

      if (todaysEvents.length === 0) {
        hint.textContent = "No Festival event scheduled today";
        SHOW_INFO_POPUP("No Festival event scheduled today.");
        return;
      }
    } else {
      todaysEvents = [];
      SHOW_ERROR_POPUP(
        outputData?.response || "ERROR Occurred fetching events!",
      );
      hint.textContent = "Unable to verify today's events. Try again.";
      return;
    }
  } catch (error) {
    todaysEvents = [];
    SHOW_ERROR_POPUP(error.message || "ERROR Occurred fetching events!");
    hint.textContent = "Unable to verify today's events. Try again.";
    console.error(error);
    return;
  }

  selectedDevoteeIds.clear();
  showMessage("attendanceMessage", "");

  const wrap = $("eventSelectorWrap");
  const selector = $("eventSelector");

  wrap.hidden = false;
  selector.innerHTML = '<option value="">Select a Festival event</option>';

  todaysEvents.forEach((ev, index) => {
    const option = document.createElement("option");
    option.value = String(index);

    option.textContent =
      `${ev.desc} (` +
      `${formatDateTime(ev.startDateTime)} – ` +
      `${formatDateTime(ev.endDateTime)})`;

    selector.appendChild(option);
  });

  if (todaysEvents.length === 1) {
    selector.value = "0";
    selector.disabled = true;
    selectedEvent = todaysEvents[0];
  } else {
    selector.disabled = false;
    selectedEvent = null;
  }

  selector.onchange = async function () {
    selectedEvent =
      selector.value === "" ? null : todaysEvents[Number(selector.value)];

    await loadAttendanceData();
  };

  const select = $("sewaType");
  select.innerHTML = "";

  allowedSewaTypes().forEach((type) => {
    const opt = document.createElement("option");
    opt.value = type;
    opt.textContent = type;
    select.appendChild(opt);
  });

  select.onchange = async function () {
    await loadAttendanceData();
  };

  $("devoteeSearch").value = "";

  showView("attendanceView");

  if (selectedEvent) {
    await loadAttendanceData();
  } else {
    renderDevotees();
  }
}

// Dashboard Create Event menu opens the existing events list
async function openCreateEvent() {
  showView("eventListView");
  await loadExistingEvents();
}

async function loadExistingEvents() {
  const container = $("eventsList");

  container.innerHTML = `<p class="muted">Loading events...</p>`;
  container.classList.remove("form-message");

  try {
    const outputData = await CALL_API_READ("GET_EVENTS", {});

    if (typeof outputData === "string" && outputData.includes("ERR:")) {
      throw new Error(outputData.split("ERR:")[1].trim());
    }

    if (outputData?.status && outputData.response) {
      existingEvents = Array.isArray(outputData.response.events)
        ? outputData.response.events
        : [];
    } else {
      throw new Error(
        typeof outputData?.response === "string"
          ? outputData.response
          : "Unable to fetch existing events.",
      );
    }

    existingEvents.sort(
      (a, b) =>
        new Date(a.startDateTime).getTime() -
        new Date(b.startDateTime).getTime(),
    );

    if (!existingEvents.length) {
      container.innerHTML = `<p class="muted">No existing events found.</p>`;
      return;
    }

    renderExistingEvents($("eventSearch")?.value || "");
  } catch (error) {
    container.textContent = error.message || "Unable to load existing events.";
    container.classList.add("form-message");
    console.error("GET_EVENTS error:", error);
  }
}

function showView(id) {
  [
    "loginView",
    "homeView",
    "eventView",
    "eventListView",
    "attendanceView",
    "manageEventsView",
  ].forEach((viewId) => {
    const view = $(viewId);
    if (view) view.hidden = viewId !== id;
  });
}

function showHome() {
  showView("homeView");
}

function showMessage(id, message, isError = true) {
  const node = $(id);
  node.textContent = message || "";
  node.style.color = isError ? "var(--danger-700)" : "var(--brand-700)";
}

function toast(message) {
  const node = $("toast");
  node.textContent = message;
  node.classList.add("show");
  window.setTimeout(() => node.classList.remove("show"), 2600);
}

function localDateTimeValue(date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: SEWA_CONFIG.TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

function tomorrowMinimum() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: SEWA_CONFIG.TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  const tomorrow = new Date(
    Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day) + 1),
  );
  return `${tomorrow.getUTCFullYear()}-${String(tomorrow.getUTCMonth() + 1).padStart(2, "0")}-${String(tomorrow.getUTCDate()).padStart(2, "0")}T00:00`;
}

function parseLocalDateTime(value) {
  if (!value) return NaN;
  // Interpret datetime-local as IST explicitly, not browser-local time.
  return new Date(`${value}:00+05:30`).getTime();
}

function formatDateTime(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value || "";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: SEWA_CONFIG.TIME_ZONE,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(d);
}

function afterLogin() {
  $("accountName").textContent =
    currentUser.loginUser || currentUser.devName || "User";

  for (const [buttonId, roles] of Object.entries(BUTTON_VISIBILITY_MAP)) {
    const button = $(buttonId);
    if (button) {
      button.hidden = !isAdmin() && !roles.some((role) => hasRole(role));
    }
  }

  $("accountName").hidden = false;
  $("logoutBtn").hidden = false;

  showHome();
}

// Create New button opens a blank form
function openNewEventForm() {
  if (!isOrganiser()) {
    return toast("You are not authorised to create events.");
  }

  editingEventRowNum = null;

  $("eventForm").reset();
  showMessage("eventMessage", "");

  $("eventView").querySelector(".page-heading h1").textContent = "Create Event";

  $("eventForm").querySelector('button[type="submit"]').textContent =
    "Save Event";

  const min = tomorrowMinimum();

  $("startDateTime").min = min;
  $("endDateTime").min = min;

  setEndDateRule();

  showView("eventView");
}

// Return to event list after cancelling the form
function backToEventList() {
  editingEventRowNum = null;
  showView("eventListView");
  loadExistingEvents();
}

function renderExistingEvents(searchText = "") {
  const container = $("eventsList");

  const escapeHTML = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (char) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[char],
    );

  const query = searchText.trim().toLowerCase();

  const filteredEvents = existingEvents
    .map((ev, index) => ({ ev, index }))
    .filter(({ ev }) => {
      const searchable = [
        ev.desc,
        ev.eventType,
        ev.programType,
        ev.status,
        ev.raisedBy,
        ev.actionedBy,
        ev.comments,
        toDateTimeLocalIST(ev.startDateTime),
        toDateTimeLocalIST(ev.endDateTime),
        formatDateTime(ev.startDateTime),
        formatDateTime(ev.endDateTime),
      ]
        .join(" ")
        .toLowerCase();

      return searchable.includes(query);
    });

  const getStatusClass = (status) => {
    const value = String(status || "Pending")
      .trim()
      .toLowerCase();

    if (value === "approved") return "approved";
    if (value === "rejected") return "rejected";

    return "pending";
  };

  const detailItem = (label, value, fullWidth = false) => `
    <div class="event-detail-item ${fullWidth ? "event-detail-full" : ""}">
      <span class="event-detail-label">${label}</span>
      <span class="event-detail-value">${value || "—"}</span>
    </div>
  `;

  container.innerHTML = `
    <div class="event-list-table-wrap">
      <table class="data-table existing-events-table">

        <thead>
          <tr>
            <th>Status</th>
            <th>From – To</th>
          </tr>
        </thead>

        <tbody>
          ${
            filteredEvents.length
              ? filteredEvents
                  .map(({ ev, index }) => {
                    const status = String(ev.status || "Pending").trim();
                    const statusClass = getStatusClass(status);
                    const actionedBy = String(ev.actionedBy || "").trim();

                    return `
                    <!-- Main event row -->

                    <tr class="event-summary-row" data-event-index="${index}">
                      <td>
                        <span class="event-status status-${statusClass}">
                          ${escapeHTML(status)}
                        </span>
                      </td>

                      <td>
                        <div class="event-date-range">
                          <span>${escapeHTML(formatDateTime(ev.startDateTime))}</span>
                          <span class="event-date-separator">to</span>
                          <span>${escapeHTML(formatDateTime(ev.endDateTime))}</span>
                        </div>
                        <span class="event-expand-icon">⌄</span>
                        <div class="event-summary-description">
                          ${escapeHTML(ev.desc || "")}
                        </div>
                      </td>
                    </tr>

<!-- Expandable event details -->
<tr
  class="event-details-row"
  data-details-row="${index}"
  hidden
>
  <td colspan="2">
    <div class="event-details-panel">

      <div class="event-details-heading">
        <strong>Event Details</strong>
      </div>

      ${detailItem("Raised By", escapeHTML(ev.raisedBy))}

      ${detailItem("Event Type", escapeHTML(ev.eventType || "—"))}

      ${detailItem("Program Type", escapeHTML(ev.programType || "—"))}

      ${detailItem("Location", escapeHTML(ev.location || "—"), true)}

      ${detailItem(
        "Action Date",
        ev.actionDate ? escapeHTML(formatDateTime(ev.actionDate)) : "—",
      )}

      ${detailItem(
        "Actioned By",
        actionedBy ? escapeHTML(actionedBy).replace(/\r?\n/g, "<br>") : "—",
        true,
      )}

      ${detailItem("Comments", escapeHTML(ev.comments || "—"), true)}

      <!-- Action buttons -->
      <div class="event-expanded-actions">

        <button
          type="button"
          class="btn btn-primary"
          data-update-index="${index}"
        >
          Update
        </button>

        ${
          isAdmin() && status.toLowerCase() === "pending"
            ? `
              <button
                type="button"
                class="event-status status-approved"
                data-review-action="Approved"
                data-event-index="${index}"
              >
                Approve
              </button>

              <button
                type="button"
                class="event-status status-rejected"
                data-review-action="Rejected"
                data-event-index="${index}"
              >
                Reject
              </button>
            `
            : ""
        }

      </div>

      <!-- Approval / rejection comment box -->
      ${
        isAdmin() && status.toLowerCase() === "pending"
          ? `
            <div
              class="event-review-box"
              data-review-box="${index}"
              hidden
            >
              <h4 data-review-heading>Review Event</h4>

              <div class="field">
                <label>Comments (minimum 2 characters)</label>

                <textarea
                  rows="3"
                  data-review-comments
                  placeholder="Enter your comments..."
                ></textarea>
              </div>

              <div class="event-review-footer">
                <button
                  type="button"
                  class="btn btn-primary"
                  data-review-submit
                  data-event-index="${index}"
                >
                  Submit
                </button>

                <button
                  type="button"
                  class="btn btn-secondary"
                  data-review-cancel
                >
                  Cancel
                </button>
              </div>
            </div>
          `
          : ""
      }

    </div>
  </td>
</tr>
                  `;
                  })
                  .join("")
              : `
                <tr>
                  <td colspan="3" class="muted">
                    No matching events found.
                  </td>
                </tr>
              `
          }
        </tbody>

      </table>
    </div>
  `;

  // Search
  $("eventSearch").value = searchText;

  // Expand / collapse event
  container.querySelectorAll(".event-summary-row").forEach((row) => {
    row.style.cursor = "pointer";

    row.addEventListener("click", () => {
      const index = row.dataset.eventIndex;

      const detailsRow = container.querySelector(
        `[data-details-row="${index}"]`,
      );

      detailsRow.hidden = !detailsRow.hidden;

      row.classList.toggle("event-expanded", !detailsRow.hidden);
    });
  });

  // Collapse buttons
  container.querySelectorAll("[data-collapse-index]").forEach((button) => {
    button.addEventListener("click", () => {
      const index = button.dataset.collapseIndex;

      const detailsRow = container.querySelector(
        `[data-details-row="${index}"]`,
      );

      detailsRow.hidden = true;

      container
        .querySelector(`[data-event-index="${index}"]`)
        ?.classList.remove("event-expanded");
    });
  });

  // Update event
  container.querySelectorAll("[data-update-index]").forEach((button) => {
    button.addEventListener("click", () => {
      const eventData = existingEvents[Number(button.dataset.updateIndex)];

      populateEventForm(eventData);
    });
  });

  // Approve / Reject
  container.querySelectorAll("[data-review-action]").forEach((button) => {
    button.addEventListener("click", () => {
      const index = Number(button.dataset.eventIndex);
      const action = button.dataset.reviewAction;

      const detailsRow = container.querySelector(
        `[data-details-row="${index}"]`,
      );

      const reviewBox = detailsRow.querySelector("[data-review-box]");
      const heading = reviewBox.querySelector("[data-review-heading]");
      const textarea = reviewBox.querySelector("[data-review-comments]");
      const submitButton = reviewBox.querySelector("[data-review-submit]");

      reviewBox.hidden = false;
      heading.textContent = `${action} Event`;
      submitButton.textContent = action;
      submitButton.dataset.statusAction = action;

      textarea.value = "";
      textarea.focus();
    });
  });

  // Submit review
  container.querySelectorAll("[data-review-submit]").forEach((button) => {
    button.addEventListener("click", async () => {
      const index = Number(button.dataset.eventIndex);
      const eventData = existingEvents[index];

      const reviewBox = button.closest("[data-review-box]");
      const textarea = reviewBox.querySelector("[data-review-comments]");

      const comments = textarea.value.trim();

      if (comments.length < 2) {
        return SHOW_ERROR_POPUP("Comments must contain at least 2 characters.");
      }

      button.disabled = true;

      try {
        await updateEventStatus(
          eventData,
          button.dataset.statusAction,
          comments,
        );
      } finally {
        button.disabled = false;
      }
    });
  });

  // Cancel review
  container.querySelectorAll("[data-review-cancel]").forEach((button) => {
    button.addEventListener("click", () => {
      const reviewBox = button.closest("[data-review-box]");
      reviewBox.hidden = true;
    });
  });
}

function toDateTimeLocalIST(value) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "";

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: SEWA_CONFIG.TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));

  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

function populateEventForm(eventData) {
  editingEventRowNum = Number(eventData.rowNum);

  $("eventType").value = eventData.eventType || "";
  $("programType").value = eventData.programType || "";
  $("eventDescription").value = eventData.desc || "";

  // Apply event-type settings before populating the date fields.
  setEndDateRule();

  $("startDateTime").value = toDateTimeLocalIST(eventData.startDateTime);

  $("endDateTime").value = toDateTimeLocalIST(eventData.endDateTime);

  // Keep the end date/time available for editing.
  $("endDateTime").disabled = false;

  $("eventView").querySelector(".page-heading h1").textContent = "Update Event";

  $("eventForm").querySelector('button[type="submit"]').textContent =
    "Update Event";

  showMessage("eventMessage", "");

  $("eventView").scrollIntoView({
    behavior: "smooth",
    block: "start",
  });

  showView("eventView");
}

function setEndDateRule() {
  const festival = $("eventType").value === "Festival";

  // Program Type only for Festival
  $("programTypeField").hidden = !festival;
  $("programType").required = festival;

  if (!festival) {
    $("programType").value = "";
  }

  // End date/time remains editable
  $("endDateTime").disabled = false;
  $("endDateTime").required = true;

  const start = $("startDateTime").value;

  if (start) {
    $("endDateTime").min = start;

    if (festival) {
      $("endDateTime").max = `${start.split("T")[0]}T23:59`;
    } else {
      $("endDateTime").removeAttribute("max");
    }
  } else {
    $("endDateTime").min = tomorrowMinimum();
    $("endDateTime").removeAttribute("max");
  }
}

function renderDevotees() {
  const list = $("devoteeList"),
    query = $("devoteeSearch").value.trim().toLowerCase();
  const filtered = devotees.filter((person) =>
    String(person.devoteeName || person.name || "")
      .toLowerCase()
      .includes(query),
  );
  $("devoteeCount").textContent = `${filtered.length} devotee(s) shown`;
  list.innerHTML = "";
  if (!selectedEvent) {
    list.innerHTML =
      '<div class="empty-state">Select an event to view devotees.</div>';
    $("saveAttendanceBtn").disabled = true;
    return;
  }
  if (!filtered.length) {
    list.innerHTML = '<div class="empty-state">No devotees found.</div>';
    $("saveAttendanceBtn").disabled = true;
    return;
  }
  filtered.forEach((person) => {
    const id = String(person.devoteeId ?? person.id ?? "");
    const name = String(person.devoteeName ?? person.name ?? "Unnamed devotee");
    const assigned =
      person.assignedToSelectedSewa === true || person.isAssigned === true;
    const label = document.createElement("label");
    label.className = `devotee-row${assigned ? " assigned" : ""}`;
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = id;
    checkbox.checked = selectedDevoteeIds.has(id);
    checkbox.disabled = assigned || !id;
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) selectedDevoteeIds.add(id);
      else selectedDevoteeIds.delete(id);
      updateSaveButton();
    });
    const span = document.createElement("span");
    span.className = "person-name";
    span.textContent = name;
    label.append(checkbox, span);
    if (assigned) {
      const tag = document.createElement("span");
      tag.className = "assigned-tag";
      tag.textContent = "Already assigned";
      label.appendChild(tag);
    }
    list.appendChild(label);
  });
  updateSaveButton();
}

function updateSaveButton() {
  $("saveAttendanceBtn").disabled =
    !selectedEvent || selectedDevoteeIds.size === 0;
}

function escapeHtml(value) {
  return String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );
}

(async function init() {
  try {
    // First check sessionStorage
    const saved = sessionStorage.getItem(SEWA_CONFIG.SESSION_KEY);

    if (saved) {
      currentUser = JSON.parse(saved);
    } else {
      // Restore from IndexedDB
      currentUser = await DB_GET(
        INDEX_DB.storeKey,
        INDEX_DB.dbName,
        INDEX_DB.storeName,
      );

      if (currentUser) {
        sessionStorage.setItem(
          SEWA_CONFIG.SESSION_KEY,
          JSON.stringify(currentUser),
        );
      }
    }

    if (currentUser) {
      afterLogin();
    } else {
      showView("loginView");
    }
  } catch (error) {
    console.error("Login restoration error:", error);

    currentUser = null;
    sessionStorage.removeItem(SEWA_CONFIG.SESSION_KEY);

    showView("loginView");
  }
})();
