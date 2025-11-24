// === CONFIG: your Apps Script backend URL ===
const APPS_SCRIPT_BASE =
  "https://script.google.com/macros/s/AKfycbwFydMflgAKhz01uHKQxMj1IW5f9CDxAWY4mT1xD6QBXI0cUrOTn_TJ1W46lEA_Xvs/exec";

// Global app state (mirrors what backend returns from action=state)
let appState = null;
let controlsWired = false;

// Cache of eligible plates per (program|day|slot)
let eligibleCache = {};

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

function getSlotsOrder() {
  if (
    appState &&
    appState.settings &&
    Array.isArray(appState.settings.slots) &&
    appState.settings.slots.length
  ) {
    return appState.settings.slots;
  }
  // fallback
  return ["Breakfast", "Lunch A", "Lunch B", "Dinner", "Snack1", "Snack2"];
}

// Build a fully editable day card (REG + HIP side by side)
function buildDayCard(dayNumber, rows) {
  const card = document.createElement("article");
  card.className = "day-card";

  const header = document.createElement("div");
  header.className = "day-header";

  const left = document.createElement("div");
  left.style.display = "flex";
  left.style.flexDirection = "column";
  left.style.gap = "2px";

  const title = document.createElement("div");
  title.className = "day-title";
  title.textContent = `Day ${dayNumber}`;
  left.appendChild(title);

  const chip = document.createElement("div");
  chip.className = "day-chip";
  chip.textContent = `${rows.length} slots`;
  left.appendChild(chip);

  header.appendChild(left);

  const dayIsOff = rows.some((r) => r.isOff);

  const offLabel = document.createElement("label");
  offLabel.className = "day-off-toggle";

  const offCheckbox = document.createElement("input");
  offCheckbox.type = "checkbox";
  offCheckbox.checked = dayIsOff;
  offCheckbox.addEventListener("change", () => {
    handleDayOffToggle(dayNumber, offCheckbox.checked);
  });

  const offText = document.createElement("span");
  offText.textContent = "Day off";

  offLabel.appendChild(offCheckbox);
  offLabel.appendChild(offText);

  header.appendChild(offLabel);

  card.appendChild(header);

  const body = document.createElement("div");
  body.className = "day-body";

  const slotsOrder = getSlotsOrder();

  slotsOrder.forEach((slot) => {
    const rowForSlot =
      rows.find((r) => r.slot === slot) ||
      null;

    const regName = rowForSlot ? (rowForSlot.regularPlateName || "") : "";
    const hipName = rowForSlot ? (rowForSlot.hipPlateName || "") : "";

    const slotRowEl = document.createElement("div");
    slotRowEl.className = "slot-row";

    const labelEl = document.createElement("div");
    labelEl.className = "slot-label";
    labelEl.textContent = slot;
    slotRowEl.appendChild(labelEl);

    // REG column
    const regWrap = document.createElement("div");
    regWrap.className = "slot-select-wrapper";

    const regProfileLabel = document.createElement("div");
    regProfileLabel.className = "slot-profile-label";
    regProfileLabel.textContent = "REG";
    regWrap.appendChild(regProfileLabel);

    const regSelect = document.createElement("select");
    regSelect.className = "slot-select";
    regSelect.dataset.program = "REG";
    regSelect.dataset.dayIndex = String(dayNumber);
    regSelect.dataset.slot = slot;

    const noneOptR = document.createElement("option");
    noneOptR.value = "";
    noneOptR.textContent = "— None —";
    regSelect.appendChild(noneOptR);

    if (regName) {
      const currentOpt = document.createElement("option");
      currentOpt.value = regName;
      currentOpt.textContent = regName;
      regSelect.appendChild(currentOpt);
      regSelect.value = regName;
    }

    if (dayIsOff) regSelect.disabled = true;

    regSelect.addEventListener("focus", () => {
      ensureOptionsLoadedForSelect(regSelect);
    });
    regSelect.addEventListener("change", () => {
      handleSlotChange(regSelect);
    });

    regWrap.appendChild(regSelect);
    slotRowEl.appendChild(regWrap);

    // HIP column
    const hipWrap = document.createElement("div");
    hipWrap.className = "slot-select-wrapper";

    const hipProfileLabel = document.createElement("div");
    hipProfileLabel.className = "slot-profile-label";
    hipProfileLabel.textContent = "HIP";
    hipWrap.appendChild(hipProfileLabel);

    const hipSelect = document.createElement("select");
    hipSelect.className = "slot-select";
    hipSelect.dataset.program = "HIP";
    hipSelect.dataset.dayIndex = String(dayNumber);
    hipSelect.dataset.slot = slot;

    const noneOptH = document.createElement("option");
    noneOptH.value = "";
    noneOptH.textContent = "— None —";
    hipSelect.appendChild(noneOptH);

    if (hipName) {
      const currentOptH = document.createElement("option");
      currentOptH.value = hipName;
      currentOptH.textContent = hipName;
      hipSelect.appendChild(currentOptH);
      hipSelect.value = hipName;
    }

    if (dayIsOff) hipSelect.disabled = true;

    hipSelect.addEventListener("focus", () => {
      ensureOptionsLoadedForSelect(hipSelect);
    });
    hipSelect.addEventListener("change", () => {
      handleSlotChange(hipSelect);
    });

    hipWrap.appendChild(hipSelect);
    slotRowEl.appendChild(hipWrap);

    body.appendChild(slotRowEl);
  });

  card.appendChild(body);

  // If the whole day is off, show a small banner
  if (dayIsOff) {
    const offInfo = document.createElement("div");
    offInfo.className = "day-off";
    offInfo.textContent = "Day off — no meals planned.";
    card.appendChild(offInfo);
  }

  return card;
}

