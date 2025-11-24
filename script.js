// === CONFIG: your Apps Script backend URL ===
const APPS_SCRIPT_BASE =
  "https://script.google.com/macros/s/AKfycbwFydMflgAKhz01uHKQxMj1IW5f9CDxAWY4mT1xD6QBXI0cUrOTn_TJ1W46lEA_Xvs/exec";

// Global app state (mirrors what backend returns from action=state)
let appState = null;
let controlsWired = false;

// === SIMPLE API HELPERS ===

async function apiGet(action) {
  const url = `${APPS_SCRIPT_BASE}?action=${encodeURIComponent(action)}`;
  const res = await fetch(url);
  const json = await res.json();
  if (!json.ok) throw new Error(json.error || "Unknown error from backend");
  return json.data;
}

async function apiPost(action, body) {
  const url = `${APPS_SCRIPT_BASE}?action=${encodeURIComponent(action)}`;

  const res = await fetch(url, {
    method: "POST",
    // IMPORTANT: no custom headers here → avoids CORS preflight
    body: JSON.stringify(body || {}),
  });

  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch (e) {
    throw new Error("Invalid JSON from backend: " + text.slice(0, 200));
  }

  if (!json.ok) throw new Error(json.error || "Unknown error from backend");
  return json.data;
}

// === UI HELPERS ===

function setStatus(message) {
  const el = document.getElementById("status");
  if (el) el.textContent = message;
}

function renderSummary(state) {
  const summary = document.getElementById("summary");
  if (!summary) return;

  document.getElementById("summary-week").textContent =
    state.currentWeek ?? "–";
  document.getElementById("summary-plates").textContent =
    (state.plates || []).length;
  document.getElementById("summary-menu").textContent =
    (state.menu || []).length;
  document.getElementById("summary-undo").textContent = state.hasUndo
    ? "Yes"
    : "No";

  summary.hidden = false;
}

function groupMenuByDay(menu) {
  const byDay = {};
  (menu || []).forEach((row) => {
    const day = Number(row.dayIndex) || 1;
    if (!byDay[day]) byDay[day] = [];
    byDay[day].push(row);
  });
  return byDay;
}

function buildDayCard(dayNumber, rows) {
  const card = document.createElement("article");
  card.className = "day-card";

  const header = document.createElement("div");
  header.className = "day-header";

  const title = document.createElement("div");
  title.className = "day-title";
  title.textContent = `Day ${dayNumber}`;
  header.appendChild(title);

  const chip = document.createElement("div");
  chip.className = "day-chip";
  chip.textContent = `${rows.length} slots`;
  header.appendChild(chip);

  card.appendChild(header);

  const isOff = rows.some((r) => r.isOff);

  if (isOff) {
    const off = document.createElement("div");
    off.className = "day-off";
    off.textContent = "Day off — no meals planned.";
    card.appendChild(off);
    return card;
  }

  // Collect Regular plates per slot
  const bySlot = {};
  rows.forEach((r) => {
    const slot = r.slot;
    const name = r.regularPlateName || "";
    if (!slot || !name) return;
    bySlot[slot] = name;
  });

  const meals = document.createElement("div");
  meals.className = "meals";

  function addMealLine(label, value) {
    const line = document.createElement("div");
    line.className = "meal-line";

    const lbl = document.createElement("span");
    lbl.className = "meal-label";
    lbl.textContent = label + ":";
    line.appendChild(lbl);

    const val = document.createElement("span");
    val.className = "meal-value";
    val.textContent = value || "—";
    line.appendChild(val);

    meals.appendChild(line);
  }

  const breakfast = bySlot["Breakfast"] || "";
  const lunchA = bySlot["Lunch A"] || "";
  const lunchB = bySlot["Lunch B"] || "";
  const dinner = bySlot["Dinner"] || "";
  const snack1 = bySlot["Snack1"] || "";
  const snack2 = bySlot["Snack2"] || "";

  let lunchText = "";
  if (lunchA && lunchB) lunchText = `${lunchA} or ${lunchB}`;
  else if (lunchA) lunchText = lunchA;
  else if (lunchB) lunchText = lunchB;

  if (breakfast) addMealLine("Breakfast", breakfast);
  if (lunchText) addMealLine("Lunch", lunchText);
  if (dinner) addMealLine("Dinner", dinner);
  if (snack1) addMealLine("Snack 1", snack1);
  if (snack2) addMealLine("Snack 2", snack2);

  if (!breakfast && !lunchText && !dinner && !snack1 && !snack2) {
    const off = document.createElement("div");
    off.className = "day-off";
    off.textContent = "Day off — no meals planned.";
    card.appendChild(off);
  } else {
    card.appendChild(meals);
  }

  return card;
}

