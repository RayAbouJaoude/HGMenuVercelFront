// bank.js
// Plate bank page: list + filters + active/inactive toggle + add/edit + dynamic datalists + week filtering + CLONE + ALPHABETICAL SORT

import { apiGet, apiPost } from './api.js';
import { setStatus, debounce, setupMobileInputTweaks } from './utils.js';

let bankState = {
  plates: [],
  currentWeek: 0,
};
let bankControlsWired = false;

// The strict order for saving meal checkboxes
const MEAL_ORDER = ["Breakfast", "Lunch", "Dinner", "Snack1", "Snack2"];

// Filter state
const bankFilters = {
  name: "",
  base: "",
  family: "", 
  protein: "",
  carb: "",
  veg: "all", // "all" | "veg" | "nonveg"
  showInactive: false,
  mealType: "", // "" | "breakfast" | "lunch" | "dinner" | "snack"
  weekMin: "", 
  weekMax: "", 
  neverPlanned: false
};

// === HELPER: DYNAMIC OPTIONS ===
function getUniqueOptions(plates, property) {
  const values = new Set();
  (plates || []).forEach(p => {
    if (p[property]) {
      values.add(String(p[property]).trim()); 
    }
  });
  return Array.from(values).sort();
}

// === BOOT ===

async function loadBankState() {
  setStatus("Loading plate bank...");
  try {
    const state = await apiGet("state");
    bankState = state || { plates: [], currentWeek: 0 };
    renderBankSummary();
    renderBankList();
    setStatus("Plate bank loaded.");
  } catch (err) {
    console.error(err);
    setStatus("Error loading plate bank: " + (err.message || err));
  }
}

function bootBank() {
  if (!bankControlsWired) {
    wireBankControls();
  }
  loadBankState();
}

function wireBankControls() {
  bankControlsWired = true;

  const nameInput = document.getElementById("bank-filter-name");
  const baseInput = document.getElementById("bank-filter-base");
  const familyInput = document.getElementById("bank-filter-family");
  const proteinInput = document.getElementById("bank-filter-protein");
  const carbInput = document.getElementById("bank-filter-carb");
  const vegSelect = document.getElementById("bank-filter-veg");
  const showInactiveCheckbox = document.getElementById("bank-show-inactive");
  const mealSelect = document.getElementById("bank-filter-meal");
  const addBtn = document.getElementById("bank-add-plate");

  // Week Filters
  const weekMinInput = document.getElementById("bank-filter-week-min");
  const weekMaxInput = document.getElementById("bank-filter-week-max");
  const neverPlannedCheckbox = document.getElementById("bank-filter-never-planned");

  // Debounced Render function
  const debouncedRender = debounce(() => renderBankList(), 300);

  if (nameInput) {
    nameInput.addEventListener("input", (e) => {
      bankFilters.name = (e.target.value || "").trim();
      debouncedRender();
    });
  }

  if (baseInput) {
    baseInput.addEventListener("input", (e) => {
      bankFilters.base = (e.target.value || "").trim();
      debouncedRender();
    });
  }

  if (familyInput) {
    familyInput.addEventListener("input", (e) => {
      bankFilters.family = (e.target.value || "").trim();
      debouncedRender();
    });
  }

  if (proteinInput) {
    proteinInput.addEventListener("input", (e) => {
      bankFilters.protein = (e.target.value || "").trim();
      debouncedRender();
    });
  }

  if (carbInput) {
    carbInput.addEventListener("input", (e) => {
      bankFilters.carb = (e.target.value || "").trim();
      debouncedRender();
    });
  }

  if (vegSelect) {
    vegSelect.addEventListener("change", (e) => {
      bankFilters.veg = e.target.value || "all";
      renderBankList(); 
    });
  }

  if (showInactiveCheckbox) {
    showInactiveCheckbox.addEventListener("change", (e) => {
      bankFilters.showInactive = !!e.target.checked;
      renderBankList();
    });
  }

  if (mealSelect) {
    mealSelect.addEventListener("change", (e) => {
      bankFilters.mealType = e.target.value || "";
      renderBankList();
    });
  }

  if (weekMinInput) {
    weekMinInput.addEventListener("input", (e) => {
      bankFilters.weekMin = e.target.value;
      debouncedRender();
    });
  }
  if (weekMaxInput) {
    weekMaxInput.addEventListener("input", (e) => {
      bankFilters.weekMax = e.target.value;
      debouncedRender();
    });
  }
  if (neverPlannedCheckbox) {
    neverPlannedCheckbox.addEventListener("change", (e) => {
      bankFilters.neverPlanned = !!e.target.checked;
      renderBankList();
    });
  }

  if (addBtn) {
    addBtn.addEventListener("click", () => openPlateEditor("add", null));
  }
}

