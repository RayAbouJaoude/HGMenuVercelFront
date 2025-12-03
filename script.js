const DEFAULT_SLOTS = ["Breakfast", "Lunch A", "Lunch B", "Dinner", "Snack1", "Snack2"];

// Global app state
let appState = null;
let controlsWired = false;

// Debounced menu sync state
let menuSyncTimeoutId = null;
let menuSyncInProgress = false;

// Global plate picker state
let platePickerState = null;

function setupMobileInputTweaks() {
  if (window._mobileInputTweaksInitialized) return;
  window._mobileInputTweaksInitialized = true;

  // 1) Scroll focused input into view on small screens
  document.addEventListener("focusin", (event) => {
    const el = event.target;
    if (
      !(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)
    ) {
      return;
    }

    // Only do this on mobile-ish widths
    if (window.innerWidth >= 768) return;

    // Give the keyboard a moment to appear, then scroll
    setTimeout(() => {
      try {
        el.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      } catch (e) {
        // ignore if browser doesn't support options
        el.scrollIntoView();
      }
    }, 250);
  });

  // 2) Reduce aggressive autofill / password / payment suggestions
  const tweakAttrs = (el) => {
    if (!el) return;
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement))
      return;

    // Generic "this is just plain text" hints
    el.setAttribute("autocomplete", "off");
    el.setAttribute("autocorrect", "off");
    el.setAttribute("autocapitalize", "none");
    el.setAttribute("spellcheck", "false");

    // iOS/Android keyboard hint
    if (!el.type || el.type === "text" || el.type === "search") {
      el.setAttribute("inputmode", "text");
    }
  };

  // Apply to existing fields
  document
    .querySelectorAll("input, textarea")
    .forEach((node) => tweakAttrs(node));

  // Apply to any fields created later (plate editor, dialogs, etc.)
  const observer = new MutationObserver((mutations) => {
    mutations.forEach((m) => {
      m.addedNodes.forEach((node) => {
        if (!(node instanceof HTMLElement)) return;

        if (node.matches && (node.matches("input") || node.matches("textarea"))) {
          tweakAttrs(node);
        }

        node
          .querySelectorAll &&
          node.querySelectorAll("input, textarea").forEach(tweakAttrs);
      });
    });
  });

  observer.observe(document.body, { childList: true, subtree: true });
}


function withButtonBusy(buttonId, busyLabel, fn) {
  return (async () => {
    const btn = document.getElementById(buttonId);
    let originalText = null;
    let originalDisabled = null;

    if (btn) {
      originalText = btn.textContent;
      originalDisabled = btn.disabled;
      btn.disabled = true;
      if (busyLabel) btn.textContent = busyLabel;
    }

    try {
      return await fn();
    } finally {
      if (btn) {
        btn.disabled = originalDisabled ?? false;
        if (originalText != null) btn.textContent = originalText;
      }
    }
  })();
}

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

function generateMenuLocally() {
  if (!appState) {
    return [];
  }

  const settings = appState.settings || {};
  const days = Number(settings.days) || 6;
  const slots =
    (Array.isArray(settings.slots) && settings.slots.length)
      ? settings.slots
      : getSlotsOrder();

  const currentWeek = Number(appState.currentWeek) || 0;
  const allPlates = appState.plates || [];

  // Ensure derived plate sets and history maps are available
  initializeDerivedState();

  const platesREG =
    appState.platesREG || getProgramPlatesLocal("REG", allPlates);
  const platesHIP =
    appState.platesHIP || getProgramPlatesLocal("HIP", allPlates);

  const historyMapsREG =
    appState.historyMapsREG ||
    (platesREG.length ? buildHistoryMaps_(platesREG) : null);
  const historyMapsHIP =
    appState.historyMapsHIP ||
    (platesHIP.length ? buildHistoryMaps_(platesHIP) : null);

  const existingMenu = Array.isArray(appState.menu) ? appState.menu : [];

  function isDayOff(dayIndex) {
    const di = Number(dayIndex) || 1;
    return existingMenu.some((r) => Number(r.dayIndex) === di && r.isOff);
  }

  // Build a fresh menu skeleton, preserving which days are off
  const workingMenu = [];
  for (let di = 1; di <= days; di++) {
    const off = isDayOff(di);
    slots.forEach((slotName) => {
      workingMenu.push({
        dayIndex: di,
        dayLabel: "Day " + di,
        slot: slotName,
        regularPlateName: "",
        hipPlateName: "",
        isOff: off,
      });
    });
  }

  // Temporarily point appState.menu to this working menu so eligibility
  // logic sees already-picked plates as we fill it.
  const originalMenu = appState.menu;
  appState.menu = workingMenu;

  try {
    for (const row of workingMenu) {
      if (!row || row.isOff) continue;

      const di = Number(row.dayIndex) || 1;
      const slotName = row.slot;

      // REG profile
      if (!row.regularPlateName) {
        const regEligible = buildEligibleListForSlot_(
          workingMenu,
          platesREG,
          settings,
          "REG",
          di,
          slotName,
          currentWeek,
          historyMapsREG
        );
        if (Array.isArray(regEligible) && regEligible.length) {
          const idx = Math.floor(Math.random() * regEligible.length);
          row.regularPlateName = regEligible[idx].name;
        }
      }

      // HIP profile
      if (!row.hipPlateName) {
        const hipEligible = buildEligibleListForSlot_(
          workingMenu,
          platesHIP,
          settings,
          "HIP",
          di,
          slotName,
          currentWeek,
          historyMapsHIP
        );
        if (Array.isArray(hipEligible) && hipEligible.length) {
          const idx = Math.floor(Math.random() * hipEligible.length);
          row.hipPlateName = hipEligible[idx].name;
        }
      }
    }

    return workingMenu;
  } finally {
    appState.menu = originalMenu;
  }
}

