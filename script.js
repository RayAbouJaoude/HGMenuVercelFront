const DEFAULT_SLOTS = ["Breakfast", "Lunch A", "Lunch B", "Dinner", "Snack1", "Snack2"];

// Global app state
let appState = null;
let controlsWired = false;

// Debounced menu sync state
let menuSyncTimeoutId = null;
let menuSyncInProgress = false;

// Global plate picker state
let platePickerState = null;

// Debounced sync of menu to backend (save + eligible map)
function scheduleMenuSync() {
  if (!appState) return;

  if (menuSyncTimeoutId) {
    clearTimeout(menuSyncTimeoutId);
  }

  menuSyncTimeoutId = setTimeout(async () => {
    menuSyncTimeoutId = null;
    try {
      menuSyncInProgress = true;
      await saveMenu();
      // UI is already updated optimistically by callers.
    } catch (err) {
      console.error(err);
      setStatus("Error syncing menu: " + (err.message || err));
    } finally {
      menuSyncInProgress = false;
    }
  }, 300);
}

async function flushMenuSync() {
  if (!appState) return;

  if (menuSyncTimeoutId) {
    clearTimeout(menuSyncTimeoutId);
    menuSyncTimeoutId = null;
  }

  if (menuSyncInProgress) {
    // Let in-flight sync finish naturally.
    return;
  }

  try {
    menuSyncInProgress = true;
    await saveMenu();
    await loadEligibleMap();
  } catch (err) {
    console.error(err);
    setStatus("Error syncing menu: " + (err.message || err));
  } finally {
    menuSyncInProgress = false;
  }
}

// === UI HELPERS ===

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
  return DEFAULT_SLOTS.slice();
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

// === PLATE PICKER ===