// === SUMMARY ===

function renderBankSummary() {
  const el = document.getElementById("bank-summary");
  if (!el) return;

  const plates = (bankState && bankState.plates) || [];
  const total = plates.length;
  const activeCount = plates.filter((p) => p.active).length;
  const inactiveCount = total - activeCount;
  const week = bankState.currentWeek || 0;

  el.innerHTML = `
    <span><span id="bank-count-total">${total}</span> plates</span>
    <span><span id="bank-count-active">${activeCount}</span> active</span>
    <span><span id="bank-count-inactive">${inactiveCount}</span> inactive</span>
    <span>Current week: <span id="bank-week">${week}</span></span>
  `;
}

// === FILTERING ===

function applyBankFilters(plates) {
  let filtered = Array.isArray(plates) ? plates.slice() : [];

  // Active / inactive
  if (!bankFilters.showInactive) {
    filtered = filtered.filter((p) => p.active);
  }

  // Vegetarian filter
  if (bankFilters.veg === "veg") {
    filtered = filtered.filter((p) => p.vegetarian);
  } else if (bankFilters.veg === "nonveg") {
    filtered = filtered.filter((p) => !p.vegetarian);
  }

  // Meal type filter
  if (bankFilters.mealType) {
    const token = bankFilters.mealType.toLowerCase();
    filtered = filtered.filter((p) => {
      const reg = (p.mealRegular || "").toLowerCase();
      const hip = (p.hipMeal || "").toLowerCase();
      return reg.includes(token) || hip.includes(token);
    });
  }

  // Week / History Filtering
  if (bankFilters.neverPlanned) {
    filtered = filtered.filter(p => !p.lastSeen || Number(p.lastSeen) === 0);
  } else {
    if (bankFilters.weekMin !== "" || bankFilters.weekMax !== "") {
      const min = bankFilters.weekMin ? Number(bankFilters.weekMin) : -1;
      const max = bankFilters.weekMax ? Number(bankFilters.weekMax) : 999999;
      filtered = filtered.filter(p => {
        const w = Number(p.lastSeen) || 0;
        return w >= min && w <= max;
      });
    }
  }

  /**
   * Smart Text Matcher
   * If needle is quoted (e.g. "Potato"), perform EXACT WORD MATCH.
   */
  const matchText = (value, needle) => {
    if (!needle) return true;
    if (!value) return false;
    const v = String(value).toLowerCase();
    let n = needle.toLowerCase();
    
    // Check for quotes for exact word match
    if ((n.startsWith('"') && n.endsWith('"')) || (n.startsWith("'") && n.endsWith("'"))) {
      n = n.slice(1, -1).trim(); // Remove quotes
      if (!n) return true;
      const escaped = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`\\b${escaped}\\b`, 'i');
      return regex.test(v);
    }

    // Default: partial substring match
    return v.includes(n);
  };

  // Field-specific text filters
  filtered = filtered.filter((p) => {
    return (
      matchText(p.name, bankFilters.name) &&
      matchText(p.base, bankFilters.base) &&
      matchText(p.family, bankFilters.family) &&
      matchText(p.protein, bankFilters.protein) &&
      matchText(p.carb, bankFilters.carb)
    );
  });

  return filtered;
}

// === RENDER LIST ===