function renderMenu() {
  const menuSection = document.getElementById("menu");
  const container = document.getElementById("menu-days");
  if (!menuSection || !container) return;

  const menu = (appState && appState.menu) || [];
  if (!menu.length) {
    container.innerHTML = "<p class=\"empty-menu\">No menu saved yet.</p>";
    menuSection.hidden = false;
    return;
  }

  const byDay = groupMenuByDay(menu);
  const dayNumbers = Object.keys(byDay)
    .map((n) => Number(n))
    .sort((a, b) => a - b);

  container.innerHTML = "";

  dayNumbers.forEach((day) => {
    const rows = byDay[day] || [];
    const card = buildDayCard(day, rows);
    container.appendChild(card);
  });

  menuSection.hidden = false;
}

// === CONTROLS (buttons) ===

function updateControlsUi() {
  const applyBtn = document.getElementById("btn-apply");
  const undoBtn = document.getElementById("btn-undo");

  const hasMenu =
    !!(appState && Array.isArray(appState.menu) && appState.menu.length);
  const hasUndo = !!(appState && appState.hasUndo);

  if (applyBtn) applyBtn.disabled = !hasMenu;

  if (undoBtn) {
    undoBtn.disabled = !hasUndo;
    undoBtn.style.display = hasUndo ? "inline-flex" : "none";
  }
}

function wireControls() {
  if (controlsWired) return;
  controlsWired = true;

  const genBtn = document.getElementById("btn-generate");
  const applyBtn = document.getElementById("btn-apply");
  const undoBtn = document.getElementById("btn-undo");

  if (genBtn) genBtn.addEventListener("click", handleGenerate);
  if (applyBtn) applyBtn.addEventListener("click", handleApply);
  if (undoBtn) undoBtn.addEventListener("click", handleUndo);
}

// === LOAD STATE ===

async function loadState() {
  setStatus("Loading state from Google Sheets...");
  const state = await apiGet("state");
  appState = state;
  setStatus("Loaded from backend.");
  renderSummary(appState);
  renderMenu();
  updateControlsUi();
}

// === BUTTON HANDLERS ===

async function handleGenerate() {
  try {
    setStatus("Generating menu (backend rules)...");
    const currentMenu = (appState && appState.menu) || [];
    const newMenu = await apiPost("generateMenu", { menu: currentMenu });
    appState.menu = newMenu;

    // Persist menu in document properties via backend
    try {
      await apiPost("saveMenu", { menu: newMenu });
    } catch (e) {
      console.warn("Failed to save menu:", e);
    }

    renderMenu();
    updateControlsUi();
    setStatus("Menu generated.");
  } catch (err) {
    console.error(err);
    setStatus("Error generating menu: " + (err.message || err));
  }
}

async function handleApply() {
  try {
    if (
      !appState ||
      !Array.isArray(appState.menu) ||
      !appState.menu.length
    ) {
      setStatus("No menu to apply.");
      return;
    }
    setStatus("Applying menu (updating history in Sheet)...");
    const info = await apiPost("applyMenu", { menu: appState.menu });
    setStatus(
      `Menu applied. Week ${info.currentWeek}, updated ${info.updatedCount} plates.`
    );

    // Also save menu layout so next load gets the same grid
    try {
      await apiPost("saveMenu", { menu: appState.menu });
    } catch (e) {
      console.warn("Failed to save menu after apply:", e);
    }

    // After apply, backend updates undo state; reload to pick it up
    await loadState();
  } catch (err) {
    console.error(err);
    setStatus("Error applying menu: " + (err.message || err));
  }
}

async function handleUndo() {
  try {
    if (!appState || !appState.hasUndo) {
      setStatus("Nothing to undo.");
      return;
    }
    setStatus("Undoing last apply...");
    const info = await apiPost("undoMenu", {});
    setStatus(
      `Undo complete. Restored ${info.restoredCount} plates. Current week: ${info.currentWeek}.`
    );
    // Backend removed undo state; reload so UI reflects it
    await loadState();
  } catch (err) {
    console.error(err);
    setStatus("Error undoing: " + (err.message || err));
  }
}

// === BOOT ===

async function boot() {
  try {
    wireControls();
    await loadState();
  } catch (err) {
    console.error(err);
    setStatus("Error: " + (err.message || err));
  }
}

document.addEventListener("DOMContentLoaded", boot);
