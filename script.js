// === CONFIG: your Apps Script backend URL ===
const APPS_SCRIPT_BASE =
  "https://script.google.com/macros/s/AKfycbwFydMflgAKhz01uHKQxMj1IW5f9CDxAWY4mT1xD6QBXI0cUrOTn_TJ1W46lEA_Xvs/exec";

// === SIMPLE API HELPERS ===
async function apiGet(action) {
  const url = `${APPS_SCRIPT_BASE}?action=${encodeURIComponent(action)}`;
  const res = await fetch(url);
  const json = await res.json();
  if (!json.ok) throw new Error(json.error || "Unknown error from backend");
  return json.data;
}

// === RENDERING ===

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

function buildDayCard(dayNumber, rows, platesByName) {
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

  // Breakfast, Lunch, Dinner, Snacks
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

  // If absolutely no meals, show day off block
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

function renderMenu(state) {
  const menuSection = document.getElementById("menu");
  const container = document.getElementById("menu-days");
  if (!menuSection || !container) return;

  const menu = state.menu || [];
  if (!menu.length) {
    container.innerHTML = "<p>No menu saved yet.</p>";
    menuSection.hidden = false;
    return;
  }

  const platesByName = {};
  (state.plates || []).forEach((p) => {
    if (p && p.name) platesByName[p.name] = p;
  });

  const byDay = groupMenuByDay(menu);
  const dayNumbers = Object.keys(byDay)
    .map((n) => Number(n))
    .sort((a, b) => a - b);

  container.innerHTML = "";

  dayNumbers.forEach((day) => {
    const rows = byDay[day] || [];
    const card = buildDayCard(day, rows, platesByName);
    container.appendChild(card);
  });

  menuSection.hidden = false;
}

// === BOOT ===

async function boot() {
  try {
    setStatus("Loading state from Google Sheets...");
    const state = await apiGet("state");
    setStatus("Loaded from backend.");

    renderSummary(state);
    renderMenu(state);
  } catch (err) {
    console.error(err);
    setStatus("Error: " + (err.message || err));
  }
}

document.addEventListener("DOMContentLoaded", boot);