function renderBankList() {
  const container = document.getElementById("bank-list");
  const template = document.getElementById("bank-item-template");
  if (!container || !template) return;

  const plates = (bankState && bankState.plates) || [];
  let filtered = applyBankFilters(plates);

  // ALPHABETICAL SORT
  filtered.sort((a, b) => {
    const nameA = (a.name || "").toLowerCase();
    const nameB = (b.name || "").toLowerCase();
    if (nameA < nameB) return -1;
    if (nameA > nameB) return 1;
    return 0;
  });

  container.innerHTML = "";

  if (!filtered.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "No plates match your filters.";
    container.appendChild(empty);
    return;
  }

  filtered.forEach((plate) => {
    const clone = template.content.cloneNode(true);
    const item = clone.querySelector(".bank-item");

    if (!plate.active) {
      item.classList.add("bank-item-inactive");
    }

    clone.querySelector(".bank-item-name").textContent = plate.name || "(unnamed)";
    clone.querySelector(".bank-item-pill").textContent = plate.active ? "Active" : "Inactive";

    const tagsContainer = clone.querySelector(".bank-item-tags");
    const addTag = (text, isVeg = false) => {
      const tag = document.createElement("span");
      tag.className = "bank-tag";
      if (isVeg) tag.classList.add("bank-tag-veg");
      tag.textContent = text;
      tagsContainer.appendChild(tag);
    };

    if (plate.vegetarian) addTag("Vegetarian", true);
    if (plate.mealRegular) addTag("REG: " + plate.mealRegular);
    if (plate.hipMeal) addTag("HIP: " + plate.hipMeal);
    if (plate.costTier) addTag("Cost: " + plate.costTier);
    if (plate.complexity) addTag("Complex: " + plate.complexity);

    if (!tagsContainer.hasChildNodes()) {
      tagsContainer.style.display = 'none'; 
    }

    const body = clone.querySelector(".bank-item-body");
    body.querySelector(".meta-base strong").textContent = plate.base || "-";
    body.querySelector(".meta-family strong").textContent = plate.family || "-";
    body.querySelector(".meta-protein strong").textContent = plate.protein || "-";
    body.querySelector(".meta-carb strong").textContent = plate.carb || "-";
    
    const lastSeen = Number(plate.lastSeen || 0);
    const occ = Number(plate.occurrence || 0);
    body.querySelector(".meta-lastseen strong").textContent = lastSeen > 0 ? lastSeen : "Never";
    body.querySelector(".meta-occ strong").textContent = occ;

    // Actions
    const btnToggle = clone.querySelector(".btn-toggle");
    btnToggle.textContent = plate.active ? "Deactivate" : "Activate";
    btnToggle.addEventListener("click", () => handleToggleActive(plate));

    // Clone Action
    const btnClone = clone.querySelector(".btn-clone");
    btnClone.addEventListener("click", () => openPlateEditor("add", plate));

    const btnEdit = clone.querySelector(".btn-edit");
    btnEdit.addEventListener("click", () => openPlateEditor("edit", plate));

    container.appendChild(clone);
  });
}

// === TOGGLE ACTIVE ===

async function handleToggleActive(plate) {
  if (!plate || !plate.name) return;
  const targetActive = !plate.active;
  const verb = targetActive ? "activate" : "deactivate";

  const ok = window.confirm(`Are you sure you want to ${verb} "${plate.name}"?`);
  if (!ok) return;

  try {
    setStatus((targetActive ? "Activating" : "Deactivating") + " plate...");
    await apiPost("setplateactive", {
      name: plate.name,
      isActive: targetActive,
    });
    setStatus("Plate updated.");
    await loadBankState();
  } catch (err) {
    console.error(err);
    setStatus("Error updating plate: " + (err.message || err));
  }
}

// === ADD / EDIT / CLONE PLATE ===