function autoFillSnack1Blanks(menu) {
  if (!Array.isArray(menu) || !appState) return menu;

  // Work against a reference menu array (typically the one we just got from backend generate).
  const updated = menu;

  // Temporarily switch appState.menu so eligibility logic sees this new menu.
  const originalMenu = appState.menu;
  appState.menu = updated;

  try {
    updated.forEach((row) => {
      if (!row || row.isOff) return;

      const slot = (row.slot || "").toString();
      const slotLower = slot.toLowerCase();
      if (!slotLower.includes("snack1")) return;

      const dayIndex = Number(row.dayIndex) || 1;

      // Fill REG if blank
      if (!row.regularPlateName) {
        const regOptions = getEligibleOptions("REG", dayIndex, slot) || [];
        if (regOptions.length > 0 && regOptions[0] && regOptions[0].name) {
          row.regularPlateName = regOptions[0].name;
        }
      }

      // Fill HIP if blank
      if (!row.hipPlateName) {
        const hipOptions = getEligibleOptions("HIP", dayIndex, slot) || [];
        if (hipOptions.length > 0 && hipOptions[0] && hipOptions[0].name) {
          row.hipPlateName = hipOptions[0].name;
        }
      }
    });
  } finally {
    // Restore whatever menu the app state had before.
    appState.menu = originalMenu;
  }

  return updated;
}




// === PLATE PICKER (overlay with search) ===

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

  // Filter options by search query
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

  // Update meta info (counts + current selection)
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

  // "Empty" option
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

// Build a clickable control that opens the picker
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