function renderMenu() {
  const menuSection = document.getElementById("menu");
  const container = document.getElementById("menu-days");
  const heading = document.getElementById("menu-heading");
  if (!menuSection || !container) return;

  const menu = (appState && appState.menu) || [];
  if (!menu.length) {
    container.innerHTML =
      '<p class="empty-menu">No menu rows yet. Generate to fill slots, or edit manually.</p>';
    if (heading) {
      heading.textContent = "This week’s menu";
    }
    menuSection.hidden = false;
    return;
  }

  if (heading) {
    heading.textContent = "This week’s menu";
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
  const clearBtn = document.getElementById("btn-clear");
  const exportRegBtn = document.getElementById("btn-export-reg");
  const exportHipBtn = document.getElementById("btn-export-hip");

  const hasMenu =
    !!(appState && Array.isArray(appState.menu) && appState.menu.length);
  const hasUndo = !!(appState && appState.hasUndo);

  if (applyBtn) applyBtn.disabled = !hasMenu;
  if (clearBtn) clearBtn.disabled = !hasMenu;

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
  const clearBtn = document.getElementById("btn-clear");
  const exportRegBtn = document.getElementById("btn-export-reg");
  const exportHipBtn = document.getElementById("btn-export-hip");

  if (genBtn) genBtn.addEventListener("click", handleGenerate);
  if (applyBtn) applyBtn.addEventListener("click", handleApply);
  if (undoBtn) undoBtn.addEventListener("click", handleUndo);
  if (clearBtn) clearBtn.addEventListener("click", handleClear);
  if (exportRegBtn) exportRegBtn.addEventListener("click", handleExportReg);
  if (exportHipBtn) exportHipBtn.addEventListener("click", handleExportHip);
}

// === ELIGIBLE OPTIONS (dropdown) ===

async function getEligibleOptions(program, dayIndex, slot) {
  if (!appState || !Array.isArray(appState.menu)) return [];

  const key = `${program}|${dayIndex}|${slot}`;
  if (eligibleCache[key]) return eligibleCache[key];

  const data = await apiPost("eligiblePlates", {
    program,
    dayIndex,
    slot,
    menu: appState.menu,
  });

  const plates = (data && data.plates) || [];
  eligibleCache[key] = plates;
  return plates;
}

async function ensureOptionsLoadedForSelect(selectEl) {
  if (!selectEl || selectEl.disabled) return;
  if (selectEl.dataset.loaded === "1") return;

  const program = selectEl.dataset.program;
  const dayIndex = Number(selectEl.dataset.dayIndex);
  const slot = selectEl.dataset.slot;
  const currentValue = selectEl.value || "";

  try {
    selectEl.dataset.loaded = "loading";
    const plates = await getEligibleOptions(program, dayIndex, slot);

    // rebuild options
    selectEl.innerHTML = "";

    const noneOpt = document.createElement("option");
    noneOpt.value = "";
    noneOpt.textContent = "— None —";
    selectEl.appendChild(noneOpt);

    let hasCurrent = false;
    plates.forEach((p) => {
      const opt = document.createElement("option");
      opt.value = p.name;
      opt.textContent = p.name;
      if (p.name === currentValue) {
        hasCurrent = true;
      }
      selectEl.appendChild(opt);
    });

    if (currentValue && !hasCurrent) {
      const currentOpt = document.createElement("option");
      currentOpt.value = currentValue;
      currentOpt.textContent = currentValue + " (may break rules)";
      selectEl.insertBefore(currentOpt, noneOpt.nextSibling);
    }

    selectEl.value = currentValue || "";
    selectEl.dataset.loaded = "1";
  } catch (err) {
    console.error(err);
    setStatus("Error loading options: " + (err.message || err));
    selectEl.dataset.loaded = "";
  }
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
    eligibleCache = {};
    await apiPost("saveMenu", { menu: appState.menu });
    renderMenu();
    updateControlsUi();
    setStatus("Menu generated and saved.");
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

async function handleClear() {
  try {
    if (!appState || !Array.isArray(appState.menu) || !appState.menu.length) {
      setStatus("No menu to clear.");
      return;
    }

    setStatus("Clearing menu...");
    await apiPost("clearMenu", {}); // calls action=clearMenu
    await loadState(); // refresh state (blank grid, undo gone)
    eligibleCache = {};
    setStatus("Menu cleared.");
  } catch (err) {
    console.error(err);
    setStatus("Error clearing menu: " + (err.message || err));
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

async function handleDayOffToggle(dayIndex, isOff) {
  try {
    if (!appState || !Array.isArray(appState.menu)) return;

    // Update all rows for this day
    appState.menu.forEach((row) => {
      if (Number(row.dayIndex) === Number(dayIndex)) {
        row.isOff = isOff;
      }
    });

    eligibleCache = {};
    setStatus("Saving day state...");
    await apiPost("saveMenu", { menu: appState.menu });
    renderMenu();
    updateControlsUi();
    setStatus(isOff ? `Marked Day ${dayIndex} as off.` : `Day ${dayIndex} is active.`);
  } catch (err) {
    console.error(err);
    setStatus("Error updating day off: " + (err.message || err));
  }
}

async function handleSlotChange(selectEl) {
  const program = selectEl.dataset.program;
  const dayIndex = Number(selectEl.dataset.dayIndex);
  const slot = selectEl.dataset.slot;
  const value = selectEl.value || "";

  if (!appState || !Array.isArray(appState.menu)) {
    setStatus("Internal error: menu not loaded.");
    return;
  }

  const row = appState.menu.find(
    (r) => Number(r.dayIndex) === dayIndex && r.slot === slot
  );
  if (!row) {
    setStatus("Internal error: slot not found.");
    return;
  }

  if (program === "REG") {
    row.regularPlateName = value;
  } else {
    row.hipPlateName = value;
  }

  try {
    eligibleCache = {};
    setStatus("Saving menu...");
    await apiPost("saveMenu", { menu: appState.menu });
    setStatus("Menu saved.");
    updateControlsUi();
  } catch (err) {
    console.error(err);
    setStatus("Error saving menu: " + (err.message || err));
  }
}

// === EXPORT HANDLERS (use original layout) ===

async function handleExportReg() {
  try {
    if (!appState || !Array.isArray(appState.menu) || !appState.menu.length) {
      setStatus("No menu to export.");
      return;
    }
    setStatus("Exporting Regular JPG...");
    const data = await apiPost("exportMenuJpgData", {
      menu: appState.menu,
      // leave title + subtitle empty → server uses defaults (MENU 84 etc.)
      title: "",
      subtitle: "",
      program: "REG",
    });
    renderAndDownloadJpgFromExportData(data);
    setStatus("Regular JPG ready for download.");
  } catch (err) {
    console.error(err);
    setStatus("Error exporting Regular JPG: " + (err.message || err));
  }
}

async function handleExportHip() {
  try {
    if (!appState || !Array.isArray(appState.menu) || !appState.menu.length) {
      setStatus("No menu to export.");
      return;
    }
    setStatus("Exporting HIP JPG...");
    const data = await apiPost("exportMenuJpgData", {
      menu: appState.menu,
      title: "",
      subtitle: "", // server will default to "High in protein" for HIP
      program: "HIP",
    });
    renderAndDownloadJpgFromExportData(data);
    setStatus("HIP JPG ready for download.");
  } catch (err) {
    console.error(err);
    setStatus("Error exporting HIP JPG: " + (err.message || err));
  }
}

// === ORIGINAL EXPORT RENDERER (unaltered, just moved here) ===

function renderAndDownloadJpgFromExportData(data) {
  const container = document.getElementById("exportCanvasContainer");
  if (!container) {
    setStatus("Export container not found.");
    return;
  }

  // Clear previous content
  container.innerHTML = "";

  // Build export page wrapper
  const page = document.createElement("div");
  page.className = "export-page";
  page.style.position = "relative";
  page.style.width = "900px";
  page.style.height = "1600px";
  page.style.boxSizing = "border-box";
  page.style.padding = "80px 40px 80px 40px";
  page.style.fontFamily = "Arial, Helvetica, sans-serif";
  page.style.backgroundColor = "#ffffff";
  page.style.overflow = "hidden";

  // Background image (if any)
  if (data.backgroundUrl) {
    const bg = document.createElement("img");
    bg.src = data.backgroundUrl;
    bg.style.position = "absolute";
    bg.style.top = "0";
    bg.style.left = "0";
    bg.style.width = "100%";
    bg.style.height = "100%";
    bg.style.objectFit = "cover";
    bg.style.zIndex = "0";
     page.appendChild(bg);
  }

  // Content wrapper
  const content = document.createElement("div");
  content.style.position = "relative";
  content.style.zIndex = "2";
  content.style.height = "100%";
  content.style.paddingTop = "380px";
  content.style.boxSizing = "border-box";
  page.appendChild(content);

  // Header
  const header = document.createElement("div");
  header.style.position = "absolute";
  header.style.top = "150px";
  header.style.left = "40px";
  header.style.right = "40px";
  header.style.display = "flex";
  header.style.justifyContent = "center";
  header.style.alignItems = "flex-end";

  const titleEl = document.createElement("div");
  titleEl.textContent = data.title || "";
  titleEl.style.fontFamily = '"Times New Roman", Georgia, serif';
  titleEl.style.fontSize = "98px";
  titleEl.style.letterSpacing = "2px";
  titleEl.style.fontWeight = "400";

  header.appendChild(titleEl);

  if (data.subtitle) {
    const subEl = document.createElement("div");
    subEl.textContent = data.subtitle;
    subEl.style.position = "absolute";
    subEl.style.right = "0";
    subEl.style.transform = "translateY(18px)";
    subEl.style.fontFamily = "Arial, Helvetica, sans-serif";
    subEl.style.fontSize = "22px";
    subEl.style.fontWeight = "400";
    header.appendChild(subEl);
  }

  content.appendChild(header);

  // Grid wrap
  const gridWrap = document.createElement("div");
  gridWrap.style.width = "100%";
  gridWrap.style.display = "flex";
  gridWrap.style.justifyContent = "center";
  content.appendChild(gridWrap);

  const daysGrid = document.createElement("div");
  daysGrid.style.width = "100%";
  daysGrid.style.maxWidth = "820px";
  daysGrid.style.display = "flex";
  daysGrid.style.flexDirection = "column";
  daysGrid.style.rowGap = "26px";
  gridWrap.appendChild(daysGrid);

  const totalDays = data.days;
  const topRowCount = Math.min(totalDays, 3);
  const bottomRowCount = totalDays - topRowCount;

  function createDayCard(dayNumber) {
    const mealsForDay = data.menuByDay[dayNumber] || [];

    let breakfast = "";
    let lunchA = "";
    let lunchB = "";
    let dinner = "";
    let snack1 = "";
    let snack2 = "";

    mealsForDay.forEach((item) => {
      const slot = item.slot;
      const plate = item.plateName;
      if (slot === "Breakfast") {
        breakfast = plate;
      } else if (slot === "Lunch A") {
        lunchA = plate;
      } else if (slot === "Lunch B") {
        lunchB = plate;
      } else if (slot === "Dinner") {
        dinner = plate;
      } else if (slot === "Snack1" || slot === "Snack 1") {
        snack1 = plate;
      } else if (slot === "Snack2" || slot === "Snack 2") {
        snack2 = plate;
      }
    });

    let lunchText = "";
    if (lunchA && lunchB) {
      lunchText = lunchA + " or " + lunchB;
    } else if (lunchA) {
      lunchText = lunchA;
    } else if (lunchB) {
      lunchText = lunchB;
    }

    const isExplicitOff =
      Array.isArray(data.offDays) && data.offDays.indexOf(dayNumber) !== -1;
    const isDayOff =
      isExplicitOff ||
      (!breakfast && !lunchText && !dinner && !snack1 && !snack2);

    const card = document.createElement("div");
    card.style.width = "250px";
    card.style.minHeight = "360px";
    card.style.background = "rgba(255,255,255,0.96)";
    card.style.borderRadius = "48px";
    card.style.padding = "22px 22px 20px 22px";
    card.style.boxSizing = "border-box";
    card.style.boxShadow = "0 4px 12px rgba(0,0,0,0.18)";
    card.style.pageBreakInside = "avoid";

    const dayTitle = document.createElement("div");
    dayTitle.textContent = "Day " + dayNumber;
    dayTitle.style.fontFamily = '"Times New Roman", Georgia, serif';
    dayTitle.style.fontSize = "30px";
    dayTitle.style.marginBottom = "12px";
    dayTitle.style.textAlign = "center";
    card.appendChild(dayTitle);

    if (isDayOff) {
      const wrapper = document.createElement("div");
      wrapper.style.marginTop = "80px";
      wrapper.style.textAlign = "center";
      const stamp = document.createElement("span");
      stamp.textContent = "DAY OFF";
      stamp.style.display = "inline-block";
      stamp.style.padding = "10px 36px";
      stamp.style.border = "4px solid #b71c1c";
      stamp.style.color = "#b71c1c";
      stamp.style.fontFamily = '"Arial Black", Impact, sans-serif';
      stamp.style.fontSize = "32px";
      stamp.style.fontStyle = "italic";
      stamp.style.textTransform = "uppercase";
      stamp.style.letterSpacing = "2px";
      stamp.style.transform = "rotate(-8deg)";
      stamp.style.borderRadius = "8px";
      wrapper.appendChild(stamp);
      card.appendChild(wrapper);
    } else {
      const meals = document.createElement("div");
      meals.style.fontFamily = "Arial, Helvetica, sans-serif";
      meals.style.fontSize = "18px";
      meals.style.lineHeight = "1.35";

      function addLine(label, text) {
        if (!text) return;
        const line = document.createElement("span");
        line.style.display = "block";
        line.style.marginBottom = "2px";

        const lbl = document.createElement("span");
        lbl.style.fontWeight = "700";
        lbl.textContent = label + ": ";

        const val = document.createElement("span");
        val.textContent = text;

        line.appendChild(lbl);
        line.appendChild(val);
        meals.appendChild(line);
      }

      addLine("Breakfast", breakfast);
      addLine("Lunch", lunchText);
      addLine("Dinner", dinner);
      addLine("Snack 1", snack1);
      addLine("Snack 2", snack2);

      card.appendChild(meals);
    }

    return card;
  }

  // TOP ROW
  const topRow = document.createElement("div");
  topRow.style.display = "flex";
  topRow.style.justifyContent = "space-between";
  daysGrid.appendChild(topRow);

  for (let d = 1; d <= topRowCount; d++) {
    topRow.appendChild(createDayCard(d));
  }

  // BOTTOM ROW
  if (bottomRowCount > 0) {
    const bottomRow = document.createElement("div");
    bottomRow.style.display = "flex";
    bottomRow.style.justifyContent =
      bottomRowCount === 2 ? "center" : "space-between";
    if (bottomRowCount === 2) {
      bottomRow.style.columnGap = "140px";
    }
    daysGrid.appendChild(bottomRow);

    for (let d2 = topRowCount + 1; d2 <= totalDays; d2++) {
      bottomRow.appendChild(createDayCard(d2));
    }
  }

  container.appendChild(page);

  // Use html2canvas to render to JPG
  html2canvas(page, {
    backgroundColor: null,
    scale: 2,
  })
    .then((canvas) => {
      canvas.toBlob(
        (blob) => {
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");

          // Base title from data
          const baseTitle = data.title || "Menu";

          // If HIP, append " - HIP" to the title for the file name
          const fileTitle =
            data.program === "HIP" ? baseTitle + " - HIP" : baseTitle;

          const fileName = fileTitle + ".jpg";

          a.href = url;
          a.download = fileName;
          document.body.appendChild(a);
          a.click();
          a.remove();
          URL.revokeObjectURL(url);
        },
        "image/jpeg",
        0.95
      );
    })
    .catch((err) => {
      console.error(err);
      setStatus("Error rendering JPG: " + err);
    });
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