function setupPlatePickerOverlay() {
  const overlay = document.getElementById("plate-picker-overlay");
  const closeBtn = document.getElementById("picker-close");
  const searchInput = document.getElementById("picker-search");

  if (!overlay || !closeBtn || !searchInput) return;

  closeBtn.addEventListener("click", () => {
    closePlatePicker();
  });

  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) {
      closePlatePicker();
    }
  });

  searchInput.addEventListener("input", () => {
    renderPlatePickerList();
  });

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

  platePickerState = {
    profile,
    dayIndex,
    slot,
    currentName: currentName || "",
    options,
  };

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
        const haystack = [
          p.name || "",
          p.base || "",
          p.family || "",
          p.protein || "",
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(query);
      })
    : options.slice();

  if (metaEl) {
    const currentName = platePickerState.currentName || "";
    let text;
    if (!totalCount) {
      text = "No eligible plates for this slot.";
    } else if (query) {
      text = `Showing ${filtered.length} of ${totalCount} plates`;
    } else {
      text = `Showing all ${totalCount} eligible plates`;
    }
    if (currentName) {
      text += ` · Current: ${currentName}`;
    }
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
    title.textContent = p.name || "(Untitled plate)";
    item.appendChild(title);

    const meta = document.createElement("div");
    meta.className = "picker-item-meta";
    const bits = [];
    if (p.base) bits.push(p.base);
    if (p.family) bits.push(p.family);
    if (p.protein) bits.push("Prot: " + p.protein);
    meta.textContent = bits.join(" · ");
    item.appendChild(meta);

    const isCurrent =
      currentName && p.name && p.name.toLowerCase() === currentName;
    if (isCurrent) {
      item.classList.add("picker-item-selected");
      const badge = document.createElement("span");
      badge.className = "picker-item-badge";
      badge.textContent = "Currently selected";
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

function buildPlateControl(profile, row, dayIndex, slot, dayIsOff) {
  const wrapper = document.createElement("div");
  wrapper.className = "meal-select-wrapper";

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "meal-select-btn";

  const currentName =
    profile === "HIP"
      ? (row && row.hipPlateName) || ""
      : (row && row.regularPlateName) || "";

  btn.textContent = currentName || "Select plate";

  if (dayIsOff) {
    btn.disabled = true;
  } else {
    btn.addEventListener("click", () => {
      openPlatePicker(profile, dayIndex, slot, currentName);
    });
  }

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
    const checked = e.target.checked;
    if (checked) {
      const ok = confirm(
        "Mark this whole day as off? This will clear all plates for this day."
      );
      if (!ok) {
        e.target.checked = false;
        return;
      }
    }
    handleDayOffToggle(dayNumber, checked);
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

    const regContainer = rowClone.querySelector(".td-reg");
    regContainer.appendChild(
      buildPlateControl("REG", rowObj, dayNumber, slotName, dayIsOff)
    );

    const hipContainer = rowClone.querySelector(".td-hip");
    hipContainer.appendChild(
      buildPlateControl("HIP", rowObj, dayNumber, slotName, dayIsOff)
    );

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
    if (heading) {
      heading.textContent = "This week’s menu";
    }
    container.innerHTML =
      '<p class="empty-menu">No menu yet. Generate a menu or start selecting plates.</p>';
    menuSection.hidden = false;
    return;
  }

  if (heading) {
    heading.textContent = "This week’s menu (Regular & High protein)";
  }

  const byDay = groupMenuByDay(menu);
  const dayNumbers = Object.keys(byDay)
    .map((n) => Number(n))
    .sort((a, b) => a - b);

  dayNumbers.forEach((day) => {
    const rows = byDay[day] || [];
    const cardFragment = buildDayCardFromTemplate(day, rows);
    container.appendChild(cardFragment);
  });

  menuSection.hidden = false;
}

// === CONTROLS ===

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

// === LOCAL LOGIC ===

function getMealKeyFromSlot_(slot) {
  const s = (slot || '').toString().toLowerCase();
  if (s.includes('breakfast')) return 'breakfast';
  if (s.startsWith('lunch')) return 'lunch';
  if (s.includes('dinner')) return 'dinner';
  if (s.includes('snack1')) return 'snack1';
  if (s.includes('snack2')) return 'snack2';
  return 'other';
}

function getMealKeysFromMealStringMulti_(mealStr) {
  const raw = (mealStr || '').toString().toLowerCase();
  if (!raw) return [];
  const keys = new Set();

  raw.split(';').forEach(part => {
    const s = part.trim();
    if (!s) return;
    if (s.includes('breakfast')) keys.add('breakfast');
    else if (s.includes('lunch')) keys.add('lunch');
    else if (s.includes('dinner')) keys.add('dinner');
    else if (s.includes('snack1')) keys.add('snack1');
    else if (s.includes('snack2')) keys.add('snack2');
  });

  return Array.from(keys);
}

function getProteinCategory_(proteinStr) {
  const s = (proteinStr || "").toString().toLowerCase();
  if (s.includes("chicken")) return "chicken";
  if (s.includes("beef")) return "beef";
  if (s.includes("fish") || s.includes("shrimp") || s.includes("salmon") || s.includes("tuna")) return "fish";
  return "other";
}

function buildHistoryMaps_(plates) {
  const plateLastSeen = {};
  const baseLastSeenGlobal = {};

  (plates || []).forEach(p => {
    const name = p.name;
    const base = p.base || '';
    const lastSeenNum = Number(p.lastSeen) || 0;

    plateLastSeen[name] = lastSeenNum;

    if (base) {
      if (!baseLastSeenGlobal[base] || lastSeenNum > baseLastSeenGlobal[base]) {
        baseLastSeenGlobal[base] = lastSeenNum;
      }
    }
  });

  return { plateLastSeen, baseLastSeenGlobal };
}

function isPlateEligibleByCooldown_(plate, slot, settings, currentWeek, historyMaps) {
  const slotMealKey = getMealKeyFromSlot_(slot);
  if (slotMealKey === 'snack1') return true;

  const { plateLastSeen, baseLastSeenGlobal } = historyMaps;
  const mealKeys = getMealKeysFromMealStringMulti_(plate.meal || '');

  let cooldown = 0;
  let rotateByBase = false;

  mealKeys.forEach(mKey => {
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

  let lastSeenKey = 0;
  if (rotateByBase) {
    const base = plate.base || '';
    lastSeenKey = base ? Number(baseLastSeenGlobal[base] || 0) : 0;
  } else {
    lastSeenKey = Number(plateLastSeen[plate.name] || 0);
  }

  if (!lastSeenKey) return true;
  return (currentWeek - lastSeenKey) >= cooldown;
}

function plateAllowedForSlot_(plate, slot, program, settings) {
  const mealRaw = (plate.meal || '').toString().toLowerCase();
  const slotLower = (slot || '').toString().toLowerCase();

  if (slotLower.startsWith('lunch')) {
    if (!mealRaw.includes('lunch')) return false;
  } else {
    if (!mealRaw.includes(slotLower)) return false;
  }

  const isVeg = !!plate.vegetarian;
  const isHip = (program === 'HIP');

  const allowMeatInLunchB = isHip
    ? !!settings.hipAllowMeatInLunchB
    : !!settings.allowMeatInLunchB;

  if (slotLower === 'lunch a' && isVeg) return false;

  if (slotLower === 'lunch b' && !allowMeatInLunchB) {
    if (!isVeg) return false;
  }

  return true;
}

function buildEligibleListForSlot_(
  menuFromUi,
  platesAll,
  settings,
  program,
  dayIndex,
  slot,
  currentWeek,
  historyMaps
) {
  const isHip = (program === 'HIP');

  const normalizedMenu = Array.isArray(menuFromUi) ? menuFromUi.map(row => ({
    dayIndex: Number(row.dayIndex) || 1,
    dayLabel: row.dayLabel || ('Day ' + (Number(row.dayIndex) || 1)),
    slot: row.slot,
    regularPlateName: row.regularPlateName || '',
    hipPlateName: row.hipPlateName || '',
    isOff: !!row.isOff
  })) : [];

  const mealKeyForSlot = getMealKeyFromSlot_(slot);

  const usedBasesByMeal = {
    breakfast: new Set(), lunch: new Set(),
    dinner: new Set(), snack1: new Set(), snack2: new Set(), other: new Set()
  };
  const usedPlatesByMeal = {
    breakfast: new Set(), lunch: new Set(),
    dinner: new Set(), snack1: new Set(), snack2: new Set(), other: new Set()
  };
  const usedPlatesGlobal = new Set();

  normalizedMenu.forEach(row => {
    const d = row.dayIndex;
    const rowSlot = row.slot;
    if (row.isOff) return;

    if (d === dayIndex && rowSlot === slot) return;

    const plateName = isHip ? (row.hipPlateName || '') : (row.regularPlateName || '');
    if (!plateName) return;
    const plate = platesAll.find(p => p.name === plateName);
    if (!plate) return;

    const mKey = getMealKeyFromSlot_(rowSlot);
    const base = plate.base || '';

    const rawMealCfg = settings.perMeal[mKey] || {};
    const mealCfg = {
      uniqueByBaseInWeek: mKey === 'snack1' ? false : !!rawMealCfg.uniqueByBaseInWeek
    };

    if (mKey !== 'snack1') {
      if (mealCfg.uniqueByBaseInWeek) usedBasesByMeal[mKey].add(base);
      else usedPlatesByMeal[mKey].add(plateName);
      usedPlatesGlobal.add(plateName);
    }
  });

  const currentRow = normalizedMenu.find(
    r => r.dayIndex === dayIndex && r.slot === slot
  ) || null;
  const currentName = currentRow
    ? (isHip ? (currentRow.hipPlateName || '') : (currentRow.regularPlateName || ''))
    : '';

  const rawMealCfg = settings.perMeal[mealKeyForSlot] || {};
  const mealCfg = {
    cooldownWeeks: Number(rawMealCfg.cooldownWeeks) || 0,
    rotateByBase: !!rawMealCfg.rotateByBase,
    uniqueByBaseInWeek: mealKeyForSlot === 'snack1' ? false : !!rawMealCfg.uniqueByBaseInWeek
  };

  const eligible = [];

  platesAll.forEach(plate => {
    if (!plateAllowedForSlot_(plate, slot, program, settings)) return;
    if (!isPlateEligibleByCooldown_(plate, slot, settings, currentWeek, historyMaps)) return;

    const name = plate.name;
    const base = plate.base || '';

    if (mealKeyForSlot !== 'snack1') {
      if (usedPlatesGlobal.has(name) && name !== currentName) return;

      const usedBaseSet = usedBasesByMeal[mealKeyForSlot];
      const usedPlateSet = usedPlatesByMeal[mealKeyForSlot];

      if (mealCfg.uniqueByBaseInWeek) {
        if (usedBaseSet.has(base) && name !== currentName) return;
      } else {
        if (usedPlateSet.has(name) && name !== currentName) return;
      }
    }
    eligible.push(plate);
  });

  eligible.sort((a, b) => {
    const na = (a.name || '').toString();
    const nb = (b.name || '').toString();
    return na.localeCompare(nb);
  });

  return eligible;
}

function getProgramPlatesLocal(program, allPlates) {
  const isHip = (program === "HIP");
  const result = [];
  (allPlates || []).forEach((r) => {
    if (!r || !r.active) return;
    const meal = isHip ? (r.hipMeal || "") : (r.mealRegular || "");
    if (!meal) return;
    // PURE COPY to avoid circular references
    const clone = {
      name: r.name,
      base: r.base,
      family: r.family,
      protein: r.protein,
      carb: r.carb,
      mealRegular: r.mealRegular,
      hipMeal: r.hipMeal,
      vegetarian: r.vegetarian,
      lastSeen: r.lastSeen,
      occurrence: r.occurrence,
      costTier: r.costTier,
      complexity: r.complexity,
      active: r.active,
      meal: meal
    };
    result.push(clone);
  });
  return result;
}

// === GENERATION ===

function generateMenuLocal_(currentMenu, settings, allPlates) {
  const days = Number(settings.days) || 6;
  const slots = (settings.slots && settings.slots.length) ? settings.slots : DEFAULT_SLOTS;
  const currentWeek = Number(appState.currentWeek) || 0;

  // 1. Build skeleton (Safe copy)
  let menu = [];
  if (Array.isArray(currentMenu) && currentMenu.length) {
    menu = currentMenu.map(row => ({
      dayIndex: row.dayIndex,
      dayLabel: row.dayLabel,
      slot: row.slot,
      regularPlateName: row.regularPlateName || "",
      hipPlateName: row.hipPlateName || "",
      isOff: !!row.isOff
    }));
  } else {
    for (let dayIndex = 1; dayIndex <= days; dayIndex++) {
      const dayLabel = "Day " + dayIndex;
      for (let s = 0; s < slots.length; s++) {
        menu.push({ dayIndex, dayLabel, slot: slots[s], regularPlateName: "", hipPlateName: "", isOff: false });
      }
    }
  }

  // 2. Lookup Maps
  const platesREG = getProgramPlatesLocal("REG", allPlates);
  const platesHIP = getProgramPlatesLocal("HIP", allPlates);
  
  const regPlateByName = {};
  platesREG.forEach(p => regPlateByName[p.name] = p);

  // 3. Sync Existing Slots Logic
  const syncSlots = ["Breakfast", "Lunch A", "Snack1", "Snack2"];
  const regNameSet = new Set(platesREG.map(p => p.name));
  const hipNameSet = new Set(platesHIP.map(p => p.name));

  menu.forEach(row => {
    if (row.isOff) return;
    if (row.regularPlateName && !regNameSet.has(row.regularPlateName)) row.regularPlateName = "";
    if (row.hipPlateName && !hipNameSet.has(row.hipPlateName)) row.hipPlateName = "";

    if (!syncSlots.includes(row.slot)) return;
    
    // Copy REG to HIP if empty
    if (row.regularPlateName && !row.hipPlateName && hipNameSet.has(row.regularPlateName)) {
      row.hipPlateName = row.regularPlateName;
    }
    // Copy HIP to REG if empty
    else if (!row.regularPlateName && row.hipPlateName && regNameSet.has(row.hipPlateName)) {
      row.regularPlateName = row.hipPlateName;
    }
  });

  // 4. Fill Regular
  fillProgramSlots(menu, "REG", settings, platesREG, currentWeek, null);

  // 5. Fill HIP (with cascade logic from Regular)
  fillProgramSlots(menu, "HIP", settings, platesHIP, currentWeek, regPlateByName);

  return menu;
}

function fillProgramSlots(menu, program, settings, platesAll, currentWeek, regPlateByName) {
  if (!platesAll.length) return;

  const historyMaps = buildHistoryMaps_(platesAll);
  const isHip = program === "HIP";
  
  // Track usage
  const usedPlatesGlobal = new Set();
  const usedBasesByMeal = {}; 
  const usedPlatesByMeal = {};
  const lunchA_counts = { chicken: 0, beef: 0, fish: 0 };
  const limits = settings.lunchAProteinLimits || { enabled: false };

  // Initialize trackers
  ["breakfast", "lunch", "dinner", "snack1", "snack2", "other"].forEach(k => {
    usedBasesByMeal[k] = new Set();
    usedPlatesByMeal[k] = new Set();
  });

  // Pre-scan existing
  menu.forEach(row => {
    if (row.isOff) return;
    const pName = isHip ? row.hipPlateName : row.regularPlateName;
    if (!pName) return;
    
    const plate = platesAll.find(p => p.name === pName);
    if (plate) {
      usedPlatesGlobal.add(plate.name);
      
      const mealKey = getMealKeyFromSlot_(row.slot);
      const base = plate.base || "";
      const mealCfg = settings.perMeal[mealKey] || {};
      
      if (mealCfg.uniqueByBaseInWeek && mealKey !== "snack1") usedBasesByMeal[mealKey].add(base);
      else usedPlatesByMeal[mealKey].add(plate.name);

      if (row.slot === "Lunch A") {
        const cat = getProteinCategory_(plate.protein);
        if (lunchA_counts[cat] !== undefined) lunchA_counts[cat]++;
      }
    }
  });

  // Fill loop
  for (let i = 0; i < menu.length; i++) {
    const row = menu[i];
    if (row.isOff) continue;
    const existing = isHip ? row.hipPlateName : row.regularPlateName;
    if (existing) continue;

    const { slot } = row;
    const mealKey = getMealKeyFromSlot_(slot);
    const rawMealCfg = settings.perMeal[mealKey] || {};
    const mealCfg = {
      cooldownWeeks: Number(rawMealCfg.cooldownWeeks) || 0,
      rotateByBase: !!rawMealCfg.rotateByBase,
      uniqueByBaseInWeek: mealKey === "snack1" ? false : !!rawMealCfg.uniqueByBaseInWeek,
    };

    // Filter Candidates
    let candidates = platesAll.filter(p => 
      plateAllowedForSlot_(p, slot, program, settings) &&
      isPlateEligibleByCooldown_(p, slot, settings, currentWeek, historyMaps)
    );

    // Limits
    if (slot === "Lunch A" && limits.enabled) {
      candidates = candidates.filter(p => {
        const cat = getProteinCategory_(p.protein);
        if (lunchA_counts[cat] !== undefined) return lunchA_counts[cat] < limits[cat];
        return true;
      });
    }

    if (!candidates.length) continue;

    // Filter Uniqueness Global
    if (mealKey !== "snack1") {
      candidates = candidates.filter(p => !usedPlatesGlobal.has(p.name));
    }
    if (!candidates.length) continue;

    // Filter Uniqueness Meal
    const usedBaseSet = usedBasesByMeal[mealKey];
    const usedPlateSet = usedPlatesByMeal[mealKey];

    let validCandidates = candidates.filter(p => {
      const base = p.base || "";
      if (mealCfg.uniqueByBaseInWeek && mealKey !== "snack1") return !usedBaseSet.has(base);
      else return !usedPlateSet.has(p.name);
    });

    if (!validCandidates.length) continue;

    let chosen = null;

    // --- CASCADE LOGIC FOR HIP ---
    if (isHip && regPlateByName && ["Breakfast", "Lunch A", "Snack1", "Snack2"].includes(slot) && row.regularPlateName) {
      const regPlate = regPlateByName[row.regularPlateName];
      if (regPlate) {
        // 1. Exact
        const exact = validCandidates.find(p => p.name === regPlate.name);
        if (exact) chosen = exact;
        // 2. Base
        else if (regPlate.base) {
          const matches = validCandidates.filter(p => p.base === regPlate.base);
          if (matches.length) chosen = matches[Math.floor(Math.random() * matches.length)];
        }
        // 3. Family
        if (!chosen && regPlate.family) {
          const matches = validCandidates.filter(p => p.family === regPlate.family);
          if (matches.length) chosen = matches[Math.floor(Math.random() * matches.length)];
        }
        // 4. Protein
        if (!chosen && regPlate.protein) {
          const matches = validCandidates.filter(p => p.protein === regPlate.protein);
          if (matches.length) chosen = matches[Math.floor(Math.random() * matches.length)];
        }
      }
    }

    if (!chosen) {
      chosen = validCandidates[Math.floor(Math.random() * validCandidates.length)];
    }

    if (!chosen) continue;

    // Assign
    if (isHip) row.hipPlateName = chosen.name;
    else row.regularPlateName = chosen.name;

    // Update Trackers
    usedPlatesGlobal.add(chosen.name);
    const base = chosen.base || "";
    if (mealKey !== "snack1") {
      if (mealCfg.uniqueByBaseInWeek) usedBasesByMeal[mealKey].add(base);
      else usedPlatesByMeal[mealKey].add(chosen.name);
    }
    if (slot === "Lunch A") {
      const cat = getProteinCategory_(chosen.protein);
      if (lunchA_counts[cat] !== undefined) lunchA_counts[cat]++;
    }
  }
}


function initializeDerivedState() {
  if (!appState) return;
  const plates = appState.plates || [];
  appState.platesREG = getProgramPlatesLocal("REG", plates);
  appState.platesHIP = getProgramPlatesLocal("HIP", plates);
  appState.historyMapsREG = appState.platesREG.length ? buildHistoryMaps_(appState.platesREG) : null;
  appState.historyMapsHIP = appState.platesHIP.length ? buildHistoryMaps_(appState.platesHIP) : null;

  appState.plateByName = {};
  plates.forEach((p) => {
    if (p && p.name) {
      appState.plateByName[p.name] = p;
    }
  });
}


// === LOAD / SAVE STATE ===

async function saveMenu() {
  if (!appState) return;
  // Ensure menu is clean data
  const safeMenu = appState.menu.map(r => ({
    dayIndex: r.dayIndex,
    dayLabel: r.dayLabel,
    slot: r.slot,
    regularPlateName: r.regularPlateName,
    hipPlateName: r.hipPlateName,
    isOff: r.isOff
  }));
  await apiPost("savemenu", { menu: safeMenu });
}

async function loadEligibleMap() {
  // Not used in UI currently, but kept for future
  appState.eligibleMap = null; 
}

async function loadState() {
  setStatus("Loading state from Supabase...");
  const state = await apiGet("state");
  appState = state;
  initializeDerivedState();
  setStatus("Loaded.");
  renderSummary(appState);
  renderMenu();
  updateControlsUi();
}


// === BUTTON HANDLERS ===

async function handleGenerate() {
  await withButtonBusy("btn-generate", "Generating...", async () => {
    try {
      setStatus("Generating menu...");
      const currentMenu = (appState && appState.menu) || [];
      const settings = (appState && appState.settings) || {};
      const allPlates = (appState && appState.plates) || [];
      
      const newMenu = generateMenuLocal_(currentMenu, settings, allPlates);

      if (!appState) appState = {};
      appState.menu = newMenu;

      await saveMenu();

      renderMenu();
      updateControlsUi();
      setStatus("Menu generated.");
    } catch (err) {
      console.error(err);
      setStatus("Error generating menu: " + (err.message || err));
    }
  });
}

async function handleApply() {
  await withButtonBusy("btn-apply", "Applying...", async () => {
    try {
      if (!appState || !Array.isArray(appState.menu) || !appState.menu.length) {
        setStatus("No menu to apply.");
        return;
      }
      if (!confirm('Apply this menu and update plate history? You can undo once.')) {
        setStatus("Apply cancelled.");
        return;
      }

      setStatus("Applying menu...");
      const info = await apiPost("applymenu", { menu: appState.menu });
      setStatus(
        `Menu applied. Week ${info.currentWeek}, updated ${info.updatedCount} plates.`
      );
      await loadState();
    } catch (err) {
      console.error(err);
      setStatus("Error applying menu: " + (err.message || err));
    }
  });
}

async function handleClear() {
  await withButtonBusy("btn-clear", "Clearing...", async () => {
    try {
      if (!confirm("Clear this week’s menu?")) return;

      setStatus("Clearing menu...");
      const newMenu = await apiPost("clearmenu", {});
      
      if (!appState) appState = {};
      appState.menu = newMenu;
      appState.hasUndo = false; 

      renderSummary(appState);
      renderMenu();
      updateControlsUi();
      setStatus("Menu cleared.");
    } catch (err) {
      console.error(err);
      setStatus("Error clearing menu: " + (err.message || err));
    }
  });
}

async function handleUndo() {
  await withButtonBusy("btn-undo", "Undoing...", async () => {
    try {
      if (!confirm("Undo the last Apply?")) return;

      setStatus("Undoing last apply...");
      const info = await apiPost("undomenu", {});
      setStatus(
        `Undo complete. Restored ${info.restoredCount} plates.`
      );
      await loadState();
    } catch (err) {
      console.error(err);
      setStatus("Error undoing: " + (err.message || err));
    }
  });
}

async function handleSlotSelectChange(profile, dayIndex, slot, newName) {
  try {
    if (!appState) return;
    
    const di = Number(dayIndex) || 1;
    let row = appState.menu.find(r => Number(r.dayIndex) === di && r.slot === slot);

    if (!row) {
      row = {
        dayIndex: di,
        dayLabel: "Day " + di,
        slot: slot,
        regularPlateName: "",
        hipPlateName: "",
        isOff: false,
      };
      appState.menu.push(row);
    }

    if (profile === "HIP") row.hipPlateName = newName || "";
    else row.regularPlateName = newName || "";

    if (newName) {
      appState.menu.forEach(r => {
        if (Number(r.dayIndex) === di) r.isOff = false;
      });
    }

    renderMenu();
    updateControlsUi();
    setStatus("Slot updated.");
    scheduleMenuSync();
  } catch (err) {
    console.error(err);
    setStatus("Error updating slot: " + (err.message || err));
  }
}

async function handleDayOffToggle(dayIndex, isOff) {
  try {
    if (!appState) return;
    const di = Number(dayIndex);
    const off = !!isOff;

    appState.menu.forEach((r) => {
      if (Number(r.dayIndex) === di) {
        r.isOff = off;
        if (off) {
          r.regularPlateName = "";
          r.hipPlateName = "";
        }
      }
    });

    renderMenu();
    updateControlsUi();
    setStatus(off ? "Day marked as off." : "Day re-enabled.");
    scheduleMenuSync();
  } catch (err) {
    console.error(err);
    setStatus("Error updating day-off state: " + (err.message || err));
  }
}

// === EXPORT HANDLERS ===

function prepareExportDataLocal(program) {
  if (!appState || !Array.isArray(appState.menu)) return null;
  const settings = appState.settings || {};
  const days = Number(settings.days) || 6;
  const slots = settings.slots || DEFAULT_SLOTS;
  
  const menuByDay = {};
  const offDaysSet = {};
  
  appState.menu.forEach((row) => {
    const d = Number(row.dayIndex) || 0;
    if (row.isOff) { offDaysSet[d] = true; return; }
    const plateName = program === "HIP" ? row.hipPlateName : row.regularPlateName;
    if (!plateName) return;
    if (!menuByDay[d]) menuByDay[d] = [];
    menuByDay[d].push({ slot: row.slot, plateName });
  });

  const offDays = Object.keys(offDaysSet).map((n) => Number(n));
  const menuNumber = appState.currentWeek || 0; 
  
  return {
    title: "MENU " + menuNumber,
    subtitle: program === "HIP" ? "High in protein" : "",
    program: program,
    days,
    slots,
    menuByDay,
    offDays,
    backgroundUrl: "/menu-bg.jpg",
  };
}

async function handleExportReg() {
  await withButtonBusy("btn-export-reg", "Exporting...", async () => {
    const data = prepareExportDataLocal("REG");
    renderAndDownloadJpgFromExportData(data);
  });
}

async function handleExportHip() {
  await withButtonBusy("btn-export-hip", "Exporting...", async () => {
    const data = prepareExportDataLocal("HIP");
    renderAndDownloadJpgFromExportData(data);
  });
}

// === EXPORT RENDERER ===

function renderAndDownloadJpgFromExportData(data) {
  const container = document.getElementById("exportCanvasContainer");
  if (!container) return;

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
    bg.style.position = "absolute";
    bg.style.top = "0";
    bg.style.left = "0";
    bg.style.width = "100%";
    bg.style.height = "100%";
    bg.style.objectFit = "cover";
    bg.style.zIndex = "0";
    
    const doCapture = () => {
      html2canvas(page, { backgroundColor: "#ffffff", scale: 2, useCORS: true })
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
      });
    };

    bg.onload = doCapture;
    bg.onerror = doCapture;
    bg.src = data.backgroundUrl;
    page.appendChild(bg);
  } else {
    // Logic without background (fallback)
    // ... same html2canvas call ...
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
    let breakfast = "", lunchA = "", lunchB = "", dinner = "", snack1 = "", snack2 = "";

    mealsForDay.forEach((item) => {
      if (item.slot === "Breakfast") breakfast = item.plateName;
      else if (item.slot === "Lunch A") lunchA = item.plateName;
      else if (item.slot === "Lunch B") lunchB = item.plateName;
      else if (item.slot === "Dinner") dinner = item.plateName;
      else if (item.slot.includes("Snack1")) snack1 = item.plateName;
      else if (item.slot.includes("Snack2")) snack2 = item.plateName;
    });

    let lunchText = lunchA;
    if (lunchA && lunchB) lunchText = lunchA + " or " + lunchB;
    else if (lunchB) lunchText = lunchB;

    const isExplicitOff = Array.isArray(data.offDays) && data.offDays.indexOf(dayNumber) !== -1;
    const isDayOff = isExplicitOff || (!breakfast && !lunchText && !dinner && !snack1 && !snack2);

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

      const addLine = (label, text) => {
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
      };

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
  for (let d = 1; d <= topRowCount; d++) topRow.appendChild(createDayCard(d));

  if (bottomRowCount > 0) {
    const bottomRow = document.createElement("div");
    bottomRow.style.display = "flex";
    bottomRow.style.justifyContent = bottomRowCount === 2 ? "center" : "space-between";
    if (bottomRowCount === 2) bottomRow.style.columnGap = "140px";
    daysGrid.appendChild(bottomRow);
    for (let d2 = topRowCount + 1; d2 <= totalDays; d2++) bottomRow.appendChild(createDayCard(d2));
  }
}

// === BOOT ===

async function boot() {
  try {
    wireControls();
    setupPlatePickerOverlay();
    await loadState();
  } catch (err) {
    console.error(err);
    setStatus("Error: " + (err.message || err));
  }
}

document.addEventListener("DOMContentLoaded", () => {
  setupMobileInputTweaks();
  boot();
});