// bank.js
// Plate bank page: list + filters + active/inactive toggle + add/edit

let bankState = {
  plates: [],
  currentWeek: 0,
};
let bankControlsWired = false;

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


// Filter state
const bankFilters = {
  name: "",
  base: "",
  protein: "",
  carb: "",
  veg: "all", // "all" | "veg" | "nonveg"
  showInactive: false,
  mealType: "", // "" | "breakfast" | "lunch" | "dinner" | "snack"
};

function setStatus(message) {
  const el = document.getElementById("status");
  if (el) {
    el.textContent = message;
  }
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
  const proteinInput = document.getElementById("bank-filter-protein");
  const carbInput = document.getElementById("bank-filter-carb");
  const vegSelect = document.getElementById("bank-filter-veg");
  const showInactiveCheckbox = document.getElementById("bank-show-inactive");
  const mealSelect = document.getElementById("bank-filter-meal");
  const addBtn = document.getElementById("bank-add-plate");

  if (nameInput) {
    nameInput.addEventListener("input", (e) => {
      bankFilters.name = (e.target.value || "").trim().toLowerCase();
      renderBankList();
    });
  }

  if (baseInput) {
    baseInput.addEventListener("input", (e) => {
      bankFilters.base = (e.target.value || "").trim().toLowerCase();
      renderBankList();
    });
  }

  if (proteinInput) {
    proteinInput.addEventListener("input", (e) => {
      bankFilters.protein = (e.target.value || "").trim().toLowerCase();
      renderBankList();
    });
  }

  if (carbInput) {
    carbInput.addEventListener("input", (e) => {
      bankFilters.carb = (e.target.value || "").trim().toLowerCase();
      renderBankList();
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
    const token = bankFilters.mealType;
    filtered = filtered.filter((p) => {
      const reg = (p.mealRegular || "").toLowerCase();
      const hip = (p.hipMeal || "").toLowerCase();
      if (token === "breakfast") {
        return reg.includes("breakfast") || hip.includes("breakfast");
      }
      if (token === "lunch") {
        return reg.includes("lunch") || hip.includes("lunch");
      }
      if (token === "dinner") {
        return reg.includes("dinner") || hip.includes("dinner");
      }
      if (token === "snack") {
        return reg.includes("snack") || hip.includes("snack");
      }
      return true;
    });
  }

  // Text match helper
  const matchText = (value, needle) => {
    if (!needle) return true;
    if (!value) return false;
    return String(value).toLowerCase().includes(needle);
  };

  // Field-specific text filters
  filtered = filtered.filter((p) => {
    return (
      matchText(p.name, bankFilters.name) &&
      matchText(p.base, bankFilters.base) &&
      matchText(p.protein, bankFilters.protein) &&
      matchText(p.carb, bankFilters.carb)
    );
  });

  return filtered;
}

// === RENDER LIST ===

function renderBankList() {
  const container = document.getElementById("bank-list");
  if (!container) return;

  const plates = (bankState && bankState.plates) || [];
  const filtered = applyBankFilters(plates);

  container.innerHTML = "";

  if (!filtered.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "No plates match your filters.";
    container.appendChild(empty);
    return;
  }

  filtered.forEach((plate) => {
    const item = document.createElement("article");
    item.className = "bank-item";
    if (!plate.active) {
      item.classList.add("bank-item-inactive");
    }

    // Header
    const header = document.createElement("div");
    header.className = "bank-item-header";

    const titleRow = document.createElement("div");
    titleRow.className = "bank-item-title-row";

    const nameEl = document.createElement("h3");
    nameEl.className = "bank-item-name";
    nameEl.textContent = plate.name || "(unnamed)";
    titleRow.appendChild(nameEl);

    const statusPill = document.createElement("span");
    statusPill.className = "bank-item-pill";
    statusPill.textContent = plate.active ? "Active" : "Inactive";
    titleRow.appendChild(statusPill);

    header.appendChild(titleRow);

    // Tags row
    const tagsRow = document.createElement("div");
    tagsRow.className = "bank-item-tags";
    let hasTags = false;

    if (plate.vegetarian) {
      const tag = document.createElement("span");
      tag.className = "bank-tag bank-tag-veg";
      tag.textContent = "Vegetarian";
      tagsRow.appendChild(tag);
      hasTags = true;
    }

    if (plate.mealRegular) {
      const tag = document.createElement("span");
      tag.className = "bank-tag";
      tag.textContent = "REG: " + plate.mealRegular;
      tagsRow.appendChild(tag);
      hasTags = true;
    }

    if (plate.hipMeal) {
      const tag = document.createElement("span");
      tag.className = "bank-tag";
      tag.textContent = "HIP: " + plate.hipMeal;
      tagsRow.appendChild(tag);
      hasTags = true;
    }

    if (plate.costTier) {
      const tag = document.createElement("span");
      tag.className = "bank-tag";
      tag.textContent = "Cost: " + plate.costTier;
      tagsRow.appendChild(tag);
      hasTags = true;
    }

    if (plate.complexity) {
      const tag = document.createElement("span");
      tag.className = "bank-tag";
      tag.textContent = "Complexity: " + plate.complexity;
      tagsRow.appendChild(tag);
      hasTags = true;
    }

    // Only append tags row if it actually has content
    if (hasTags) {
      header.appendChild(tagsRow);
    }

    item.appendChild(header);

    // Body meta rows
    const body = document.createElement("div");
    body.className = "bank-item-body";

    const row1 = document.createElement("div");
    row1.className = "bank-item-meta-row";
    row1.innerHTML = `
      <span>Base: <strong>${plate.base || "-"}</strong></span>
      <span>Family: <strong>${plate.family || "-"}</strong></span>
    `;
    body.appendChild(row1);

    const row2 = document.createElement("div");
    row2.className = "bank-item-meta-row";
    row2.innerHTML = `
      <span>Protein: <strong>${plate.protein || "-"}</strong></span>
      <span>Carb: <strong>${plate.carb || "-"}</strong></span>
    `;
    body.appendChild(row2);

    const lastSeen = Number(plate.lastSeen || 0);
    const occ = Number(plate.occurrence || 0);

    const row3 = document.createElement("div");
    row3.className = "bank-item-meta-row";
    row3.innerHTML = `
      <span>Last week planned: <strong>${lastSeen > 0 ? lastSeen : "Never"}</strong></span>
      <span>Times planned: <strong>${occ}</strong></span>
    `;
    body.appendChild(row3);

    item.appendChild(body);

    // Actions
    const actions = document.createElement("div");
    actions.className = "bank-item-actions";

    const toggleBtn = document.createElement("button");
    toggleBtn.className = "btn btn-secondary";
    toggleBtn.textContent = plate.active ? "Deactivate" : "Activate";
    toggleBtn.addEventListener("click", () => handleToggleActive(plate));

    const editBtn = document.createElement("button");
    editBtn.className = "btn";
    editBtn.textContent = "Edit";
    editBtn.addEventListener("click", () => openPlateEditor("edit", plate));

    actions.appendChild(toggleBtn);
    actions.appendChild(editBtn);

    item.appendChild(actions);

    container.appendChild(item);
  });
}

// === TOGGLE ACTIVE ===

async function handleToggleActive(plate) {
  if (!plate || !plate.name) return;

  const targetActive = !plate.active;
  const verb = targetActive ? "activate" : "deactivate";

  const ok = window.confirm(
    `Are you sure you want to ${verb} "${plate.name}"?`
  );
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

// === ADD / EDIT PLATE ===

function openPlateEditor(mode, plate) {
  const isEdit = mode === "edit";
  const originalName = isEdit && plate ? plate.name : "";

  // Remove existing overlay if any
  const existing = document.querySelector(".bank-editor-overlay");
  if (existing) {
    existing.remove();
  }

  const overlay = document.createElement("div");
  overlay.className = "bank-editor-overlay";

  const panel = document.createElement("div");
  panel.className = "bank-editor-panel";
  overlay.appendChild(panel);

  const titleText = isEdit ? "Edit plate" : "Add new plate";

  panel.innerHTML = `
    <div class="bank-editor-header">
      <h2 class="bank-editor-title">${titleText}</h2>
      <p class="bank-editor-subtitle">
        Regular meal is required. HIP meal is optional.
      </p>
    </div>

    <div class="bank-editor-error" id="bank-editor-error" style="display:none;"></div>

    <form class="bank-editor-form" id="bank-editor-form">
      <div class="field-row">
        <div class="field-group field-group-full">
          <label class="field-label" for="bank-editor-name">Plate name *</label>
          <input
            id="bank-editor-name"
            class="field-input"
            type="text"
            autocomplete="off"
          />
        </div>
      </div>

      <div class="field-row">
        <div class="field-group">
          <label class="field-label" for="bank-editor-base">Base</label>
          <input
            id="bank-editor-base"
            class="field-input"
            type="text"
            autocomplete="off"
          />
        </div>
        <div class="field-group">
          <label class="field-label" for="bank-editor-family">Family</label>
          <input
            id="bank-editor-family"
            class="field-input"
            type="text"
            autocomplete="off"
          />
        </div>
      </div>

      <div class="field-row">
        <div class="field-group">
          <label class="field-label" for="bank-editor-protein">Protein</label>
          <input
            id="bank-editor-protein"
            class="field-input"
            type="text"
            autocomplete="off"
          />
        </div>
        <div class="field-group">
          <label class="field-label" for="bank-editor-carb">Carb</label>
          <input
            id="bank-editor-carb"
            class="field-input"
            type="text"
            autocomplete="off"
          />
        </div>
      </div>

      <div class="field-row">
        <div class="field-group">
          <label class="field-label" for="bank-editor-meal-regular">Regular meal(s) *</label>
          <input
            id="bank-editor-meal-regular"
            class="field-input"
            type="text"
            placeholder="e.g. Breakfast, Lunch"
            autocomplete="off"
          />
        </div>
        <div class="field-group">
          <label class="field-label" for="bank-editor-meal-hip">HIP meal(s)</label>
          <input
            id="bank-editor-meal-hip"
            class="field-input"
            type="text"
            placeholder="optional"
            autocomplete="off"
          />
        </div>
      </div>

      <div class="bank-editor-flags">
        <label class="checkbox">
          <input id="bank-editor-vegetarian" type="checkbox" />
          <span>Vegetarian</span>
        </label>

        <div class="field-group">
          <label class="field-label" for="bank-editor-cost">Cost tier</label>
          <input
            id="bank-editor-cost"
            class="field-input"
            type="text"
            placeholder="e.g. 1, 2, 3"
            autocomplete="off"
          />
        </div>

        <div class="field-group">
          <label class="field-label" for="bank-editor-complexity">Complexity</label>
          <input
            id="bank-editor-complexity"
            class="field-input"
            type="text"
            placeholder="e.g. Easy, Medium"
            autocomplete="off"
          />
        </div>
      </div>

      <div class="bank-editor-footer">
        <button type="button" class="btn btn-secondary" id="bank-editor-cancel">
          Cancel
        </button>
        <button type="submit" class="btn btn-primary" id="bank-editor-save">
          Save
        </button>
      </div>
    </form>
  `;

  document.body.appendChild(overlay);

  // Overlay click to close (but not when clicking inside panel)
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) {
      overlay.remove();
    }
  });

  // Prefill for edit
  if (isEdit && plate) {
    overlay.querySelector("#bank-editor-name").value = plate.name || "";
    overlay.querySelector("#bank-editor-base").value = plate.base || "";
    overlay.querySelector("#bank-editor-family").value = plate.family || "";
    overlay.querySelector("#bank-editor-protein").value = plate.protein || "";
    overlay.querySelector("#bank-editor-carb").value = plate.carb || "";
    overlay.querySelector("#bank-editor-meal-regular").value =
      plate.mealRegular || "";
    overlay.querySelector("#bank-editor-meal-hip").value =
      plate.hipMeal || "";
    overlay.querySelector("#bank-editor-vegetarian").checked =
      !!plate.vegetarian;
    overlay.querySelector("#bank-editor-cost").value = plate.costTier || "";
    overlay.querySelector("#bank-editor-complexity").value =
      plate.complexity || "";
  }

  // Wire buttons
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

  // Focus name input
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

  if (errorBox) {
    errorBox.style.display = "none";
    errorBox.textContent = "";
  }

  const getVal = (selector) => {
    const el = overlay.querySelector(selector);
    return el ? el.value.trim() : "";
  };

  const name = getVal("#bank-editor-name");
  const base = getVal("#bank-editor-base");
  const family = getVal("#bank-editor-family");
  const protein = getVal("#bank-editor-protein");
  const carb = getVal("#bank-editor-carb");
  const mealRegular = getVal("#bank-editor-meal-regular");
  const mealHip = getVal("#bank-editor-meal-hip");
  const costTier = getVal("#bank-editor-cost");
  const complexity = getVal("#bank-editor-complexity");
  const vegetarian =
    overlay.querySelector("#bank-editor-vegetarian")?.checked || false;

  if (!name) {
    showError("Plate name is required.");
    return;
  }
  if (!mealRegular) {
    showError("Regular meal is required.");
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

function startBank() {
  setupMobileInputTweaks();
  bootBank();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", startBank);
} else {
  startBank();
}

