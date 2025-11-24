// script.js
// Weekly menu page: summary, generation, apply/undo, export, and light day editing.

// Global app state (mirrors what backend returns from action=state)
let appState = null;
let controlsWired = false;
let currentViewProfile = "REG"; // "REG" or "HIP"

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

// Slot → meal key used for filtering plate options
function getSlotMealKey(slot) {
  const s = (slot || "").toString().toLowerCase();
  if (s.includes("breakfast")) return "breakfast";
  if (s.startsWith("lunch")) return "lunch";
  if (s.includes("dinner")) return "dinner";
  if (s.includes("snack1")) return "snack1";
  if (s.includes("snack2")) return "snack2";
  return "";
}

// Get plate options for this profile + slot, based on Bank data from state
function getPlatesForSlot(profile, slot) {
  if (!appState || !Array.isArray(appState.plates)) return [];
  const key = getSlotMealKey(slot);
  const plates = appState.plates || [];
  if (!key) {
    return plates
      .filter((p) => p && p.active !== false && p.name)
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  return plates
    .filter((p) => {
      if (!p || p.active === false || !p.name) return false;
      const mealRaw =
        profile === "HIP" ? p.hipMeal || "" : p.mealRegular || "";
      const m = mealRaw.toString().toLowerCase();
      if (!m) return false;
      if (key === "lunch") return m.includes("lunch");
      if (key === "snack1") return m.includes("snack1") || m.includes("snack 1");
      if (key === "snack2") return m.includes("snack2") || m.includes("snack 2");
      return m.includes(key);
    })
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name));
}

