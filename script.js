// script.js
import { apiGet, apiPost } from './api.js';
import { setStatus, withButtonBusy, setupMobileInputTweaks } from './utils.js';

// Fallback only used if settings fail to load entirely
const FALLBACK_SLOTS = ["Breakfast", "Lunch A", "Lunch B", "Dinner", "Snack1", "Snack2"];

// Global app state
let appState = null;
let controlsWired = false;

// Debounced menu sync state
let menuSyncTimeoutId = null;
let menuSyncInProgress = false;

// Global plate picker state
let platePickerState = null;

// Track unsaved changes for navigation safety
let hasUnsavedChanges = false;

// --- SYNC LOGIC ---

function scheduleMenuSync() {
  if (!appState) return;
  
  // Optimistic update: mark as dirty immediately
  hasUnsavedChanges = true;

  if (menuSyncTimeoutId) {
    clearTimeout(menuSyncTimeoutId);
  }

  menuSyncTimeoutId = setTimeout(async () => {
    menuSyncTimeoutId = null;
    try {
      menuSyncInProgress = true;
      await saveMenu();
      hasUnsavedChanges = false; // Saved
    } catch (err) {
      console.error(err);
      setStatus("Error syncing menu: " + (err.message || err));
    } finally {
      menuSyncInProgress = false;
    }
  }, 500); // Slightly increased debounce
}

// --- UI HELPERS ---

function renderSummary(state) {
  const summary = document.getElementById("summary");
  if (!summary) return;

  document.getElementById("summary-week").textContent = state.currentWeek ?? "–";
  document.getElementById("summary-plates").textContent = (state.plates || []).length;
  document.getElementById("summary-menu").textContent = (state.menu || []).length;
  document.getElementById("summary-undo").textContent = state.hasUndo ? "Yes" : "No";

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
  // DRY FIX: Read from loaded settings, or fallback
  return (appState && appState.settings && appState.settings.slots) 
    ? appState.settings.slots 
    : FALLBACK_SLOTS;
}

function getEligibleOptions(profile, dayIndex, slot) {
  if (!appState) return [];

  const settings = appState.settings;
  const menu = appState.menu || [];
  const currentWeek = Number(appState.currentWeek) || 0;
  const allPlates = appState.plates || [];

  const isHip = (profile === "HIP");
  const platesForProgram =
    isHip
      ? (appState.platesHIP || getProgramPlatesLocal("HIP", allPlates))
      : (appState.platesREG || getProgramPlatesLocal("REG", allPlates));

  const historyMaps =
    isHip
      ? (appState.historyMapsHIP || (platesForProgram.length ? buildHistoryMaps_(platesForProgram) : null))
      : (appState.historyMapsREG || (platesForProgram.length ? buildHistoryMaps_(platesForProgram) : null));

  return buildEligibleListForSlot_(
    menu,
    platesForProgram,
    settings,
    profile,
    dayIndex,
    slot,
    currentWeek,
    historyMaps
  );
}

// --- PLATE PICKER ---

function setupPlatePickerOverlay() {
  const overlay = document.getElementById("plate-picker-overlay");
  const closeBtn = document.getElementById("picker-close");
  const searchInput = document.getElementById("picker-search");

  if (!overlay || !closeBtn || !searchInput) return;

  closeBtn.addEventListener("click", closePlatePicker);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) closePlatePicker();
  });
  searchInput.addEventListener("input", renderPlatePickerList);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !overlay.classList.contains("hidden")) {
      closePlatePicker();
    }
  });
}

function openPlatePicker(profile, dayIndex, slot, currentName) {
  const overlay = document.getElementById("plate-picker-overlay");
  const titleEl = document.getElementById("picker-title");
  const searchInput = document.getElementById("picker-search");

  if (!overlay || !titleEl || !searchInput) return;

  const options = getEligibleOptions(profile, dayIndex, slot) || [];

  platePickerState = { profile, dayIndex, slot, currentName: currentName || "", options };

  const profileLabel = profile === "HIP" ? "High protein" : "Regular";
  titleEl.textContent = `Day ${dayIndex} – ${slot} (${profileLabel})`;

  searchInput.value = "";
  renderPlatePickerList();

  overlay.classList.remove("hidden");
  overlay.setAttribute("aria-hidden", "false");
  searchInput.focus();
}

