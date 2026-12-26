/* Event Management - standalone application.
 * This file does not modify or depend on the NKD Sadhna App's JavaScript files.
 */
"use strict";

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
const SEWA_TYPES = ["Luggage", "Cooking", "Prasad Distribution", "Windup"];
let currentUser = null;
let todaysEvents = [];
let selectedEvent = null;
let devotees = [];
let selectedDevoteeIds = new Set();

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

    const outputData = await CALL_API_READ(
      "GET_DEVOTEE_ACCESS_BY_PASSWORD",
      inputData,
    );

    if (outputData?.status && outputData.response) {
      // Save login data in IndexedDB
      await DB_SET(
        INDEX_DB.storeKey,
        outputData.response,
        INDEX_DB.dbName,
        INDEX_DB.storeName,
      );

      loginData = outputData.response;

      let roles = loginData.role || loginData.roles || [];

      if (typeof roles === "string") {
        roles = roles.split(",").map((role) => role.trim());
      }

      currentUser = {
        ...loginData,
        loginUser: loginData.name || loginData.loginUser || loginData.devName,
        roles: Array.isArray(roles) ? roles : [],
      };

      // Save session for page refresh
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

function showView(id) {
  ["loginView", "homeView", "eventView", "attendanceView"].forEach(
    (viewId) => ($(viewId).hidden = viewId !== id),
  );
}
function showHome() {
  showView("homeView");
}
function showMessage(id, message, isError = true) {
  const node = $(id);
  node.textContent = message || "";
  node.style.color = isError ? "var(--danger)" : "var(--brand2)";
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

$("loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  showMessage("loginMessage", "");
  const password = $("passwordInput").value.trim();
  if (!password)
    return showMessage("loginMessage", "Please enter your password.");
  const button = $("loginForm").querySelector("button[type=submit]");
  button.disabled = true;
  button.textContent = "Signing in…";
  try {
    await submitPass();
  } catch (error) {
    showMessage("loginMessage", error.message);
  } finally {
    button.disabled = false;
    button.textContent = "Login";
  }
});
function afterLogin() {
  $("accountName").textContent =
    currentUser.loginUser || currentUser.devName || "User";
  $("accountName").hidden = false;
  $("logoutBtn").hidden = false;
  $("createEventMenu").hidden = !isOrganiser();
  $("attendanceMenu").hidden = allowedSewaTypes().length === 0;
  showHome();
  refreshTodaysEvents();
}
async function logout() {
  await DB_DELETE(INDEX_DB.storeKey, INDEX_DB.dbName, INDEX_DB.storeName);

  sessionStorage.removeItem(SEWA_CONFIG.SESSION_KEY);

  loginData = null;
  currentUser = null;
  todaysEvents = [];

  $("passwordInput").value = "";
  $("accountName").hidden = true;
  $("logoutBtn").hidden = true;

  showView("loginView");
}
function openCreateEvent() {
  if (!isOrganiser())
    return toast("Only Organisers and Admins can create events.");
  $("eventForm").reset();
  showMessage("eventMessage", "");
  const min = tomorrowMinimum();
  $("startDateTime").min = min;
  $("endDateTime").min = min;
  setEndDateRule();
  showView("eventView");
}
$("eventType").addEventListener("change", setEndDateRule);
$("startDateTime").addEventListener("change", () => {
  if ($("eventType").value === "Festival")
    $("endDateTime").value = $("startDateTime").value;
  else $("endDateTime").min = $("startDateTime").value || tomorrowMinimum();
});
function setEndDateRule() {
  const festival = $("eventType").value === "Festival";
  $("endDateTime").disabled = festival;
  $("endDateTime").required = true;
  if (festival) $("endDateTime").value = $("startDateTime").value;
  else {
    $("endDateTime").min = $("startDateTime").value || tomorrowMinimum();
  }
}
$("eventForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  showMessage("eventMessage", "");
  const eventType = $("eventType").value,
    start = $("startDateTime").value;
  const end = eventType === "Festival" ? start : $("endDateTime").value;
  const startMs = parseLocalDateTime(start),
    endMs = parseLocalDateTime(end);
  const minMs = parseLocalDateTime(tomorrowMinimum());
  if (
    !eventType ||
    !start ||
    !end ||
    !$("programType").value ||
    !$("eventDescription").value.trim()
  )
    return showMessage("eventMessage", "Please complete all fields.");
  if (startMs < minMs)
    return showMessage(
      "eventMessage",
      "The event must start tomorrow or later (IST).",
    );
  if (eventType === "Yatra" && endMs <= startMs)
    return showMessage(
      "eventMessage",
      "Yatra end date and time must be after the start date and time.",
    );
  const payload = {
    eventType,
    startDateTime: start,
    endDateTime: end,
    eventDescription: $("eventDescription").value.trim(),
    programType: $("programType").value,
    createdBy: currentUser.devName,
    loginUser: currentUser.loginUser,
  };
  const button = $("eventForm").querySelector('button[type="submit"]');
  button.disabled = true;
  button.textContent = "Saving…";
  try {
    await CALL_API_WRITE("SAVE_EVENT", payload);
    toast("Event saved successfully.");
    showHome();
    await refreshTodaysEvents();
  } catch (error) {
    showMessage("eventMessage", error.message);
  } finally {
    button.disabled = false;
    button.textContent = "Save Event";
  }
});

