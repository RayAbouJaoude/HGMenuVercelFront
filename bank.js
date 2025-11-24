// bank.js
// Plate bank page – add/edit/toggle active

// === CONFIG: your Apps Script backend URL (same as script.js) ===
const APPS_SCRIPT_BASE =
  "https://script.google.com/macros/s/AKfycbwFydMflgAKhz01uHKQxMj1IW5f9CDxAWY4mT1xD6QBXI0cUrOTn_TJ1W46lEA_Xvs/exec";

// === SIMPLE API HELPERS (local to plate bank) ===

async function apiGet(action) {
  const url = `${APPS_SCRIPT_BASE}?action=${encodeURIComponent(action)}`;
  const res = await fetch(url);
  const json = await res.json();
  if (!json.ok) {
    throw new Error(json.error || "Unknown error from backend");
  }
  return json.data;
}

async function apiPost(action, body) {
  const url = `${APPS_SCRIPT_BASE}?action=${encodeURIComponent(action)}`;

  const res = await fetch(url, {
    method: "POST",
    // no custom headers → avoids CORS preflight
    body: JSON.stringify(body || {}),
  });

  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch (e) {
    throw new Error("Invalid JSON from backend: " + text.slice(0, 200));
  }

  if (!json.ok) {
    throw new Error(json.error || "Unknown error from backend");
  }
  return json.data;
}

// === STATE ===

let bankState = null;
let modalMode = "add"; // "add" or "edit"
let editingOriginalName = null;

// === UI HELPERS ===

function setStatus(message) {
  const el = document.getElementById("status");
  if (el) el.textContent = message;
}

function renderBankSummary(state) {
  const card = document.getElementById("bank-summary");
  if (!card) return;

  const plates = state.plates || [];
  const total = plates.length;
  const active = plates.filter((p) => p.active !== false).length; // default true
  const inactive = total - active;

  const week = state.currentWeek ?? "–";

  document.getElementById("bank-count-total").textContent = total;
  document.getElementById("bank-count-active").textContent = active;
  document.getElementById("bank-count-inactive").textContent = inactive;
  document.getElementById("bank-week").textContent = week;

  card.hidden = false;
}

function renderBankList(state) {
  const listEl = document.getElementById("bank-list");
  if (!listEl) return;

  const plates = state.plates || [];
  if (!plates.length) {
    listEl.innerHTML =
      '<p class="empty-menu">No plates in the bank yet.</p>';
    return;
  }

  listEl.innerHTML = "";

  plates.forEach((p) => {
    const item = document.createElement("article");
    item.className = "bank-item";

    const header = document.createElement("div");
    header.className = "bank-item-header";

    const name = document.createElement("div");
    name.className = "bank-item-name";
    name.textContent = p.name || "(no name)";
    header.appendChild(name);

    const chip = document.createElement("div");
    chip.className = "bank-item-chip";
    chip.textContent = p.active === false ? "Inactive" : "Active";
    header.appendChild(chip);

    item.appendChild(header);

    const meta = document.createElement("div");
    meta.className = "bank-item-meta";

    const base = (p.base || "").toString();
    const family = (p.family || "").toString();
    const protein = (p.protein || "").toString();
    const carb = (p.carb || "").toString();

    const line1 = document.createElement("div");
    line1.textContent = [
      base && `Base: ${base}`,
      family && `Family: ${family}`,
    ]
      .filter(Boolean)
      .join(" · ");
    if (line1.textContent) meta.appendChild(line1);

    const line2 = document.createElement("div");
    line2.textContent = [
      protein && `Protein: ${protein}`,
      carb && `Carb: ${carb}`,
    ]
      .filter(Boolean)
      .join(" · ");
    if (line2.textContent) meta.appendChild(line2);

    const mealsLine = document.createElement("div");
    const regMeals = (p.mealRegular || "").toString();
    const hipMeals = (p.hipMeal || "").toString();
    const parts = [];
    if (regMeals) parts.push(`REG: ${regMeals}`);
    if (hipMeals) parts.push(`HIP: ${hipMeals}`);
    mealsLine.textContent = parts.join(" | ");
    mealsLine.style.color = "var(--text-muted)";
    if (mealsLine.textContent) meta.appendChild(mealsLine);

    if (meta.childNodes.length > 0) {
      item.appendChild(meta);
    }

    // Actions row
    const actions = document.createElement("div");
    actions.className = "bank-item-actions";

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "btn btn-secondary btn-sm";
    editBtn.textContent = "Edit";
    editBtn.addEventListener("click", () => openPlateModal("edit", p));
    actions.appendChild(editBtn);

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "btn btn-outline-danger btn-sm";
    toggleBtn.textContent = p.active === false ? "Activate" : "Deactivate";
    toggleBtn.addEventListener("click", () =>
      handleToggleActive(p.name, p.active !== false)
    );
    actions.appendChild(toggleBtn);

    item.appendChild(actions);

    listEl.appendChild(item);
  });
}