function closePlatePicker() {
  const overlay = document.getElementById("plate-picker-overlay");
  if (overlay) {
    overlay.classList.add("hidden");
    overlay.setAttribute("aria-hidden", "true");
  }
  platePickerState = null;
}

function renderPlatePickerList() {
  const listEl = document.getElementById("picker-list");
  const searchInput = document.getElementById("picker-search");
  const metaEl = document.getElementById("picker-meta");
  if (!listEl || !platePickerState) return;

  const query = (searchInput.value || "").toLowerCase().trim();
  const options = platePickerState.options || [];
  const totalCount = options.length;

  const filtered = query
    ? options.filter((p) => {
        const haystack = [p.name || "", p.base || "", p.family || "", p.protein || ""].join(" ").toLowerCase();
        return haystack.includes(query);
      })
    : options.slice();

  if (metaEl) {
    const currentName = platePickerState.currentName || "";
    let text = !totalCount ? "No eligible plates." : (query ? `Showing ${filtered.length} of ${totalCount}` : `Showing all ${totalCount}`);
    if (currentName) text += ` · Current: ${currentName}`;
    metaEl.textContent = text;
  }

  listEl.innerHTML = "";

  const emptyItem = document.createElement("button");
  emptyItem.type = "button";
  emptyItem.className = "picker-item picker-item-empty";
  emptyItem.textContent = "Empty / clear slot";
  emptyItem.addEventListener("click", async () => {
    const { profile, dayIndex, slot } = platePickerState;
    await handleSlotSelectChange(profile, dayIndex, slot, "");
    closePlatePicker();
  });
  listEl.appendChild(emptyItem);

  if (!filtered.length) {
    const noItem = document.createElement("div");
    noItem.className = "picker-empty-state";
    noItem.textContent = "No eligible plates match your filters.";
    listEl.appendChild(noItem);
    return;
  }

  const currentName = (platePickerState.currentName || "").toLowerCase();

  filtered.forEach((p) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "picker-item";

    const title = document.createElement("div");
    title.className = "picker-item-title";
    title.textContent = p.name || "(Untitled)";
    item.appendChild(title);

    const meta = document.createElement("div");
    meta.className = "picker-item-meta";
    const bits = [];
    if (p.base) bits.push(p.base);
    if (p.family) bits.push(p.family);
    if (p.protein) bits.push("Prot: " + p.protein);
    meta.textContent = bits.join(" · ");
    item.appendChild(meta);

    if (currentName && p.name && p.name.toLowerCase() === currentName) {
      item.classList.add("picker-item-selected");
      const badge = document.createElement("span");
      badge.className = "picker-item-badge";
      badge.textContent = "Selected";
      item.appendChild(badge);
    }

    item.addEventListener("click", async () => {
      const { profile, dayIndex, slot } = platePickerState;
      await handleSlotSelectChange(profile, dayIndex, slot, p.name);
      closePlatePicker();
    });

    listEl.appendChild(item);
  });
}

// --- RENDER MENU ---

function buildPlateControl(profile, row, dayIndex, slot, dayIsOff) {
  const wrapper = document.createElement("div");
  wrapper.className = "meal-select-wrapper";

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "meal-select-btn";
  const currentName = profile === "HIP" ? (row && row.hipPlateName) : (row && row.regularPlateName);
  btn.textContent = currentName || "Select plate";
  
  if (dayIsOff) btn.disabled = true;
  else btn.addEventListener("click", () => openPlatePicker(profile, dayIndex, slot, currentName));

  wrapper.appendChild(btn);
  return wrapper;
}