async function refreshTodaysEvents() {
  const menu = $("attendanceMenu"),
    hint = $("attendanceMenuHint");
  const types = allowedSewaTypes();
  if (!types.length) {
    menu.disabled = true;
    return;
  }
  hint.textContent = "Checking today's Festival events…";
  menu.disabled = true;
  try {
    const data = await CALL_API_READ("GET_TODAYS_FESTIVAL_EVENTS", {});
    todaysEvents = Array.isArray(data.events) ? data.events : [];
    menu.disabled = todaysEvents.length === 0;
    hint.textContent =
      todaysEvents.length === 0
        ? "No Festival event scheduled today"
        : todaysEvents.length === 1
          ? `Festival event: ${todaysEvents[0].eventDescription || "Today's event"}`
          : `${todaysEvents.length} Festival events scheduled today`;
  } catch (error) {
    todaysEvents = [];
    menu.disabled = true;
    hint.textContent = "Unable to verify today's events. Try again.";
    console.error(error);
  }
}
function openAttendance() {
  if (!todaysEvents.length || !allowedSewaTypes().length) return;
  selectedDevoteeIds.clear();
  showMessage("attendanceMessage", "");
  const wrap = $("eventSelectorWrap"),
    selector = $("eventSelector");
  if (todaysEvents.length === 1) {
    wrap.hidden = true;
    selectedEvent = todaysEvents[0];
  } else {
    wrap.hidden = false;
    selector.innerHTML = '<option value="">Select a Festival event</option>';
    todaysEvents.forEach((ev, index) => {
      const option = document.createElement("option");
      option.value = String(index);
      option.textContent = `${ev.eventDescription || ev.eventType || "Festival"} — ${formatDateTime(ev.startDateTime)}`;
      selector.appendChild(option);
    });
    selectedEvent = null;
  }
  selector.onchange = () => {
    selectedEvent =
      selector.value === "" ? null : todaysEvents[Number(selector.value)];
    loadAttendanceData();
  };
  const select = $("sewaType");
  select.innerHTML = "";
  allowedSewaTypes().forEach((type) => {
    const opt = document.createElement("option");
    opt.value = type;
    opt.textContent = type;
    select.appendChild(opt);
  });
  select.onchange = loadAttendanceData;
  $("devoteeSearch").value = "";
  showView("attendanceView");
  if (selectedEvent) loadAttendanceData();
  else renderDevotees();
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
function escapeHtml(value) {
  return String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );
}

(function init() {
  const saved = sessionStorage.getItem(SEWA_CONFIG.SESSION_KEY);
  if (saved) {
    try {
      currentUser = JSON.parse(saved);
      afterLogin();
    } catch {
      sessionStorage.removeItem(SEWA_CONFIG.SESSION_KEY);
    }
  }
  if (!currentUser) showView("loginView");
})();
