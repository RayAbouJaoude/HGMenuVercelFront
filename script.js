// === CONFIG: your Apps Script backend URL ===
const APPS_SCRIPT_BASE =
  "https://script.google.com/macros/s/AKfycbwFydMflgAKhz01uHKQxMj1IW5f9CDxAWY4mT1xD6QBXI0cUrOTn_TJ1W46lEA_Xvs/exec";

// Global app state (mirrors what backend returns from action=state)
let appState = null;
let controlsWired = false;

// Currently viewed profile in the UI: "REG" or "HIP"
let currentProfile = "REG";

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

function buildDayCard(dayNumber, rows, program) {
  const isHip = program === "HIP";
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

  // Collect plates per slot, for the chosen program
  const bySlot = {};
  rows.forEach((r) => {
    const slot = r.slot;
    const name = isHip ? r.hipPlateName || "" : r.regularPlateName || "";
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
  const titleEl = document.getElementById("menu-title");
  if (!menuSection || !container || !titleEl) return;

  const menu = (appState && appState.menu) || [];

  titleEl.textContent =
    currentProfile === "HIP"
      ? "This week’s menu (HIP)"
      : "This week’s menu (Regular)";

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
    const card = buildDayCard(day, rows, currentProfile);
    container.appendChild(card);
  });

  menuSection.hidden = false;
}

// === CONTROLS (buttons) ===

function updateControlsUi() {
  const applyBtn = document.getElementById("btn-apply");
  const undoBtn = document.getElementById("btn-undo");
  const saveBtn = document.getElementById("btn-save");

  const hasMenu =
    !!(appState && Array.isArray(appState.menu) && appState.menu.length);
  const hasUndo = !!(appState && appState.hasUndo);

  if (applyBtn) applyBtn.disabled = !hasMenu;
  if (saveBtn) saveBtn.disabled = !hasMenu;

  if (undoBtn) {
    undoBtn.disabled = !hasUndo;
    undoBtn.style.display = hasUndo ? "inline-flex" : "none";
  }
}

function updateViewToggleUi() {
  const regBtn = document.getElementById("btn-view-reg");
  const hipBtn = document.getElementById("btn-view-hip");

  if (!regBtn || !hipBtn) return;

  if (currentProfile === "REG") {
    regBtn.classList.add("btn-chip-active");
    hipBtn.classList.remove("btn-chip-active");
  } else {
    hipBtn.classList.add("btn-chip-active");
    regBtn.classList.remove("btn-chip-active");
  }
}

function wireControls() {
  if (controlsWired) return;
  controlsWired = true;

  const genBtn = document.getElementById("btn-generate");
  const applyBtn = document.getElementById("btn-apply");
  const undoBtn = document.getElementById("btn-undo");
  const saveBtn = document.getElementById("btn-save");
  const viewRegBtn = document.getElementById("btn-view-reg");
  const viewHipBtn = document.getElementById("btn-view-hip");
  const exportRegBtn = document.getElementById("btn-export-reg");
  const exportHipBtn = document.getElementById("btn-export-hip");

  if (genBtn) genBtn.addEventListener("click", handleGenerate);
  if (applyBtn) applyBtn.addEventListener("click", handleApply);
  if (undoBtn) undoBtn.addEventListener("click", handleUndo);
  if (saveBtn) saveBtn.addEventListener("click", handleSaveMenu);

  if (viewRegBtn) viewRegBtn.addEventListener("click", () => {
    currentProfile = "REG";
    updateViewToggleUi();
    renderMenu();
  });

  if (viewHipBtn) viewHipBtn.addEventListener("click", () => {
    currentProfile = "HIP";
    updateViewToggleUi();
    renderMenu();
  });

  if (exportRegBtn)
    exportRegBtn.addEventListener("click", () => handleExport("REG"));
  if (exportHipBtn)
    exportHipBtn.addEventListener("click", () => handleExport("HIP"));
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
  updateViewToggleUi();
}

// === BUTTON HANDLERS ===