function openPlateEditor(mode, plate) {
  const isEdit = mode === "edit";
  const originalName = isEdit && plate ? plate.name : ""; // Only set originalName if editing existing

  // Dynamic Options
  const allFamilies = getUniqueOptions(bankState.plates, 'family');
  const allProteins = getUniqueOptions(bankState.plates, 'protein');
  const allCarbs    = getUniqueOptions(bankState.plates, 'carb');
  const allBases    = getUniqueOptions(bankState.plates, 'base');
  
  const allCosts = getUniqueOptions(bankState.plates, 'costTier');
  ['1','2','3'].forEach(v => { if(!allCosts.includes(v)) allCosts.push(v); });
  allCosts.sort();

  const allComplexities = getUniqueOptions(bankState.plates, 'complexity');
  ['1','2','3'].forEach(v => { if(!allComplexities.includes(v)) allComplexities.push(v); });
  allComplexities.sort();

  const buildOptions = (arr) => arr.map(v => `<option value="${v}"></option>`).join('');

  // Setup Overlay
  const existing = document.querySelector(".bank-editor-overlay");
  if (existing) existing.remove();

  const overlay = document.createElement("div");
  overlay.className = "bank-editor-overlay";

  const panel = document.createElement("div");
  panel.className = "bank-editor-panel";
  overlay.appendChild(panel);

  const titleText = isEdit ? "Edit plate" : (plate ? "Clone plate" : "Add new plate");

  // HTML Structure
  panel.innerHTML = `
    <div class="bank-editor-header">
      <h2 class="bank-editor-title">${titleText}</h2>
      <p class="bank-editor-subtitle">Select meal types using the checkboxes.</p>
    </div>
    <div class="bank-editor-error" id="bank-editor-error" style="display:none;"></div>
    
    <form class="bank-editor-form" id="bank-editor-form">
      
      <!-- Datalist Definitions -->
      <datalist id="list-families">${buildOptions(allFamilies)}</datalist>
      <datalist id="list-proteins">${buildOptions(allProteins)}</datalist>
      <datalist id="list-carbs">${buildOptions(allCarbs)}</datalist>
      <datalist id="list-bases">${buildOptions(allBases)}</datalist>
      <datalist id="list-costs">${buildOptions(allCosts)}</datalist>
      <datalist id="list-complexities">${buildOptions(allComplexities)}</datalist>

      <div class="field-row">
        <div class="field-group field-group-full">
          <label class="field-label" for="bank-editor-name">Plate name *</label>
          <input id="bank-editor-name" class="field-input" type="text" autocomplete="off" />
        </div>
      </div>

      <div class="field-row">
        <div class="field-group">
          <label class="field-label" for="bank-editor-base">Base</label>
          <input id="bank-editor-base" class="field-input" type="text" list="list-bases" autocomplete="off" />
        </div>
        <div class="field-group">
          <label class="field-label" for="bank-editor-family">Family</label>
          <input id="bank-editor-family" class="field-input" type="text" list="list-families" autocomplete="off" />
        </div>
      </div>

      <div class="field-row">
        <div class="field-group">
          <label class="field-label" for="bank-editor-protein">Protein</label>
          <input id="bank-editor-protein" class="field-input" type="text" list="list-proteins" autocomplete="off" />
        </div>
        <div class="field-group">
          <label class="field-label" for="bank-editor-carb">Carb</label>
          <input id="bank-editor-carb" class="field-input" type="text" list="list-carbs" autocomplete="off" />
        </div>
      </div>

      <!-- Meal Selection Checkboxes -->
      <div class="field-row" style="margin-top:8px;">
        <div class="field-group field-group-full">
          <label class="field-label">Regular meal(s) *</label>
          <div class="checkbox-group" id="container-meal-reg">
             <!-- JS injects checkboxes here -->
          </div>
        </div>
      </div>
      <div class="field-row">
        <div class="field-group field-group-full">
          <label class="field-label">HIP meal(s)</label>
          <div class="checkbox-group" id="container-meal-hip">
             <!-- JS injects checkboxes here -->
          </div>
        </div>
      </div>

      <div class="bank-editor-flags">
        <label class="checkbox">
          <input id="bank-editor-vegetarian" type="checkbox" />
          <span>Vegetarian</span>
        </label>
        <div class="field-group">
          <label class="field-label" for="bank-editor-cost">Cost tier</label>
          <input id="bank-editor-cost" class="field-input" type="text" list="list-costs" placeholder="1, 2, 3" autocomplete="off" />
        </div>
        <div class="field-group">
          <label class="field-label" for="bank-editor-complexity">Complexity</label>
          <input id="bank-editor-complexity" class="field-input" type="text" list="list-complexities" placeholder="1, 2, 3" autocomplete="off" />
        </div>
      </div>

      <div class="bank-editor-footer">
        <button type="button" class="btn btn-secondary" id="bank-editor-cancel">Cancel</button>
        <button type="submit" class="btn btn-primary" id="bank-editor-save">Save</button>
      </div>
    </form>
  `;

  // Inline style for checkbox group
  const style = document.createElement('style');
  style.textContent = `
    .checkbox-group { display: flex; flex-wrap: wrap; gap: 10px; padding: 6px; background: #f9f9f9; border-radius: 8px; border: 1px solid #eee; }
    .checkbox-inline { display: inline-flex; align-items: center; gap: 4px; font-size: 0.8rem; cursor: pointer; user-select: none; }
    .checkbox-inline input { margin: 0; }
  `;
  panel.appendChild(style);

  document.body.appendChild(overlay);

  // Helper to build checkboxes
  const buildCheckboxes = (containerId, currentValString) => {
    const container = overlay.querySelector(`#${containerId}`);
    if(!container) return;
    const current = (currentValString || "").toLowerCase();
    
    MEAL_ORDER.forEach(m => {
      const lbl = document.createElement("label");
      lbl.className = "checkbox-inline";
      const chk = document.createElement("input");
      chk.type = "checkbox";
      chk.value = m;
      // Simple logic: if the saved string contains the meal name (case insensitive)
      if (current.includes(m.toLowerCase())) {
        chk.checked = true;
      }
      lbl.appendChild(chk);
      lbl.appendChild(document.createTextNode(m));
      container.appendChild(lbl);
    });
  };

  // Populate Fields
  if (plate) {
    // If plate exists (Edit OR Clone)
    const nameInput = overlay.querySelector("#bank-editor-name");
    
    if (mode === "add") {
      // CLONE MODE: Add " (Copy)"
      nameInput.value = (plate.name || "") + " (Copy)";
    } else {
      // EDIT MODE: exact name
      nameInput.value = plate.name || "";
    }

    overlay.querySelector("#bank-editor-base").value = plate.base || "";
    overlay.querySelector("#bank-editor-family").value = plate.family || "";
    overlay.querySelector("#bank-editor-protein").value = plate.protein || "";
    overlay.querySelector("#bank-editor-carb").value = plate.carb || "";
    overlay.querySelector("#bank-editor-vegetarian").checked = !!plate.vegetarian;
    overlay.querySelector("#bank-editor-cost").value = plate.costTier || "";
    overlay.querySelector("#bank-editor-complexity").value = plate.complexity || "";

    buildCheckboxes("container-meal-reg", plate.mealRegular);
    buildCheckboxes("container-meal-hip", plate.hipMeal);
  } else {
    // FRESH ADD mode - empty
    buildCheckboxes("container-meal-reg", "");
    buildCheckboxes("container-meal-hip", "");
  }

  // Event Listeners
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) overlay.remove();
  });

  const form = overlay.querySelector("#bank-editor-form");
  const cancelBtn = overlay.querySelector("#bank-editor-cancel");

  if (cancelBtn) {
    cancelBtn.addEventListener("click", (e) => {
      e.preventDefault();
      overlay.remove();
    });
  }

  if (form) {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      handlePlateEditorSave(isEdit ? "edit" : "add", originalName, overlay);
    });
  }

  const nameInput = overlay.querySelector("#bank-editor-name");
  if (nameInput) {
    nameInput.focus();
    nameInput.select();
  }
}