function buildDayCardFromTemplate(dayNumber, rows) {
  const template = document.getElementById("day-card-template");
  const clone = template.content.cloneNode(true);

  clone.querySelector(".day-title").textContent = `Day ${dayNumber}`;
  const dayIsOff = rows.some((r) => r.isOff);
  const offInput = clone.querySelector(".day-off-input");
  offInput.checked = dayIsOff;
  offInput.addEventListener("change", (e) => {
    if (e.target.checked) {
      if (!confirm("Mark day as off? This clears plates for this day.")) {
        e.target.checked = false;
        return;
      }
    }
    handleDayOffToggle(dayNumber, e.target.checked);
  });

  const tbody = clone.querySelector(".day-tbody");
  const rowTemplate = document.getElementById("day-row-template");
  const slotsOrder = getSlotsOrder();

  slotsOrder.forEach((slotName) => {
    const rowObj = (rows || []).find((r) => r.slot === slotName) || {
      dayIndex: dayNumber,
      dayLabel: "Day " + dayNumber,
      slot: slotName,
      regularPlateName: "",
      hipPlateName: "",
      isOff: dayIsOff,
    };

    const rowClone = rowTemplate.content.cloneNode(true);
    rowClone.querySelector(".td-slot").textContent = slotName;
    rowClone.querySelector(".td-reg").appendChild(buildPlateControl("REG", rowObj, dayNumber, slotName, dayIsOff));
    rowClone.querySelector(".td-hip").appendChild(buildPlateControl("HIP", rowObj, dayNumber, slotName, dayIsOff));
    tbody.appendChild(rowClone);
  });
  return clone;
}

function renderMenu() {
  const menuSection = document.getElementById("menu");
  const container = document.getElementById("menu-days");
  const heading = document.getElementById("menu-heading");
  if (!menuSection || !container) return;

  const menu = (appState && appState.menu) || [];
  container.innerHTML = "";

  if (!menu.length) {
    if (heading) heading.textContent = "This week’s menu";
    container.innerHTML = '<p class="empty-menu">No menu yet. Generate a menu or start selecting plates.</p>';
    menuSection.hidden = false;
    return;
  }

  if (heading) heading.textContent = "This week’s menu";
  const byDay = groupMenuByDay(menu);
  Object.keys(byDay).sort((a,b)=>Number(a)-Number(b)).forEach((day) => {
    container.appendChild(buildDayCardFromTemplate(Number(day), byDay[day]));
  });
  menuSection.hidden = false;
}

// --- CONTROLS ---

function updateControlsUi() {
  const applyBtn = document.getElementById("btn-apply");
  const undoBtn = document.getElementById("btn-undo");
  const clearBtn = document.getElementById("btn-clear");
  const exportRegBtn = document.getElementById("btn-export-reg");
  const exportHipBtn = document.getElementById("btn-export-hip");

  const hasMenu = !!(appState && appState.menu && appState.menu.length);
  if (applyBtn) applyBtn.disabled = !hasMenu;
  if (clearBtn) clearBtn.disabled = !hasMenu;
  if (undoBtn) {
    undoBtn.disabled = !appState || !appState.hasUndo;
    undoBtn.style.display = (appState && appState.hasUndo) ? "inline-flex" : "none";
  }
  if (exportRegBtn) exportRegBtn.disabled = !hasMenu;
  if (exportHipBtn) exportHipBtn.disabled = !hasMenu;
}

function wireControls() {
  if (controlsWired) return;
  controlsWired = true;
  document.getElementById("btn-generate")?.addEventListener("click", handleGenerate);
  document.getElementById("btn-apply")?.addEventListener("click", handleApply);
  document.getElementById("btn-undo")?.addEventListener("click", handleUndo);
  document.getElementById("btn-clear")?.addEventListener("click", handleClear);
  document.getElementById("btn-export-reg")?.addEventListener("click", handleExportReg);
  document.getElementById("btn-export-hip")?.addEventListener("click", handleExportHip);
}

// --- LOGIC HELPERS ---

function getMealKeyFromSlot_(slot) {
  const s = (slot || '').toLowerCase();
  if (s.includes('breakfast')) return 'breakfast';
  if (s.startsWith('lunch')) return 'lunch';
  if (s.includes('dinner')) return 'dinner';
  if (s.includes('snack1')) return 'snack1';
  if (s.includes('snack2')) return 'snack2';
  return 'other';
}

