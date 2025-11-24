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
    container.innerHTML = "<p>No menu saved yet.</p>";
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
  const exportRegBtn = document.getElementById("btn-export-reg");
  const exportHipBtn = document.getElementById("btn-export-hip");

  const hasMenu =
    !!(appState && Array.isArray(appState.menu) && appState.menu.length);
  const hasUndo = !!(appState && appState.hasUndo);

  if (applyBtn) applyBtn.disabled = !hasMenu;

  if (undoBtn) {
    undoBtn.disabled = !hasUndo;
    undoBtn.style.display = hasUndo ? "inline-flex" : "none";
  }

  if (exportRegBtn) exportRegBtn.disabled = !hasMenu;
  if (exportHipBtn) exportHipBtn.disabled = !hasMenu;
}

function wireControls() {
  if (controlsWired) return;
  controlsWired = true;

  const genBtn = document.getElementById("btn-generate");
  const applyBtn = document.getElementById("btn-apply");
  const undoBtn = document.getElementById("btn-undo");
  const exportRegBtn = document.getElementById("btn-export-reg");
  const exportHipBtn = document.getElementById("btn-export-hip");

  if (genBtn) genBtn.addEventListener("click", handleGenerate);
  if (applyBtn) applyBtn.addEventListener("click", handleApply);
  if (undoBtn) undoBtn.addEventListener("click", handleUndo);
  if (exportRegBtn) exportRegBtn.addEventListener("click", () =>
    handleExport("REG")
  );
  if (exportHipBtn) exportHipBtn.addEventListener("click", () =>
    handleExport("HIP")
  );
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

// === BUTTON HANDLERS (generate / apply / undo) ===

async function handleGenerate() {
  try {
    setStatus("Generating menu (backend rules)...");
    const currentMenu = (appState && appState.menu) || [];
    const newMenu = await apiPost("generatemenu", { menu: currentMenu });
    appState.menu = newMenu;
    // After generate, undo state doesn't change; keep hasUndo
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
    if (!appState || !Array.isArray(appState.menu) || !appState.menu.length) {
      setStatus("No menu to apply.");
      return;
    }
    setStatus("Applying menu (updating history in Sheet)...");
    const info = await apiPost("applymenu", { menu: appState.menu });
    setStatus(
      `Menu applied. Week ${info.currentWeek}, updated ${info.updatedCount} plates.`
    );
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
    const info = await apiPost("undomenu", {});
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

// === EXPORT HELPERS (MENU 84-STYLE JPG) ===

// Build inner meal list text for a day, given rows (REG or HIP names already chosen)
function buildDayMealsForExport(rows, program) {
  const bySlot = {};
  rows.forEach((r) => {
    if (r.isOff) return;
    const slot = r.slot;
    const name =
      program === "HIP" ? r.hipPlateName || "" : r.regularPlateName || "";
    if (!slot || !name) return;
    bySlot[slot] = name;
  });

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

  const lines = [];
  if (breakfast) lines.push({ label: "Breakfast", value: breakfast });
  if (lunchText) lines.push({ label: "Lunch", value: lunchText });
  if (dinner) lines.push({ label: "Dinner", value: dinner });
  if (snack1) lines.push({ label: "Snack 1", value: snack1 });
  if (snack2) lines.push({ label: "Snack 2", value: snack2 });

  return lines;
}

// render menu data into a hidden DOM and download jpg
async function renderAndDownloadExportImage(data, program) {
  // Root off-screen container
  const root = document.createElement("div");
  root.className = "export-root";

  const page = document.createElement("div");
  page.className = "export-page";
  root.appendChild(page);

  const bg = document.createElement("div");
  bg.className = "export-bg";
  if (data.backgroundUrl) {
    bg.style.backgroundImage = `url(${data.backgroundUrl})`;
  }
  page.appendChild(bg);

  const overlay = document.createElement("div");
  overlay.className = "export-overlay";
  page.appendChild(overlay);

  const content = document.createElement("div");
  content.className = "export-content";
  page.appendChild(content);

  const titleEl = document.createElement("div");
  titleEl.className = "export-title";
  titleEl.textContent = data.title || "MENU";
  content.appendChild(titleEl);

  if (data.subtitle) {
    const sub = document.createElement("div");
    sub.className = "export-subtitle";
    sub.textContent = data.subtitle;
    content.appendChild(sub);
  }

  const grid = document.createElement("div");
  grid.className = "export-days-grid";
  content.appendChild(grid);

  const menuByDay = data.menuByDay || {};
  const offDays = new Set(data.offDays || []);
  const days = Number(data.days) || 6;

  for (let day = 1; day <= days; day++) {
    const rows = menuByDay[day] || [];
    const card = document.createElement("article");
    card.className = "export-day-card";

    const heading = document.createElement("h3");
    heading.className = "export-day-heading";
    heading.textContent = `Day ${day}`;
    card.appendChild(heading);

    if (offDays.has(day) || rows.some((r) => r.isOff)) {
      card.classList.add("off");
      const stamp = document.createElement("div");
      stamp.className = "export-day-off-stamp";
      stamp.textContent = "DAY OFF";
      card.appendChild(stamp);
    } else {
      const lines = buildDayMealsForExport(rows, data.program || program);
      lines.forEach((line) => {
        const rowEl = document.createElement("div");
        rowEl.className = "export-meal-line";

        const label = document.createElement("span");
        label.className = "export-meal-label";
        label.textContent = line.label + ": ";
        rowEl.appendChild(label);

        const value = document.createElement("span");
        value.className = "export-meal-value";
        value.textContent = line.value;
        rowEl.appendChild(value);

        card.appendChild(rowEl);
      });
    }

    grid.appendChild(card);
  }

  document.body.appendChild(root);

  // Render to canvas
  const canvas = await html2canvas(page, {
    backgroundColor: null,
    scale: 2,
    useCORS: true,
  });

  // Convert to blob & trigger download
  await new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("Failed to create image blob."));
          return;
        }
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        const suffix = program === "HIP" ? "-hip" : "-reg";
        a.download = (data.title || "menu") + suffix + ".jpg";
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        resolve();
      },
      "image/jpeg",
      0.92
    );
  });

  root.remove();
}

// Main export handler (calls backend for layout data)
async function handleExport(program) {
  try {
    if (!appState || !Array.isArray(appState.menu) || !appState.menu.length) {
      setStatus("No menu to export.");
      return;
    }

    setStatus(
      `Preparing ${program === "HIP" ? "HIP" : "Regular"} menu image...`
    );

    const data = await apiPost("exportmenudata", {
      menu: appState.menu,
      program,
      // let Apps Script decide default title / subtitle
      title: "",
      subtitle: program === "HIP" ? "High in protein" : "",
    });

    await renderAndDownloadExportImage(data, program);
    setStatus("Image downloaded.");
  } catch (err) {
    console.error(err);
    setStatus("Error exporting menu: " + (err.message || err));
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