async function handlePlateEditorSave(mode, originalName, overlay) {
  const errorBox = overlay.querySelector("#bank-editor-error");
  function showError(msg) {
    if (!errorBox) return;
    errorBox.style.display = "block";
    errorBox.textContent = msg;
  }
  if (errorBox) { errorBox.style.display = "none"; errorBox.textContent = ""; }

  const getVal = (selector) => {
    const el = overlay.querySelector(selector);
    return el ? el.value.trim() : "";
  };

  // Collect Checkbox Values (Strict Order, no space after semicolon)
  const getCheckedString = (containerId) => {
    const container = overlay.querySelector(`#${containerId}`);
    if (!container) return "";
    const checked = [];
    const inputs = container.querySelectorAll("input[type=checkbox]");
    // Iterate inputs, but we want strict order. 
    // The buildCheckboxes function appended them in order, so DOM order is safe.
    inputs.forEach(input => {
      if (input.checked) checked.push(input.value);
    });
    return checked.join(";");
  };

  const name = getVal("#bank-editor-name");
  const base = getVal("#bank-editor-base");
  const family = getVal("#bank-editor-family");
  const protein = getVal("#bank-editor-protein");
  const carb = getVal("#bank-editor-carb");
  
  const mealRegular = getCheckedString("container-meal-reg");
  const mealHip = getCheckedString("container-meal-hip");
  
  const costTier = getVal("#bank-editor-cost");
  const complexity = getVal("#bank-editor-complexity");
  const vegetarian = overlay.querySelector("#bank-editor-vegetarian")?.checked || false;

  if (!name) { showError("Plate name is required."); return; }
  if (!mealRegular) { showError("Select at least one Regular meal."); return; }

  const platePayload = {
    name, base, family, protein, carb,
    meal: mealRegular, hipMeal: mealHip,
    vegetarian, costTier, complexity,
  };

  try {
    setStatus("Saving plate...");
    if (mode === "add") {
      await apiPost("addplate", { plate: platePayload });
    } else {
      await apiPost("updateplate", {
        originalName: originalName || name,
        plate: platePayload,
      });
    }

    overlay.remove();
    await loadBankState();
    setStatus("Plate saved.");
  } catch (err) {
    console.error(err);
    showError(err.message || String(err));
    setStatus("Error saving plate: " + (err.message || err));
  }
}

// === DOM READY ===

document.addEventListener("DOMContentLoaded", () => {
  setupMobileInputTweaks();
  bootBank();
});