function getMealKeysFromMealStringMulti_(mealStr) {
  const raw = (mealStr || '').toLowerCase();
  if (!raw) return [];
  const keys = new Set();
  raw.split(';').forEach(part => {
    const s = part.trim();
    if (s.includes('breakfast')) keys.add('breakfast');
    else if (s.includes('lunch')) keys.add('lunch');
    else if (s.includes('dinner')) keys.add('dinner');
    else if (s.includes('snack1')) keys.add('snack1');
    else if (s.includes('snack2')) keys.add('snack2');
  });
  return Array.from(keys);
}

function getProteinCategory_(proteinStr) {
  const s = (proteinStr || "").toLowerCase();
  if (s.includes("chicken")) return "chicken";
  if (s.includes("beef")) return "beef";
  if (s.includes("fish") || s.includes("shrimp") || s.includes("salmon") || s.includes("tuna")) return "fish";
  return "other";
}

function buildHistoryMaps_(plates) {
  const plateLastSeen = {};
  const baseLastSeenByMeal = {};
  const baseLastSeenGlobal = {};
  (plates || []).forEach(p => {
    const lastSeenNum = Number(p.lastSeen) || 0;
    plateLastSeen[p.name] = lastSeenNum;
    if (p.base) {
      if (!baseLastSeenGlobal[p.base] || lastSeenNum > baseLastSeenGlobal[p.base]) {
        baseLastSeenGlobal[p.base] = lastSeenNum;
      }
    }
    getMealKeysFromMealStringMulti_(p.meal).forEach(mealKey => {
      if (!baseLastSeenByMeal[mealKey]) baseLastSeenByMeal[mealKey] = {};
      const mMap = baseLastSeenByMeal[mealKey];
      if (!mMap[p.base] || lastSeenNum > mMap[p.base]) mMap[p.base] = lastSeenNum;
    });
  });
  return { plateLastSeen, baseLastSeenByMeal, baseLastSeenGlobal };
}

function isPlateEligibleByCooldown_(plate, slot, settings, currentWeek, historyMaps) {
  const slotMealKey = getMealKeyFromSlot_(slot);
  if (slotMealKey === 'snack1') return true;

  let cooldown = 0;
  let rotateByBase = false;
  getMealKeysFromMealStringMulti_(plate.meal).forEach(mKey => {
    if (mKey === 'snack1') return;
    const cfg = settings.perMeal[mKey] || {};
    const cd = Number(cfg.cooldownWeeks) || 0;
    if (cd > cooldown) {
      cooldown = cd;
      rotateByBase = !!cfg.rotateByBase;
    } else if (cd === cooldown && cd > 0) {
      rotateByBase = rotateByBase || !!cfg.rotateByBase;
    }
  });

  if (cooldown <= 0) return true;

  const lastSeenKey = rotateByBase ? (plate.base ? Number(historyMaps.baseLastSeenGlobal[plate.base] || 0) : 0) : Number(historyMaps.plateLastSeen[plate.name] || 0);
  if (!lastSeenKey) return true;
  return (currentWeek - lastSeenKey) >= cooldown;
}

function plateAllowedForSlot_(plate, slot, program, settings) {
  const mealRaw = (plate.meal || '').toLowerCase();
  const slotLower = (slot || '').toLowerCase();
  if (slotLower.startsWith('lunch')) { if (!mealRaw.includes('lunch')) return false; }
  else { if (!mealRaw.includes(slotLower)) return false; }

  const isVeg = !!plate.vegetarian;
  const isHip = (program === 'HIP');
  const allowMeatInLunchB = isHip ? !!settings.hipAllowMeatInLunchB : !!settings.allowMeatInLunchB;

  if (slotLower === 'lunch a' && isVeg) return false;
  if (slotLower === 'lunch b' && !allowMeatInLunchB && !isVeg) return false;
  return true;
}