async function handleGenerate() {
  try {
    setStatus("Generating menu (backend rules)...");
    const currentMenu = (appState && appState.menu) || [];
    const newMenu = await apiPost("generateMenu", { menu: currentMenu });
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

async function handleSaveMenu() {
  try {
    if (
      !appState ||
      !Array.isArray(appState.menu) ||
      !appState.menu.length
    ) {
      setStatus("No menu to save.");
      return;
    }
    setStatus("Saving current menu layout...");
    await apiPost("saveMenu", { menu: appState.menu });
    setStatus("Menu saved.");
    // no need to reload; state in memory already matches saved menu
    updateControlsUi();
  } catch (err) {
    console.error(err);
    setStatus("Error saving menu: " + (err.message || err));
  }
}

// === EXPORT: JPG via canvas ===

async function handleExport(program) {
  try {
    if (
      !appState ||
      !Array.isArray(appState.menu) ||
      !appState.menu.length
    ) {
      setStatus("No menu to export.");
      return;
    }

    setStatus(`Preparing ${program} JPG export...`);

    const data = await apiPost("exportJpgData", {
      menu: appState.menu,
      program,
      title: "", // backend will supply default
      subtitle: "",
    });

    await drawAndDownloadJpg(data);
    setStatus(`Exported ${data.program} JPG.`);
  } catch (err) {
    console.error(err);
    setStatus("Error exporting JPG: " + (err.message || err));
  }
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight) {
  const words = text.split(/\s+/);
  let line = "";
  for (let n = 0; n < words.length; n++) {
    const testLine = line ? line + " " + words[n] : words[n];
    const metrics = ctx.measureText(testLine);
    if (metrics.width > maxWidth && n > 0) {
      ctx.fillText(line, x, y);
      line = words[n];
      y += lineHeight;
    } else {
      line = testLine;
    }
  }
  if (line) ctx.fillText(line, x, y);
}

async function drawAndDownloadJpg(data) {
  const canvas = document.getElementById("export-canvas");
  if (!canvas) throw new Error("Export canvas not found.");
  const ctx = canvas.getContext("2d");
  const width = canvas.width;
  const height = canvas.height;

  // Clear
  ctx.clearRect(0, 0, width, height);

  // Background from dataUrl if present
  if (data.backgroundUrl) {
    const bg = await loadImage(data.backgroundUrl);
    const scale = Math.max(width / bg.width, height / bg.height);
    const drawW = bg.width * scale;
    const drawH = bg.height * scale;
    const offsetX = (width - drawW) / 2;
    const offsetY = (height - drawH) / 2;
    ctx.drawImage(bg, offsetX, offsetY, drawW, drawH);
  } else {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
  }

  // Dark overlay for readability
  ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
  ctx.fillRect(0, 0, width, height);

  // Title
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.font =
    "bold 48px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  const title = data.title || "Menu";
  ctx.fillText(title, width / 2, 80);

  // Subtitle
  if (data.subtitle) {
    ctx.font =
      "24px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    ctx.fillText(data.subtitle, width / 2, 120);
  } else if (data.program === "HIP") {
    ctx.font =
      "24px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    ctx.fillText("High in protein", width / 2, 120);
  }

  const days = data.days || 6;
  const slots = data.slots || [];
  const menuByDay = data.menuByDay || {};
  const offDays = new Set(data.offDays || []);

  // Grid layout: 3 columns x 2 rows (for up to 6 days)
  const cols = 3;
  const rows = Math.ceil(days / cols);

  const marginX = 80;
  const marginYTop = 160;
  const marginYBottom = 80;

  const gridWidth = width - marginX * 2;
  const gridHeight = height - marginYTop - marginYBottom;

  const colW = gridWidth / cols;
  const rowH = gridHeight / rows;

  ctx.textAlign = "left";

  for (let dayIndex = 1; dayIndex <= days; dayIndex++) {
    const idx = dayIndex - 1;
    const col = idx % cols;
    const row = Math.floor(idx / cols);

    const x0 = marginX + col * colW;
    const y0 = marginYTop + row * rowH;

    // Day header
    ctx.font =
      "bold 22px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    ctx.fillStyle = "#e5e7eb";
    ctx.fillText(`Day ${dayIndex}`, x0, y0 + 10);

    let yCursor = y0 + 36;

    const isOff = offDays.has(dayIndex);
    const items = menuByDay[dayIndex] || [];

    if (isOff || !items.length) {
      ctx.font =
        "14px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
      ctx.fillStyle = "#fecaca";
      ctx.fillText("Day off — no meals planned.", x0, yCursor);
      continue;
    }

    // Build slot → plate map
    const bySlot = {};
    items.forEach((item) => {
      bySlot[item.slot] = item.plateName;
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

    ctx.font =
      "14px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

    function drawLine(label, text) {
      if (!text) return;
      const maxWidth = colW - 16;
      ctx.fillStyle = "#9ca3af";
      ctx.fillText(label + ":", x0, yCursor);
      ctx.fillStyle = "#f9fafb";
      wrapText(ctx, text, x0 + 60, yCursor, maxWidth - 60, 16);
      yCursor += 22;
    }

    if (breakfast) drawLine("Breakfast", breakfast);
    if (lunchText) drawLine("Lunch", lunchText);
    if (dinner) drawLine("Dinner", dinner);
    if (snack1) drawLine("Snack 1", snack1);
    if (snack2) drawLine("Snack 2", snack2);
  }

  // Trigger download
  const baseName = `${title}-${data.program || "REG"}`
    .replace(/\s+/g, "-")
    .toLowerCase();
  const link = document.createElement("a");
  link.href = canvas.toDataURL("image/jpeg", 0.9);
  link.download = `${baseName}.jpg`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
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
