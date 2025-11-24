// === CONFIG: your Apps Script backend URL ===
const APPS_SCRIPT_BASE =
  "https://script.google.com/macros/s/AKfycbwFydMflgAKhz01uHKQxMj1IW5f9CDxAWY4mT1xD6QBXI0cUrOTn_TJ1W46lEA_Xvs/exec";

// Global app state (mirrors what backend returns from action=state)
let appState = null;
let controlsWired = false;
let currentViewProfile = "REG"; // "REG" or "HIP"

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

function buildDayCard(dayNumber, rows, profile) {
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

  // Collect plates per slot for the selected profile
  const bySlot = {};
  rows.forEach((r) => {
    const slot = r.slot;
    const name =
      profile === "HIP"
        ? (r.hipPlateName || "")
        : (r.regularPlateName || "");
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

function renderSettings(state) {
  const s = state && state.settings;
  if (!s) return;

  const overrideCheckbox = document.getElementById("settings-menu-override");
  const numberInput = document.getElementById("settings-menu-number");

  if (overrideCheckbox) {
    overrideCheckbox.checked = !!s.menuNumberOverride;
  }
  if (numberInput) {
    numberInput.value = s.menuNumber || "";
    numberInput.disabled = !overrideCheckbox.checked;
  }
}

function renderMenu() {
  const menuSection = document.getElementById("menu");
  const container = document.getElementById("menu-days");
  const heading = document.getElementById("menu-heading");
  if (!menuSection || !container) return;

  const menu = (appState && appState.menu) || [];
  if (!menu.length) {
    container.innerHTML = "<p class=\"empty-menu\">No menu saved yet.</p>";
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
  const saveSettingsBtn = document.getElementById("btn-save-settings");
  const overrideCheckbox = document.getElementById("settings-menu-override");

  if (genBtn) genBtn.addEventListener("click", handleGenerate);
  if (applyBtn) applyBtn.addEventListener("click", handleApply);
  if (undoBtn) undoBtn.addEventListener("click", handleUndo);
  if (clearBtn) clearBtn.addEventListener("click", handleClear);
  if (exportRegBtn) exportRegBtn.addEventListener("click", handleExportReg);
  if (exportHipBtn) exportHipBtn.addEventListener("click", handleExportHip);
  if (viewRegBtn) viewRegBtn.addEventListener("click", () => setViewProfile("REG"));
  if (viewHipBtn) viewHipBtn.addEventListener("click", () => setViewProfile("HIP"));
  if (saveSettingsBtn) {
    saveSettingsBtn.addEventListener("click", handleSaveSettings);
  }
  if (overrideCheckbox) {
    overrideCheckbox.addEventListener("change", handleOverrideCheckboxChange);
  }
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
  renderSettings(appState);
  renderMenu();
  updateControlsUi();
}

// === BUTTON HANDLERS ===

function handleOverrideCheckboxChange() {
  const overrideCheckbox = document.getElementById("settings-menu-override");
  const numberInput = document.getElementById("settings-menu-number");
  if (!overrideCheckbox || !numberInput) return;

  numberInput.disabled = !overrideCheckbox.checked;
}

async function handleSaveSettings() {
  try {
    const overrideCheckbox = document.getElementById("settings-menu-override");
    const numberInput = document.getElementById("settings-menu-number");
    if (!overrideCheckbox || !numberInput) return;

    const override = !!overrideCheckbox.checked;
    let menuNumber = null;

    if (override) {
      const val = numberInput.value.trim();
      if (!val) {
        setStatus("Please enter a menu number or uncheck override.");
        return;
      }
      const num = Number(val);
      if (isNaN(num) || num <= 0) {
        setStatus("Menu number must be a positive number.");
        return;
      }
      menuNumber = num;
    }

    setStatus("Saving settings...");

    const settingsPayload = {
      menuNumberOverride: override,
      menuNumber: menuNumber
    };

    const updated = await apiPost("saveSettings", { settings: settingsPayload });

    if (!appState) appState = {};
    appState.settings = updated;

    renderSettings(appState);
    setStatus("Settings saved.");
  } catch (err) {
    console.error(err);
    setStatus("Error saving settings: " + (err.message || err));
  }
}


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

    // If you want a browser confirm, uncomment the next 4 lines
    // const ok = window.confirm("Clear the current menu (and undo state)?");
    // if (!ok) {
    //   return;
    // }

    setStatus("Clearing menu...");
    await apiPost("clearMenu", {});      // calls action=clearMenu
    await loadState();                   // refresh state (menu empty, undo gone)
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