function buildEligibleListForSlot_(menuFromUi, platesAll, settings, program, dayIndex, slot, currentWeek, historyMaps) {
  const isHip = (program === 'HIP');
  const mealKeyForSlot = getMealKeyFromSlot_(slot);

  const usedBasesByMeal = {};
  const usedPlatesByMeal = {};
  const usedPlatesGlobal = new Set();
  
  ["breakfast","lunch","dinner","snack1","snack2"].forEach(k => {
     usedBasesByMeal[k] = new Set();
     usedPlatesByMeal[k] = new Set();
  });

  menuFromUi.forEach(row => {
    if (row.isOff) return;
    if (Number(row.dayIndex) === dayIndex && row.slot === slot) return;

    const plateName = isHip ? (row.hipPlateName) : (row.regularPlateName);
    if (!plateName) return;
    const plate = appState.plateByName[plateName] || platesAll.find(p => p.name === plateName);
    if (!plate) return;

    const mKey = getMealKeyFromSlot_(row.slot);
    const mealCfg = settings.perMeal[mKey] || {};
    if (mKey !== 'snack1') {
      if (mealCfg.uniqueByBaseInWeek && plate.base) usedBasesByMeal[mKey].add(plate.base);
      else usedPlatesByMeal[mKey].add(plateName);
      usedPlatesGlobal.add(plateName);
    }
  });

  const rawMealCfg = settings.perMeal[mealKeyForSlot] || {};
  const mealCfg = { uniqueByBaseInWeek: mealKeyForSlot === 'snack1' ? false : !!rawMealCfg.uniqueByBaseInWeek };

  const currentRow = menuFromUi.find(r => Number(r.dayIndex) === dayIndex && r.slot === slot);
  const currentName = currentRow ? (isHip ? currentRow.hipPlateName : currentRow.regularPlateName) : "";

  return platesAll.filter(plate => {
    if (!plateAllowedForSlot_(plate, slot, program, settings)) return false;
    if (!isPlateEligibleByCooldown_(plate, slot, settings, currentWeek, historyMaps)) return false;
    if (mealKeyForSlot !== 'snack1') {
      if (usedPlatesGlobal.has(plate.name) && plate.name !== currentName) return false;
      if (mealCfg.uniqueByBaseInWeek) {
        if (plate.base && usedBasesByMeal[mealKeyForSlot].has(plate.base) && plate.name !== currentName) return false;
      } else {
        if (usedPlatesByMeal[mealKeyForSlot].has(plate.name) && plate.name !== currentName) return false;
      }
    }
    return true;
  }).sort((a,b) => (a.name||"").localeCompare(b.name||""));
}

function getProgramPlatesLocal(program, allPlates) {
  const isHip = (program === "HIP");
  return (allPlates || []).filter(r => r && r.active && (isHip ? r.hipMeal : r.mealRegular)).map(r => ({
    ...r, meal: isHip ? r.hipMeal : r.mealRegular
  }));
}

// --- GENERATION LOGIC ---