// Build one day card (view-only, plus Edit button)
function buildDayCard(dayNumber, rows, profile) {
  const card = document.createElement("article");
  card.className = "day-card";

  const header = document.createElement("div");
  header.className = "day-header";

  const left = document.createElement("div");
  left.className = "day-header-left";

  const title = document.createElement("div");
  title.className = "day-title";
  title.textContent = `Day ${dayNumber}`;
  left.appendChild(title);

  const chip = document.createElement("div");
  chip.className = "day-chip";
  chip.textContent = `${rows.length} slots`;
  left.appendChild(chip);

  const right = document.createElement("div");
  right.className = "day-header-right";

  const editBtn = document.createElement("button");
  editBtn.type = "button";
  editBtn.className = "btn btn-secondary btn-sm day-edit-btn";
  editBtn.textContent = "Edit";
  editBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    openDayEditor(dayNumber, rows);
  });

  right.appendChild(editBtn);

  header.appendChild(left);
  header.appendChild(right);

  card.appendChild(header);

  const isOff = rows.some((r) => r.isOff);

  if (isOff) {
    const off = document.createElement("div");
    off.className = "day-off";
    off.textContent = "Day off — no meals planned.";
    card.appendChild(off);
    return card;
  }

  // Collect plates per slot for the selected profile
  const bySlot = {};
  rows.forEach((r) => {
    const slot = r.slot;
    const name =
      profile === "HIP" ? r.hipPlateName || "" : r.regularPlateName || "";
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

// Render all cards for current profile
function renderMenu() {
  const menuSection = document.getElementById("menu");
  const container = document.getElementById("menu-days");
  const heading = document.getElementById("menu-heading");
  if (!menuSection || !container) return;

  const menu = (appState && appState.menu) || [];
  if (!menu.length) {
    container.innerHTML = '<p class="empty-menu">No menu saved yet.</p>';
    if (heading) {
      heading.textContent = "This week’s menu (Regular)";
    }
    menuSection.hidden = false;
    return;
  }

  // Update heading based on current profile
  if (heading) {
    heading.textContent =
      currentViewProfile === "HIP"
        ? "This week’s menu (High protein)"
        : "This week’s menu (Regular)";
  }

  const byDay = groupMenuByDay(menu);
  const dayNumbers = Object.keys(byDay)
    .map((n) => Number(n))
    .sort((a, b) => a - b);

  container.innerHTML = "";

  dayNumbers.forEach((day) => {
    const rows = byDay[day] || [];
    const card = buildDayCard(day, rows, currentViewProfile);
    container.appendChild(card);
  });

  menuSection.hidden = false;
}

// === DAY EDITOR OVERLAY ===

function openDayEditor(dayNumber, rows) {
  if (!rows || !rows.length) return;

  const overlay = document.createElement("div");
  overlay.className = "menu-editor-overlay";

  const panel = document.createElement("div");
  panel.className = "menu-editor-panel";
  overlay.appendChild(panel);

  // Close on backdrop click
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) {
      document.body.removeChild(overlay);
    }
  });

  const header = document.createElement("div");
  header.className = "menu-editor-header";

  const title = document.createElement("h2");
  title.className = "menu-editor-title";
  title.textContent = `Edit Day ${dayNumber} (${
    currentViewProfile === "HIP" ? "High protein" : "Regular"
  })`;
  header.appendChild(title);

  const subtitle = document.createElement("p");
  subtitle.className = "menu-editor-subtitle";
  subtitle.textContent =
    "Changes are saved locally. Use Apply menu to update the Sheet.";
  header.appendChild(subtitle);

  panel.appendChild(header);

  // Local copy, so Cancel can discard changes
  const localRows = rows.map((r) => ({
    dayIndex: r.dayIndex,
    slot: r.slot,
    isOff: !!r.isOff,
    regularPlateName: r.regularPlateName || "",
    hipPlateName: r.hipPlateName || "",
  }));
  let localIsOff = localRows.some((r) => r.isOff);

  const dayOffContainer = document.createElement("div");
  dayOffContainer.className = "menu-editor-dayoff";
  const dayOffLabel = document.createElement("label");
  dayOffLabel.className = "field-label-inline";
  const dayOffCheckbox = document.createElement("input");
  dayOffCheckbox.type = "checkbox";
  dayOffCheckbox.checked = localIsOff;
  const dayOffSpan = document.createElement("span");
  dayOffSpan.textContent = "Day off — no meals planned.";
  dayOffLabel.appendChild(dayOffCheckbox);
  dayOffLabel.appendChild(dayOffSpan);
  dayOffContainer.appendChild(dayOffLabel);
  panel.appendChild(dayOffContainer);

  const body = document.createElement("div");
  body.className = "menu-editor-body";

  function applyDisabledState() {
    const disabled = localIsOff;
    body.querySelectorAll("select").forEach((sel) => {
      sel.disabled = disabled;
    });
  }

  localRows.forEach((lr, idx) => {
    const rowEl = document.createElement("div");
    rowEl.className = "menu-editor-row";

    const slotLabel = document.createElement("div");
    slotLabel.className = "menu-editor-slot";
    slotLabel.textContent = lr.slot;
    rowEl.appendChild(slotLabel);

    const selectWrap = document.createElement("div");
    selectWrap.className = "menu-editor-selectwrap";

    const select = document.createElement("select");
    select.className = "field-input menu-editor-select";

    const emptyOpt = document.createElement("option");
    emptyOpt.value = "";
    emptyOpt.textContent = "— No plate —";
    select.appendChild(emptyOpt);

    const options = getPlatesForSlot(currentViewProfile, lr.slot);
    options.forEach((p) => {
      const opt = document.createElement("option");
      opt.value = p.name;
      opt.textContent = p.name;
      select.appendChild(opt);
    });

    const currentName =
      currentViewProfile === "HIP" ? lr.hipPlateName : lr.regularPlateName;
    select.value = currentName || "";
    select.dataset.index = String(idx);

    select.addEventListener("change", (e) => {
      const index = Number(e.target.dataset.index);
      const name = e.target.value || "";
      const rowRef = localRows[index];
      if (!rowRef) return;
      if (currentViewProfile === "HIP") {
        rowRef.hipPlateName = name;
      } else {
        rowRef.regularPlateName = name;
      }
    });

    selectWrap.appendChild(select);
    rowEl.appendChild(selectWrap);
    body.appendChild(rowEl);
  });

  panel.appendChild(body);

  dayOffCheckbox.addEventListener("change", () => {
    localIsOff = !!dayOffCheckbox.checked;
    localRows.forEach((r) => {
      r.isOff = localIsOff;
    });
    applyDisabledState();
  });

  applyDisabledState();

  const footer = document.createElement("div");
  footer.className = "menu-editor-footer";

  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "btn btn-secondary btn-sm";
  cancelBtn.textContent = "Cancel";
  cancelBtn.addEventListener("click", () => {
    document.body.removeChild(overlay);
  });

  const saveBtn = document.createElement("button");
  saveBtn.type = "button";
  saveBtn.className = "btn btn-primary btn-sm";
  saveBtn.textContent = "Save";
  saveBtn.addEventListener("click", () => {
    if (!appState || !Array.isArray(appState.menu)) {
      document.body.removeChild(overlay);
      return;
    }

    // Commit local changes back into appState.menu
    appState.menu.forEach((mrow) => {
      if (Number(mrow.dayIndex) !== dayNumber) return;
      const lr = localRows.find((r) => r.slot === mrow.slot);
      if (!lr) return;
      mrow.isOff = lr.isOff;
      mrow.regularPlateName = lr.regularPlateName || "";
      mrow.hipPlateName = lr.hipPlateName || "";
    });

    renderMenu();
    updateControlsUi();
    setStatus(
      `Day ${dayNumber} updated for ${
        currentViewProfile === "HIP" ? "High protein" : "Regular"
      } (not yet applied).`
    );
    document.body.removeChild(overlay);
  });

  footer.appendChild(cancelBtn);
  footer.appendChild(saveBtn);
  panel.appendChild(footer);

  document.body.appendChild(overlay);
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
  const viewRegBtn = document.getElementById("view-regular");
  const viewHipBtn = document.getElementById("view-hip");

  if (genBtn) genBtn.addEventListener("click", handleGenerate);
  if (applyBtn) applyBtn.addEventListener("click", handleApply);
  if (undoBtn) undoBtn.addEventListener("click", handleUndo);
  if (clearBtn) clearBtn.addEventListener("click", handleClear);
  if (exportRegBtn) exportRegBtn.addEventListener("click", handleExportReg);
  if (exportHipBtn) exportHipBtn.addEventListener("click", handleExportHip);
  if (viewRegBtn)
    viewRegBtn.addEventListener("click", () => setViewProfile("REG"));
  if (viewHipBtn)
    viewHipBtn.addEventListener("click", () => setViewProfile("HIP"));
}

function setViewProfile(profile) {
  if (profile !== "REG" && profile !== "HIP") return;
  if (currentViewProfile === profile) return;

  currentViewProfile = profile;

  const regBtn = document.getElementById("view-regular");
  const hipBtn = document.getElementById("view-hip");

  if (regBtn && hipBtn) {
    if (profile === "REG") {
      regBtn.classList.add("btn-chip-active");
      hipBtn.classList.remove("btn-chip-active");
    } else {
      hipBtn.classList.add("btn-chip-active");
      regBtn.classList.remove("btn-chip-active");
    }
  }

  // Re-render cards in the new profile
  renderMenu();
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
    await loadState(); // refresh state (menu empty, undo gone)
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

// === ORIGINAL EXPORT RENDERER (unaltered) ===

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