function buildDayCard(dayNumber, rows) {
  const card = document.createElement("article");
  card.className = "day-card";

  const header = document.createElement("div");
  header.className = "day-header";

  const title = document.createElement("div");
  title.className = "day-title";
  title.textContent = `Day ${dayNumber}`;
  header.appendChild(title);

  // Day-off toggle
  const offWrapper = document.createElement("label");
  offWrapper.style.display = "flex";
  offWrapper.style.alignItems = "center";
  offWrapper.style.gap = "4px";
  offWrapper.style.fontSize = "0.7rem";

  const offInput = document.createElement("input");
  offInput.type = "checkbox";

  const dayIsOff = rows.some((r) => r.isOff);
  offInput.checked = dayIsOff;

offInput.addEventListener("change", (e) => {
  const checked = e.target.checked;
  // Only confirm when turning the day OFF
  if (checked) {
    const ok = confirm(
      "Mark this whole day as off? This will clear all plates for this day."
    );
    if (!ok) {
      // User cancelled: revert the checkbox UI and do nothing
      e.target.checked = false;
      return;
    }
  }
  handleDayOffToggle(dayNumber, checked);
});

  const offText = document.createElement("span");
  offText.textContent = "Day off";

  offWrapper.appendChild(offInput);
  offWrapper.appendChild(offText);
  header.appendChild(offWrapper);

  card.appendChild(header);

  const slotsOrder = getSlotsOrder();

  const table = document.createElement("table");
  table.style.width = "100%";
  table.style.borderCollapse = "collapse";
  table.style.marginTop = "6px";
  table.style.fontSize = "0.75rem";

  const thead = document.createElement("thead");
  const headRow = document.createElement("tr");

  const thSlot = document.createElement("th");
  thSlot.textContent = "Slot";
  thSlot.style.textAlign = "left";
  thSlot.style.padding = "2px 4px";
  headRow.appendChild(thSlot);

  const thReg = document.createElement("th");
  thReg.textContent = "Regular";
  thReg.style.textAlign = "left";
  thReg.style.padding = "2px 4px";
  headRow.appendChild(thReg);

  const thHip = document.createElement("th");
  thHip.textContent = "High protein";
  thHip.style.textAlign = "left";
  thHip.style.padding = "2px 4px";
  headRow.appendChild(thHip);

  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = document.createElement("tbody");

  slotsOrder.forEach((slotName) => {
    const rowObj = (rows || []).find((r) => r.slot === slotName) || {
      dayIndex: dayNumber,
      dayLabel: "Day " + dayNumber,
      slot: slotName,
      regularPlateName: "",
      hipPlateName: "",
      isOff: dayIsOff,
    };

    const tr = document.createElement("tr");

    const tdSlot = document.createElement("td");
    tdSlot.textContent = slotName;
    tdSlot.style.padding = "2px 4px";
    tdSlot.style.whiteSpace = "nowrap";
    tr.appendChild(tdSlot);

    const tdReg = document.createElement("td");
    tdReg.style.padding = "2px 4px";
    const regInput = buildPlateControl(
      "REG",
      rowObj,
      dayNumber,
      slotName,
      dayIsOff
    );
    tdReg.appendChild(regInput);
    tr.appendChild(tdReg);

    const tdHip = document.createElement("td");
    tdHip.style.padding = "2px 4px";
    const hipInput = buildPlateControl(
      "HIP",
      rowObj,
      dayNumber,
      slotName,
      dayIsOff
    );
    tdHip.appendChild(hipInput);
    tr.appendChild(tdHip);

    tbody.appendChild(tr);
  });

  table.appendChild(tbody);
  card.appendChild(table);

  return card;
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
    const card = buildDayCard(day, rows);
    container.appendChild(card);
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

// === LOCAL ELIGIBLE MAP LOGIC (ported from backend) ===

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

function buildHistoryMaps_(plates) {
  const plateLastSeen = {};
  const baseLastSeenByMeal = {};   // kept for backward compatibility if needed
  const baseLastSeenGlobal = {};   // NEW – per base across all meals in this program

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

    const mealKeys = getMealKeysFromMealStringMulti_(p.meal);
    mealKeys.forEach(mealKey => {
      if (!baseLastSeenByMeal[mealKey]) baseLastSeenByMeal[mealKey] = {};
      const mMap = baseLastSeenByMeal[mealKey];
      if (!mMap[base] || lastSeenNum > mMap[base]) {
        mMap[base] = lastSeenNum;
      }
    });
  });

  return { plateLastSeen, baseLastSeenByMeal, baseLastSeenGlobal };
}