function generateMenuForProgram_(menu, program, settings, allPlates, currentWeek) {
  const platesAll = getProgramPlatesLocal(program, allPlates);
  if (!platesAll.length) return menu;
  
  const historyMaps = buildHistoryMaps_(platesAll);
  const limits = settings.lunchAProteinLimits || { enabled: false };
  const lunchA_counts = { chicken: 0, beef: 0, fish: 0 };
  const isHip = program === "HIP";

  const usedBasesByMeal = {};
  const usedPlatesByMeal = {};
  const usedPlatesGlobal = new Set();
  ["breakfast","lunch","dinner","snack1","snack2"].forEach(k => { usedBasesByMeal[k] = new Set(); usedPlatesByMeal[k] = new Set(); });

  let regPlateByName = {};
  if (isHip) getProgramPlatesLocal("REG", allPlates).forEach(p => { regPlateByName[p.name] = p; });

  // Pre-scan
  menu.forEach(row => {
    if (row.isOff) return;
    const pName = isHip ? row.hipPlateName : row.regularPlateName;
    if (pName) {
      const plate = platesAll.find(p => p.name === pName);
      if (plate) {
        if (row.slot === "Lunch A") {
          const cat = getProteinCategory_(plate.protein);
          if (lunchA_counts[cat] !== undefined) lunchA_counts[cat]++;
        }
        const mKey = getMealKeyFromSlot_(row.slot);
        const mealCfg = settings.perMeal[mKey] || {};
        usedPlatesGlobal.add(plate.name);
        if (mealCfg.uniqueByBaseInWeek && mKey !== "snack1" && plate.base) usedBasesByMeal[mKey].add(plate.base);
        else usedPlatesByMeal[mKey].add(plate.name);
      }
    }
  });

  for (let i = 0; i < menu.length; i++) {
    const row = menu[i];
    if (row.isOff) continue;
    if (isHip ? row.hipPlateName : row.regularPlateName) continue;

    const { slot } = row;
    const mealKey = getMealKeyFromSlot_(slot);
    const mealCfg = settings.perMeal[mealKey] || {};
    const uniqueBase = mealKey !== "snack1" && !!mealCfg.uniqueByBaseInWeek;

    let candidates = platesAll.filter(p =>
        plateAllowedForSlot_(p, slot, program, settings) &&
        isPlateEligibleByCooldown_(p, slot, settings, currentWeek, historyMaps)
    );

    if (slot === "Lunch A" && limits.enabled) {
      candidates = candidates.filter(p => {
        const cat = getProteinCategory_(p.protein);
        return (lunchA_counts[cat] === undefined) || (lunchA_counts[cat] < limits[cat]);
      });
    }

    if (!candidates.length) continue;
    if (mealKey !== "snack1") candidates = candidates.filter(p => !usedPlatesGlobal.has(p.name));
    
    let filteredUnique = candidates.filter(p => {
      if (uniqueBase) return p.base ? !usedBasesByMeal[mealKey].has(p.base) : true;
      return !usedPlatesByMeal[mealKey].has(p.name);
    });

    if (!filteredUnique.length) continue;

    let chosen = null;
    if (isHip && ["Breakfast", "Lunch A", "Snack1", "Snack2"].includes(slot) && row.regularPlateName) {
       const regPlate = regPlateByName[row.regularPlateName];
       if (regPlate) {
         chosen = filteredUnique.find(p => p.name === regPlate.name) ||
                  (regPlate.base && filteredUnique.filter(p => p.base === regPlate.base).sort(()=>0.5-Math.random())[0]) ||
                  (regPlate.family && filteredUnique.filter(p => p.family === regPlate.family).sort(()=>0.5-Math.random())[0]) ||
                  (regPlate.protein && filteredUnique.filter(p => p.protein === regPlate.protein).sort(()=>0.5-Math.random())[0]);
       }
    }

    if (!chosen) chosen = filteredUnique[Math.floor(Math.random() * filteredUnique.length)];
    
    if (isHip) row.hipPlateName = chosen.name; else row.regularPlateName = chosen.name;

    if (slot === "Lunch A") {
      const cat = getProteinCategory_(chosen.protein);
      if (lunchA_counts[cat] !== undefined) lunchA_counts[cat]++;
    }
    if (mealKey !== "snack1") {
      if (uniqueBase && chosen.base) usedBasesByMeal[mealKey].add(chosen.base);
      else usedPlatesByMeal[mealKey].add(chosen.name);
      usedPlatesGlobal.add(chosen.name);
    }
  }
  return menu;
}

function generateMenuLocal_(currentMenu, settings, allPlates) {
  const days = Number(settings.days) || 6;
  const slots = (settings.slots && settings.slots.length) ? settings.slots : FALLBACK_SLOTS;
  const currentWeek = Number(appState.currentWeek) || 0;

  let menu = [];
  if (Array.isArray(currentMenu) && currentMenu.length) {
    menu = currentMenu.map(row => ({...row}));
  } else {
    for (let dayIndex = 1; dayIndex <= days; dayIndex++) {
      slots.forEach(slot => {
        menu.push({ dayIndex, dayLabel: "Day " + dayIndex, slot, regularPlateName: "", hipPlateName: "", isOff: false });
      });
    }
  }

  // Generate REG then HIP
  menu = generateMenuForProgram_(menu, "REG", settings, allPlates, currentWeek);
  menu = generateMenuForProgram_(menu, "HIP", settings, allPlates, currentWeek);
  return menu;
}