/* ---------- MODAL HELPERS ---------- */

function getField(id) {
  return document.getElementById(id);
}

function openPlateModal(mode, plate) {
  modalMode = mode === "edit" ? "edit" : "add";
  editingOriginalName = modalMode === "edit" && plate ? plate.name : null;

  const backdrop = document.getElementById("plate-modal-backdrop");
  const titleEl = document.getElementById("plate-modal-title");
  const saveBtn = document.getElementById("plate-save-btn");

  if (titleEl) {
    titleEl.textContent = modalMode === "edit" ? "Edit plate" : "Add plate";
  }
  if (saveBtn) {
    saveBtn.textContent = modalMode === "edit" ? "Save changes" : "Add plate";
  }

  // Prefill fields
  getField("plate-name").value = (plate && plate.name) || "";
  getField("plate-base").value = (plate && plate.base) || "";
  getField("plate-family").value = (plate && plate.family) || "";
  getField("plate-protein").value = (plate && plate.protein) || "";
  getField("plate-carb").value = (plate && plate.carb) || "";
  getField("plate-meal-regular").value =
    (plate && plate.mealRegular) || "";
  getField("plate-meal-hip").value =
    (plate && plate.hipMeal) || "";
  getField("plate-costTier").value = (plate && plate.costTier) || "";
  getField("plate-complexity").value = (plate && plate.complexity) || "";
  getField("plate-vegetarian").checked =
    !!(plate && plate.vegetarian);

  if (backdrop) {
    backdrop.hidden = false;
  }
}

function closePlateModal() {
  const backdrop = document.getElementById("plate-modal-backdrop");
  if (backdrop) {
    backdrop.hidden = true;
  }
}

/* ---------- ACTION HANDLERS ---------- */

async function handleToggleActive(name, currentlyActive) {
  if (!name) return;
  try {
    const next = !currentlyActive;
    setStatus(next ? "Activating plate..." : "Deactivating plate...");
    await apiPost("setPlateActive", {
      name,
      isActive: next,
    });
    await loadBankState();
    setStatus("Plate updated.");
  } catch (err) {
    console.error(err);
    setStatus("Error updating plate: " + (err.message || err));
  }
}

async function handleSavePlate() {
  const name = getField("plate-name").value.trim();
  const base = getField("plate-base").value.trim();
  const family = getField("plate-family").value.trim();
  const protein = getField("plate-protein").value.trim();
  const carb = getField("plate-carb").value.trim();
  const mealRegular = getField("plate-meal-regular").value.trim();
  const mealHip = getField("plate-meal-hip").value.trim();
  const vegetarian = !!getField("plate-vegetarian").checked;
  const costTier = getField("plate-costTier").value.trim();
  const complexity = getField("plate-complexity").value.trim();

  if (!name || !mealRegular) {
    setStatus("Name and Regular meals are required.");
    return;
  }

  const platePayload = {
    name,
    base,
    family,
    protein,
    carb,
    meal: mealRegular,
    hipMeal: mealHip,
    vegetarian,
    costTier,
    complexity,
  };

  try {
    if (modalMode === "edit" && editingOriginalName) {
      setStatus("Saving changes...");
      await apiPost("updatePlate", {
        originalName: editingOriginalName,
        plate: platePayload,
      });
    } else {
      setStatus("Adding plate...");
      await apiPost("addPlate", {
        plate: platePayload,
      });
    }

    await loadBankState();
    setStatus("Plate saved.");
    closePlateModal();
  } catch (err) {
    console.error(err);
    setStatus("Error saving plate: " + (err.message || err));
  }
}

/* ---------- LOAD STATE ---------- */

async function loadBankState() {
  setStatus("Loading plate bank from Google Sheets...");
  const state = await apiGet("state");
  bankState = state;
  setStatus("Loaded.");
  renderBankSummary(bankState);
  renderBankList(bankState);
}

/* ---------- BOOT ---------- */

function wireBankControls() {
  const addBtn = document.getElementById("btn-add-plate");
  if (addBtn) {
    addBtn.addEventListener("click", () => openPlateModal("add", null));
  }

  const saveBtn = document.getElementById("plate-save-btn");
  const cancelBtn = document.getElementById("plate-cancel-btn");
  const closeBtn = document.getElementById("plate-modal-close");

  if (saveBtn) saveBtn.addEventListener("click", handleSavePlate);
  if (cancelBtn) cancelBtn.addEventListener("click", () => {
    closePlateModal();
  });
  if (closeBtn) closeBtn.addEventListener("click", () => {
    closePlateModal();
  });

  // Close modal on ESC
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closePlateModal();
    }
  });
}

async function bootBank() {
  try {
    // ensure the modal starts closed
    closePlateModal();

    wireBankControls();
    await loadBankState();
  } catch (err) {
    console.error(err);
    setStatus("Error: " + (err.message || err));
  }
}

document.addEventListener("DOMContentLoaded", bootBank);