function isPlateEligibleByCooldown_(plate, slot, settings, currentWeek, historyMaps) {
  // Snack1 stays "free"
  const slotMealKey = getMealKeyFromSlot_(slot);
  if (slotMealKey === 'snack1') return true;

  const { plateLastSeen, baseLastSeenGlobal } = historyMaps;

  // Figure out which meals this plate participates in (for this program)
  const mealKeys = getMealKeysFromMealStringMulti_(plate.meal || '');

  let cooldown = 0;
  let rotateByBase = false;

  mealKeys.forEach(mKey => {
    if (mKey === 'snack1') return; // don't let Snack1 settings affect rotation
    const cfg = settings.perMeal[mKey] || {};
    const cd = Number(cfg.cooldownWeeks) || 0;
    if (cd > cooldown) {
      cooldown = cd;
      rotateByBase = !!cfg.rotateByBase;
    } else if (cd === cooldown && cd > 0) {
      // if equal cooldown, OR the rotateByBase flag for safety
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

    if (d === dayIndex && rowSlot === slot) {
      // don't count this cell as "already used" when computing its own options
      return;
    }

    const plateName = isHip ? (row.hipPlateName || '') : (row.regularPlateName || '');
    if (!plateName) return;
    const plateByName = appState && appState.plateByName ? appState.plateByName : null;
    const plate = plateByName ? plateByName[plateName] : platesAll.find(p => p.name === plateName);
    if (!plate) return;

    const mKey = getMealKeyFromSlot_(rowSlot);
    const base = plate.base || '';

    const rawMealCfg = settings.perMeal[mKey] || {};
    const mealCfg = {
      cooldownWeeks: Number(rawMealCfg.cooldownWeeks) || 0,
      rotateByBase: !!rawMealCfg.rotateByBase,
      uniqueByBaseInWeek: mKey === 'snack1' ? false : !!rawMealCfg.uniqueByBaseInWeek
    };

    if (mKey !== 'snack1') {
      if (mealCfg.uniqueByBaseInWeek) {
        usedBasesByMeal[mKey].add(base);
      } else {
        usedPlatesByMeal[mKey].add(plateName);
      }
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

  return eligible.map(p => ({
    name: p.name,
    base: p.base || '',
    family: p.family || '',
    protein: p.protein || '',
    vegetarian: !!p.vegetarian
  }));
}


function getProgramPlatesLocal(program, allPlates) {
  const isHip = (program === "HIP");
  const result = [];
  (allPlates || []).forEach((r) => {
    if (!r || !r.active) return;
    const meal = isHip ? (r.hipMeal || "") : (r.mealRegular || "");
    if (!meal) return;
    const clone = Object.assign({}, r);
    clone.meal = meal;
    result.push(clone);
  });
  return result;
}



function initializeDerivedState() {
  if (!appState) return;
  const plates = appState.plates || [];
  appState.platesREG = getProgramPlatesLocal("REG", plates);
  appState.platesHIP = getProgramPlatesLocal("HIP", plates);
  appState.historyMapsREG = appState.platesREG.length ? buildHistoryMaps_(appState.platesREG) : null;
  appState.historyMapsHIP = appState.platesHIP.length ? buildHistoryMaps_(appState.platesHIP) : null;

  // NEW: quick lookup map
  appState.plateByName = {};
  plates.forEach((p) => {
    if (p && p.name) {
      appState.plateByName[p.name] = p;
    }
  });
}


// === LOAD / SAVE STATE + ELIGIBLE MAP ===

async function saveMenu() {
  if (!appState) return;
  await apiPost("savemenu", { menu: appState.menu || [] });
}

async function loadEligibleMap() {
  if (!appState || !Array.isArray(appState.menu)) {
    if (appState) appState.eligibleMap = null;
    return;
  }
  const menu = appState.menu || [];
  if (!menu.length) {
    appState.eligibleMap = null;
    return;
  }

  // Compute a full eligible map locally (no backend call).
  const days = Number(appState.settings && appState.settings.days) || 6;
  const slots = (appState.settings && Array.isArray(appState.settings.slots) && appState.settings.slots.length)
    ? appState.settings.slots
    : getSlotsOrder();

  const eligibleMap = { REG: {}, HIP: {} };
  const currentWeek = Number(appState.currentWeek) || 0;

  const platesREG = appState.platesREG || getProgramPlatesLocal("REG", appState.plates || []);
  const platesHIP = appState.platesHIP || getProgramPlatesLocal("HIP", appState.plates || []);
  const historyMapsREG = appState.historyMapsREG || (platesREG.length ? buildHistoryMaps_(platesREG) : null);
  const historyMapsHIP = appState.historyMapsHIP || (platesHIP.length ? buildHistoryMaps_(platesHIP) : null);

  ["REG", "HIP"].forEach((program) => {
    const platesAll = program === "REG" ? platesREG : platesHIP;
    const historyMaps = program === "REG" ? historyMapsREG : historyMapsHIP;
    eligibleMap[program] = {};
    for (let dayIndex = 1; dayIndex <= days; dayIndex++) {
      const dayKey = String(dayIndex);
      eligibleMap[program][dayKey] = {};
      for (let i = 0; i < slots.length; i++) {
        const slot = slots[i];
        const list = buildEligibleListForSlot_(
          menu,
          platesAll,
          appState.settings,
          program,
          dayIndex,
          slot,
          currentWeek,
          historyMaps
        );
        eligibleMap[program][dayKey][slot] = list;
      }
    }
  });

  appState.eligibleMap = eligibleMap;
}


async function loadState() {
  setStatus("Loading state from Google Sheets...");
  const state = await apiGet("state");
  appState = state;

  // Precompute derived data used for eligibility checks.
  initializeDerivedState();

  // Optionally compute a full eligible map once (not strictly required for per-slot).
  await loadEligibleMap();

  setStatus("Loaded from backend.");
  renderSummary(appState);
  renderMenu();
  updateControlsUi();
}


// === BUTTON HANDLERS ===

async function handleGenerate() {
  await withButtonBusy("btn-generate", "Generating...", async () => {
    try {
      if (!appState) {
        setStatus("State not loaded yet.");
        return;
      }

      setStatus("Generating menu (local rules)...");

      // 1) Build a new menu locally using eligibility rules
      let newMenu = generateMenuLocally();

      // 2) Auto-fill blank Snack1 slots (REG/HIP)
      newMenu = autoFillSnack1Blanks(newMenu);

      // 3) Update in-memory state
      appState.menu = newMenu;

      // 4) Immediately update the UI, regardless of backend save result
      renderMenu();
      updateControlsUi();

      // 5) Try to save + refresh eligible map.
      //    If this fails, show a *saving* error but keep the generated menu on screen.
      try {
        await saveMenu();
        await loadEligibleMap();
        setStatus("Menu generated.");
      } catch (saveErr) {
        console.error(saveErr);
        setStatus(
          "Menu generated, but saving to backend failed: " +
            (saveErr.message || saveErr)
        );
      }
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
      // confirmation added in section 4 below
      if (!confirm('Apply this menu and update plate history in the Sheet? You can undo once.')) {
        setStatus("Apply cancelled.");
        return;
      }

      setStatus("Applying menu (updating history in Sheet)...");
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
      if (!appState || !Array.isArray(appState.menu) || !appState.menu.length) {
        setStatus("No menu to clear.");
        return;
      }

      if (!confirm("Clear this week’s menu? This will not affect history or the plate bank.")) {
        setStatus("Clear cancelled.");
        return;
      }

      setStatus("Clearing menu...");
      await apiPost("clearmenu", {});
      await loadState();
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
      if (!appState || !appState.hasUndo) {
        setStatus("Nothing to undo.");
        return;
      }

      if (!confirm("Undo the last Apply and restore previous plate history?")) {
        setStatus("Undo cancelled.");
        return;
      }

      setStatus("Undoing last apply...");
      const info = await apiPost("undomenu", {});
      setStatus(
        `Undo complete. Restored ${info.restoredCount} plates. Current week: ${info.currentWeek}.`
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
    if (!appState) {
      setStatus("State not loaded yet.");
      return;
    }
    if (!Array.isArray(appState.menu)) {
      appState.menu = [];
    }

    const di = Number(dayIndex) || 1;
    const slotName = slot;

    let row =
      appState.menu.find(
        (r) => Number(r.dayIndex) === di && r.slot === slotName
      ) || null;

    if (!row) {
      row = {
        dayIndex: di,
        dayLabel: "Day " + di,
        slot: slotName,
        regularPlateName: "",
        hipPlateName: "",
        isOff: false,
      };
      appState.menu.push(row);
    }

    if (profile === "HIP") {
      row.hipPlateName = newName || "";
    } else {
      row.regularPlateName = newName || "";
    }

    if (newName) {
      appState.menu.forEach((r) => {
        if (Number(r.dayIndex) === di) {
          r.isOff = false;
        }
      });
    }

    // Optimistic UI update, backend sync is debounced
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
    if (!appState || !Array.isArray(appState.menu)) return;

    const di = Number(dayIndex) || 1;
    const off = !!isOff;

    appState.menu.forEach((r) => {
      if (Number(r.dayIndex) === di) {
        r.isOff = off;
        if (off) {
          // When marking a day off, clear its slots so the view updates immediately
          r.regularPlateName = "";
          r.hipPlateName = "";
        }
      }
    });

    // Optimistic UI update, then debounced backend sync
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

async function handleExportReg() {
  await withButtonBusy("btn-export-reg", "Exporting...", async () => {
    try {
      if (!appState || !Array.isArray(appState.menu) || !appState.menu.length) {
        setStatus("No menu to export.");
        return;
      }
      setStatus("Exporting Regular JPG...");
      const data = await apiPost("exportmenujpgdata", {
        menu: appState.menu,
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
  });
}

async function handleExportHip() {
  await withButtonBusy("btn-export-hip", "Exporting...", async () => {
    try {
      if (!appState || !Array.isArray(appState.menu) || !appState.menu.length) {
        setStatus("No menu to export.");
        return;
      }
      setStatus("Exporting HIP JPG...");
      const data = await apiPost("exportmenujpgdata", {
        menu: appState.menu,
        title: "",
        subtitle: "",
        program: "HIP",
      });
      renderAndDownloadJpgFromExportData(data);
      setStatus("HIP JPG ready for download.");
    } catch (err) {
      console.error(err);
      setStatus("Error exporting HIP JPG: " + (err.message || err));
    }
  });
}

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

  html2canvas(page, {
    backgroundColor: null,
    scale: 2,
  })
    .then((canvas) => {
      canvas.toBlob(
        (blob) => {
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");

          const baseTitle = data.title || "Menu";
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