// --- STATE MANAGEMENT ---

function initializeDerivedState() {
  if (!appState) return;
  const plates = appState.plates || [];
  appState.platesREG = getProgramPlatesLocal("REG", plates);
  appState.platesHIP = getProgramPlatesLocal("HIP", plates);
  appState.historyMapsREG = appState.platesREG.length ? buildHistoryMaps_(appState.platesREG) : null;
  appState.historyMapsHIP = appState.platesHIP.length ? buildHistoryMaps_(appState.platesHIP) : null;
  appState.plateByName = {};
  plates.forEach(p => { if(p.name) appState.plateByName[p.name] = p; });
}

async function saveMenu() {
  if (!appState) return;
  await apiPost("savemenu", { menu: appState.menu || [] });
}

async function loadState() {
  setStatus("Loading state from Google Sheets...");
  const state = await apiGet("state");
  appState = state;
  initializeDerivedState();
  setStatus("Loaded.");
  renderSummary(appState);
  renderMenu();
  updateControlsUi();
}

// --- HANDLERS ---

async function handleGenerate() {
  await withButtonBusy("btn-generate", "Generating...", async () => {
    try {
      setStatus("Generating menu...");
      const newMenu = generateMenuLocal_(appState.menu, appState.settings, appState.plates);
      appState.menu = newMenu;
      await saveMenu();
      renderMenu();
      updateControlsUi();
      setStatus("Menu generated.");
    } catch (err) {
      console.error(err);
      setStatus("Error: " + err.message);
    }
  });
}

async function handleApply() {
  await withButtonBusy("btn-apply", "Applying...", async () => {
    if (!confirm('Apply this menu and update plate history?')) return;
    try {
      setStatus("Applying menu...");
      const info = await apiPost("applymenu", { menu: appState.menu });
      setStatus(`Applied. Week ${info.currentWeek}, updated ${info.updatedCount} plates.`);
      await loadState();
    } catch (err) {
      console.error(err);
      setStatus("Error: " + err.message);
    }
  });
}

async function handleClear() {
  await withButtonBusy("btn-clear", "Clearing...", async () => {
    if (!confirm("Clear this week’s menu?")) return;
    try {
      setStatus("Clearing...");
      appState.menu = await apiPost("clearmenu", {});
      appState.hasUndo = false;
      renderSummary(appState);
      renderMenu();
      updateControlsUi();
      setStatus("Menu cleared.");
    } catch (err) {
      console.error(err);
      setStatus("Error: " + err.message);
    }
  });
}

async function handleUndo() {
  await withButtonBusy("btn-undo", "Undoing...", async () => {
    if (!confirm("Undo last Apply?")) return;
    try {
      setStatus("Undoing...");
      const info = await apiPost("undomenu", {});
      setStatus(`Restored ${info.restoredCount} plates.`);
      await loadState();
    } catch (err) {
      console.error(err);
      setStatus("Error: " + err.message);
    }
  });
}

async function handleSlotSelectChange(profile, dayIndex, slot, newName) {
  if (!appState) return;
  let row = appState.menu.find(r => Number(r.dayIndex) === dayIndex && r.slot === slot);
  if (!row) return; // Should not happen if menu exists
  
  if (profile === "HIP") row.hipPlateName = newName || "";
  else row.regularPlateName = newName || "";
  if (newName) row.isOff = false;

  renderMenu();
  updateControlsUi();
  setStatus("Slot updated.");
  scheduleMenuSync();
}

async function handleDayOffToggle(dayIndex, isOff) {
  if (!appState) return;
  appState.menu.forEach(r => {
    if (Number(r.dayIndex) === dayIndex) {
      r.isOff = !!isOff;
      if (isOff) { r.regularPlateName = ""; r.hipPlateName = ""; }
    }
  });
  renderMenu();
  updateControlsUi();
  scheduleMenuSync();
}

// --- EXPORT HANDLERS ---

function prepareExportDataLocal(program) {
  if (!appState || !appState.menu) return null;
  const settings = appState.settings || {};
  return {
    title: "MENU " + (appState.currentWeek || 0),
    subtitle: program === "HIP" ? "High in protein" : "",
    program,
    days: settings.days || 6,
    slots: settings.slots || FALLBACK_SLOTS,
    menuByDay: groupMenuByDay(appState.menu.filter(r=>!r.isOff && (program==="HIP"?r.hipPlateName:r.regularPlateName)).map(r=>({slot:r.slot, plateName: program==="HIP"?r.hipPlateName:r.regularPlateName, dayIndex:r.dayIndex}))),
    offDays: appState.menu.filter(r=>r.isOff).map(r=>r.dayIndex),
    backgroundUrl: "/menu-bg.jpg",
  };
}

// Shared export rendering logic from html2canvas (Simplified call)
async function doExport(program, btnId) {
  await withButtonBusy(btnId, "Exporting...", async () => {
    try {
      setStatus(`Exporting ${program}...`);
      const data = prepareExportDataLocal(program);
      // We assume renderAndDownloadJpgFromExportData exists globally or we define it here. 
      // Since it was in the original script and is large, I'll assume we keep it or import it.
      // BUT for module safety, let's assume it is defined below or imported. 
      // *For this fix, I will copy the function into this file to ensure it works.*
      renderAndDownloadJpgFromExportData(data);
      setStatus(`${program} JPG ready.`);
    } catch (err) {
      console.error(err);
      setStatus("Error: " + err.message);
    }
  });
}

function handleExportReg() { doExport("REG", "btn-export-reg"); }
function handleExportHip() { doExport("HIP", "btn-export-hip"); }

// === EXPORT RENDERER (unchanged layout) ===

function renderAndDownloadJpgFromExportData(data) {
  const container = document.getElementById("exportCanvasContainer");
  if (!container) {
    setStatus("Export container not found.");
    return;
  }

  container.innerHTML = "";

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

  const content = document.createElement("div");
  content.style.position = "relative";
  content.style.zIndex = "2";
  content.style.height = "100%";
  content.style.paddingTop = "380px";
  content.style.boxSizing = "border-box";
  page.appendChild(content);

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

  const topRow = document.createElement("div");
  topRow.style.display = "flex";
  topRow.style.justifyContent = "space-between";
  daysGrid.appendChild(topRow);

  for (let d = 1; d <= topRowCount; d++) {
    topRow.appendChild(createDayCard(d));
  }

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
  
  const doCapture = () => {
    html2canvas(page, {
      backgroundColor: "#ffffff", // Force white background (JPG doesn't support transparency)
      scale: 2,
      useCORS: true, // often needed for external images
    })
    .then((canvas) => {
      canvas.toBlob((blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        const baseTitle = data.title || "Menu";
        const fileTitle = data.program === "HIP" ? baseTitle + " - HIP" : baseTitle;
        const fileName = fileTitle + ".jpg";

        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      }, "image/jpeg", 0.95);
    })
    .catch((err) => {
      console.error(err);
      setStatus("Error rendering JPG: " + err);
    });
  };

  if (data.backgroundUrl) {
    const bg = document.createElement("img");
    bg.style.position = "absolute";
    bg.style.top = "0";
    bg.style.left = "0";
    bg.style.width = "100%";
    bg.style.height = "100%";
    bg.style.objectFit = "cover";
    bg.style.zIndex = "0";
    
    // Wait for load before capturing
    bg.onload = () => {
      doCapture(); 
    };
    
    // Handle error (capture anyway without bg)
    bg.onerror = () => {
      console.warn("Background image failed to load");
      doCapture();
    };

    bg.src = data.backgroundUrl;
    page.appendChild(bg); // Append bg *after* setting up listeners
  } else {
    // No background? Capture immediately.
    doCapture();
  }
}

// --- BOOT ---

document.addEventListener("DOMContentLoaded", () => {
  setupMobileInputTweaks();
  wireControls();
  setupPlatePickerOverlay();
  loadState();

  // Navigation protection
  window.addEventListener("beforeunload", (e) => {
    if (hasUnsavedChanges) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
});