// bank.js
// Plate bank page: list + filters + active/inactive toggle + add/edit

let bankState = null;
let bankControlsWired = false;
let bankFilterText = "";
let bankShowInactive = false;
let bankFilterVegOnly = false;
let bankFilterMealType = ""; // "", "breakfast", "lunch", "dinner", "snack"


function setStatus(message) {
  const el = document.getElementById("status");
  if (el) el.textContent = message;
}

// === SUMMARY ===

function renderBankSummary(state) {
  const card = document.getElementById("bank-summary");
  if (!card) return;

  const plates = state.plates || [];
  const total = plates.length;
  const activeCount = plates.filter((p) => p.active).length;
  const inactiveCount = total - activeCount;

  const totalEl = document.getElementById("bank-count-total");
  const activeEl = document.getElementById("bank-count-active");
  const inactiveEl = document.getElementById("bank-count-inactive");
  const weekEl = document.getElementById("bank-week");

  if (totalEl) totalEl.textContent = total;
  if (activeEl) activeEl.textContent = activeCount;
  if (inactiveEl) inactiveEl.textContent = inactiveCount;
  if (weekEl) weekEl.textContent = state.currentWeek ?? "–";

  card.hidden = false;
}

// === FILTERING ===

function applyBankFilters(plates) {
  const text = bankFilterText.trim().toLowerCase();

  return (plates || []).filter((p) => {
    // Active / inactive
    if (!bankShowInactive && !p.active) return false;

    // Vegetarian filter
    if (bankFilterVegOnly && !p.vegetarian) return false;

    // Meal-type filter
    if (bankFilterMealType) {
      const regMeals = (p.mealRegular || "").toLowerCase();
      const hipMeals = (p.hipMeal || "").toLowerCase();
      const combinedMeals = regMeals + " " + hipMeals;
      const want = bankFilterMealType;

      const matchesMeal =
        (want === "breakfast" && combinedMeals.includes("breakfast")) ||
        (want === "lunch" &&
          (combinedMeals.includes("lunch") ||
            combinedMeals.includes("lunch a") ||
            combinedMeals.includes("lunch b"))) ||
        (want === "dinner" && combinedMeals.includes("dinner")) ||
        (want === "snack" && combinedMeals.includes("snack"));

      if (!matchesMeal) return false;
    }

    // Free text search
    if (!text) return true;

    const haystack = [
      p.name,
      p.base,
      p.family,
      p.protein,
      p.carb,
      p.mealRegular,
      p.hipMeal,
    ]
      .join(" ")
      .toLowerCase();

    return haystack.includes(text);
  });
}

function formatMeals(plate) {
  const reg = (plate.mealRegular || "").trim();
  const hip = (plate.hipMeal || "").trim();

  if (reg && hip && reg === hip) return reg;
  if (reg && hip) return `REG: ${reg} · HIP: ${hip}`;
  if (reg) return `REG: ${reg}`;
  if (hip) return `HIP: ${hip}`;
  return "—";
}

// === LIST RENDERING ===

function renderBankList() {
  const container = document.getElementById("bank-list");
  if (!container) return;

  const plates = (bankState && bankState.plates) || [];
  if (!plates.length) {
    container.innerHTML =
      '<p class="empty-menu">No plates in bank yet.</p>';
    return;
  }

  const filtered = applyBankFilters(plates);

  if (!filtered.length) {
    container.innerHTML =
      '<p class="empty-menu">No plates match your filters.</p>';
    return;
  }

  container.innerHTML = "";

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

    const tagsRow = document.createElement("div");
    tagsRow.className = "bank-item-tags";

    if (plate.vegetarian) {
      const tag = document.createElement("span");
      tag.className = "bank-tag bank-tag-veg";
      tag.textContent = "Vegetarian";
      tagsRow.appendChild(tag);
    }

    const mealsText = formatMeals(plate);
    if (mealsText && mealsText !== "—") {
      const tag = document.createElement("span");
      tag.className = "bank-tag";
      tag.textContent = mealsText;
      tagsRow.appendChild(tag);
    }

    if (plate.costTier) {
      const tag = document.createElement("span");
      tag.className = "bank-tag";
      tag.textContent = `Cost: ${plate.costTier}`;
      tagsRow.appendChild(tag);
    }

    if (plate.complexity) {
      const tag = document.createElement("span");
      tag.className = "bank-tag";
      tag.textContent = `Complexity: ${plate.complexity}`;
      tagsRow.appendChild(tag);
    }

    if (tagsRow.childElementCount > 0) {
      header.appendChild(tagsRow);
    }

    item.appendChild(header);

    // Meta rows
    const body = document.createElement("div");
    body.className = "bank-item-body";

    const metaRow1 = document.createElement("div");
    metaRow1.className = "bank-item-meta-row";
    const baseSpan = document.createElement("span");
    baseSpan.textContent = plate.base ? `Base: ${plate.base}` : "Base: —";
    const familySpan = document.createElement("span");
    familySpan.textContent = plate.family
      ? `Family: ${plate.family}`
      : "Family: —";
    metaRow1.appendChild(baseSpan);
    metaRow1.appendChild(familySpan);

    const metaRow2 = document.createElement("div");
    metaRow2.className = "bank-item-meta-row";
    const proteinSpan = document.createElement("span");
    proteinSpan.textContent = plate.protein
      ? `Protein: ${plate.protein}`
      : "Protein: —";
    const carbSpan = document.createElement("span");
    carbSpan.textContent = plate.carb ? `Carb: ${plate.carb}` : "Carb: —";
    metaRow2.appendChild(proteinSpan);
    metaRow2.appendChild(carbSpan);

    const metaRow3 = document.createElement("div");
    metaRow3.className = "bank-item-meta-row";
    const lastSeen = Number(plate.lastSeen) || 0;
    const occurrence = Number(plate.occurrence) || 0;
    const lastSpan = document.createElement("span");
    lastSpan.textContent = lastSeen
      ? `Last week used: ${lastSeen}`
      : "Not used yet";
    const occSpan = document.createElement("span");
    occSpan.textContent = occurrence
      ? `Times planned: ${occurrence}`
      : "Times planned: 0";
    metaRow3.appendChild(lastSpan);
    metaRow3.appendChild(occSpan);

    body.appendChild(metaRow1);
    body.appendChild(metaRow2);
    body.appendChild(metaRow3);

    item.appendChild(body);

    // Actions
    const actions = document.createElement("div");
    actions.className = "bank-item-actions";

    const toggleBtn = document.createElement("button");
    toggleBtn.className =
      "btn btn-sm " +
      (plate.active ? "btn-outline-danger" : "btn-primary");
    toggleBtn.textContent = plate.active ? "Deactivate" : "Activate";
    toggleBtn.dataset.name = plate.name;
    toggleBtn.dataset.active = plate.active ? "true" : "false";
    toggleBtn.addEventListener("click", handleToggleActiveClick);

    const editBtn = document.createElement("button");
    editBtn.className = "btn btn-sm btn-secondary";
    editBtn.textContent = "Edit";
    editBtn.addEventListener("click", () => {
      openPlateEditor("edit", plate);
    });

    actions.appendChild(toggleBtn);
    actions.appendChild(editBtn);

    item.appendChild(actions);

    container.appendChild(item);
  });
}

// === TOGGLE ACTIVE ===

async function handleToggleActiveClick(event) {
  const btn = event.currentTarget;
  const name = btn.dataset.name || "";
  const current = btn.dataset.active === "true";

  if (!name) return;

  const actionLabel = current ? "deactivate" : "activate";
  const ok = confirm(`Are you sure you want to ${actionLabel} "${name}"?`);
  if (!ok) {
    setStatus("No changes made.");
    return;
  }

  try {
    setStatus((current ? "Deactivating" : "Activating") + ` "${name}"...`);
    btn.disabled = true;

    await apiPost("setPlateActive", {
      name,
      isActive: !current,
    });

    // Update local state
    if (bankState && Array.isArray(bankState.plates)) {
      const plate = bankState.plates.find((p) => p.name === name);
      if (plate) {
        plate.active = !current;
      }
    }

    renderBankSummary(bankState);
    renderBankList();
    setStatus(`Plate "${name}" is now ${!current ? "active" : "inactive"}.`);
  } catch (err) {
    console.error(err);
    setStatus("Error toggling plate: " + (err.message || err));
  } finally {
    btn.disabled = false;
  }
}

// === ADD / EDIT EDITOR ===

function closePlateEditor() {
  const overlay = document.getElementById("bank-editor-overlay");
  if (overlay && overlay.parentNode) {
    overlay.parentNode.removeChild(overlay);
  }
}

function openPlateEditor(mode, plate) {
  const existing = document.getElementById("bank-editor-overlay");
  if (existing && existing.parentNode) {
    existing.parentNode.removeChild(existing);
  }

  const initial = plate || {
    name: "",
    base: "",
    family: "",
    protein: "",
    carb: "",
    mealRegular: "",
    hipMeal: "",
    vegetarian: false,
    costTier: "",
    complexity: "",
  };

  const originalName =
    mode === "edit" && plate && plate.name ? plate.name : null;

  const overlay = document.createElement("div");
  overlay.id = "bank-editor-overlay";
  overlay.className = "bank-editor-overlay";

  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) {
      closePlateEditor();
    }
  });

  const panel = document.createElement("div");
  panel.className = "bank-editor-panel";
  overlay.appendChild(panel);

  const header = document.createElement("div");
  header.className = "bank-editor-header";

  const title = document.createElement("h2");
  title.className = "bank-editor-title";
  title.textContent = mode === "edit" ? "Edit plate" : "Add plate";
  header.appendChild(title);

  const sub = document.createElement("p");
  sub.className = "bank-editor-subtitle";
  sub.textContent =
    "Name and Regular meals are required. Meals can be a list separated by semicolons (Breakfast;Lunch;Snack1).";
  header.appendChild(sub);

  panel.appendChild(header);

  const form = document.createElement("div");
  form.className = "bank-editor-form";

  // Name
  const nameGroup = document.createElement("div");
  nameGroup.className = "field-group";
  const nameLabel = document.createElement("label");
  nameLabel.className = "field-label";
  nameLabel.setAttribute("for", "plate-name");
  nameLabel.textContent = "Plate name *";
  const nameInput = document.createElement("input");
  nameInput.id = "plate-name";
  nameInput.className = "field-input";
  nameInput.type = "text";
  nameInput.value = initial.name || "";
  nameInput.autocomplete = "off";
  nameGroup.appendChild(nameLabel);
  nameGroup.appendChild(nameInput);
  form.appendChild(nameGroup);

  // Base + Family
  const rowBaseFamily = document.createElement("div");
  rowBaseFamily.className = "field-row";

  const baseGroup = document.createElement("div");
  baseGroup.className = "field-group";
  const baseLabel = document.createElement("label");
  baseLabel.className = "field-label";
  baseLabel.setAttribute("for", "plate-base");
  baseLabel.textContent = "Base";
  const baseInput = document.createElement("input");
  baseInput.id = "plate-base";
  baseInput.className = "field-input";
  baseInput.type = "text";
  baseInput.value = initial.base || "";
  baseInput.autocomplete = "off";
  baseGroup.appendChild(baseLabel);
  baseGroup.appendChild(baseInput);

  const familyGroup = document.createElement("div");
  familyGroup.className = "field-group";
  const familyLabel = document.createElement("label");
  familyLabel.className = "field-label";
  familyLabel.setAttribute("for", "plate-family");
  familyLabel.textContent = "Family";
  const familyInput = document.createElement("input");
  familyInput.id = "plate-family";
  familyInput.className = "field-input";
  familyInput.type = "text";
  familyInput.value = initial.family || "";
  familyInput.autocomplete = "off";
  familyGroup.appendChild(familyLabel);
  familyGroup.appendChild(familyInput);

  rowBaseFamily.appendChild(baseGroup);
  rowBaseFamily.appendChild(familyGroup);
  form.appendChild(rowBaseFamily);

  // Protein + Carb
  const rowProtCarb = document.createElement("div");
  rowProtCarb.className = "field-row";

  const protGroup = document.createElement("div");
  protGroup.className = "field-group";
  const protLabel = document.createElement("label");
  protLabel.className = "field-label";
  protLabel.setAttribute("for", "plate-protein");
  protLabel.textContent = "Protein";
  const protInput = document.createElement("input");
  protInput.id = "plate-protein";
  protInput.className = "field-input";
  protInput.type = "text";
  protInput.value = initial.protein || "";
  protInput.autocomplete = "off";
  protGroup.appendChild(protLabel);
  protGroup.appendChild(protInput);

  const carbGroup = document.createElement("div");
  carbGroup.className = "field-group";
  const carbLabel = document.createElement("label");
  carbLabel.className = "field-label";
  carbLabel.setAttribute("for", "plate-carb");
  carbLabel.textContent = "Carb";
  const carbInput = document.createElement("input");
  carbInput.id = "plate-carb";
  carbInput.className = "field-input";
  carbInput.type = "text";
  carbInput.value = initial.carb || "";
  carbInput.autocomplete = "off";
  carbGroup.appendChild(carbLabel);
  carbGroup.appendChild(carbInput);

  rowProtCarb.appendChild(protGroup);
  rowProtCarb.appendChild(carbGroup);
  form.appendChild(rowProtCarb);

  // Meals
  const mealsRegGroup = document.createElement("div");
  mealsRegGroup.className = "field-group";
  const mealsRegLabel = document.createElement("label");
  mealsRegLabel.className = "field-label";
  mealsRegLabel.setAttribute("for", "plate-meals-regular");
  mealsRegLabel.textContent = "Meals (Regular profile) *";
  const mealsRegInput = document.createElement("input");
  mealsRegInput.id = "plate-meals-regular";
  mealsRegInput.className = "field-input";
  mealsRegInput.type = "text";
  mealsRegInput.placeholder = "Example: Breakfast;Lunch;Snack1";
  mealsRegInput.value = initial.mealRegular || "";
  mealsRegInput.autocomplete = "off";
  mealsRegGroup.appendChild(mealsRegLabel);
  mealsRegGroup.appendChild(mealsRegInput);
  form.appendChild(mealsRegGroup);

  const mealsHipGroup = document.createElement("div");
  mealsHipGroup.className = "field-group";
  const mealsHipLabel = document.createElement("label");
  mealsHipLabel.className = "field-label";
  mealsHipLabel.setAttribute("for", "plate-meals-hip");
  mealsHipLabel.textContent = "Meals (HIP profile, optional)";
  const mealsHipInput = document.createElement("input");
  mealsHipInput.id = "plate-meals-hip";
  mealsHipInput.className = "field-input";
  mealsHipInput.type = "text";
  mealsHipInput.placeholder = "Example: Breakfast;Lunch";
  mealsHipInput.value = initial.hipMeal || "";
  mealsHipInput.autocomplete = "off";
  mealsHipGroup.appendChild(mealsHipLabel);
  mealsHipGroup.appendChild(mealsHipInput);
  form.appendChild(mealsHipGroup);

  // Vegetarian + Cost + Complexity
  const flagsRow = document.createElement("div");
  flagsRow.className = "field-row";

  const vegGroup = document.createElement("div");
  vegGroup.className = "field-group";
  const vegLabel = document.createElement("label");
  vegLabel.className = "field-label field-label-inline";
  const vegCheckbox = document.createElement("input");
  vegCheckbox.id = "plate-vegetarian";
  vegCheckbox.type = "checkbox";
  vegCheckbox.checked = !!initial.vegetarian;
  const vegSpan = document.createElement("span");
  vegSpan.textContent = "Vegetarian";
  vegLabel.appendChild(vegCheckbox);
  vegLabel.appendChild(vegSpan);
  vegGroup.appendChild(vegLabel);

  const costGroup = document.createElement("div");
  costGroup.className = "field-group";
  const costLabel = document.createElement("label");
  costLabel.className = "field-label";
  costLabel.setAttribute("for", "plate-costTier");
  costLabel.textContent = "Cost tier";
  const costInput = document.createElement("input");
  costInput.id = "plate-costTier";
  costInput.className = "field-input";
  costInput.type = "text";
  costInput.placeholder = "e.g. Low, Medium, High";
  costInput.value = initial.costTier || "";
  costInput.autocomplete = "off";
  costGroup.appendChild(costLabel);
  costGroup.appendChild(costInput);

  const compGroup = document.createElement("div");
  compGroup.className = "field-group";
  const compLabel = document.createElement("label");
  compLabel.className = "field-label";
  compLabel.setAttribute("for", "plate-complexity");
  compLabel.textContent = "Complexity";
  const compInput = document.createElement("input");
  compInput.id = "plate-complexity";
  compInput.className = "field-input";
  compInput.type = "text";
  compInput.placeholder = "e.g. Easy, Medium, Hard";
  compInput.value = initial.complexity || "";
  compInput.autocomplete = "off";
  compGroup.appendChild(compLabel);
  compGroup.appendChild(compInput);

  flagsRow.appendChild(vegGroup);
  flagsRow.appendChild(costGroup);
  flagsRow.appendChild(compGroup);
  form.appendChild(flagsRow);

  panel.appendChild(form);

  const errorEl = document.createElement("p");
  errorEl.id = "plate-editor-error";
  errorEl.className = "bank-editor-error";
  panel.appendChild(errorEl);

  const footer = document.createElement("div");
  footer.className = "bank-editor-footer";

  const cancelBtn = document.createElement("button");
  cancelBtn.id = "plate-editor-cancel";
  cancelBtn.type = "button";
  cancelBtn.className = "btn btn-sm btn-secondary";
  cancelBtn.textContent = "Cancel";
  cancelBtn.addEventListener("click", () => {
    closePlateEditor();
  });

  const saveBtn = document.createElement("button");
  saveBtn.id = "plate-editor-save";
  saveBtn.type = "button";
  saveBtn.className = "btn btn-sm btn-primary";
  saveBtn.textContent = mode === "edit" ? "Save changes" : "Add plate";
  saveBtn.addEventListener("click", () =>
    handlePlateEditorSave(mode, originalName)
  );

  footer.appendChild(cancelBtn);
  footer.appendChild(saveBtn);
  panel.appendChild(footer);

  document.body.appendChild(overlay);
}

async function handlePlateEditorSave(mode, originalName) {
  const nameInput = document.getElementById("plate-name");
  const baseInput = document.getElementById("plate-base");
  const familyInput = document.getElementById("plate-family");
  const protInput = document.getElementById("plate-protein");
  const carbInput = document.getElementById("plate-carb");
  const mealsRegInput = document.getElementById("plate-meals-regular");
  const mealsHipInput = document.getElementById("plate-meals-hip");
  const vegCheckbox = document.getElementById("plate-vegetarian");
  const costInput = document.getElementById("plate-costTier");
  const compInput = document.getElementById("plate-complexity");
  const errorEl = document.getElementById("plate-editor-error");
  const saveBtn = document.getElementById("plate-editor-save");
  const cancelBtn = document.getElementById("plate-editor-cancel");

  if (!nameInput || !mealsRegInput) return;

  const name = (nameInput.value || "").trim();
  const mealRegular = (mealsRegInput.value || "").trim();

  if (errorEl) errorEl.textContent = "";

  if (!name) {
    if (errorEl) errorEl.textContent = "Plate name is required.";
    nameInput.focus();
    return;
  }

  if (!mealRegular) {
    if (errorEl) errorEl.textContent =
      "At least one Regular meal is required.";
    mealsRegInput.focus();
    return;
  }

  const platePayload = {
    name,
    base: (baseInput && baseInput.value) || "",
    family: (familyInput && familyInput.value) || "",
    protein: (protInput && protInput.value) || "",
    carb: (carbInput && carbInput.value) || "",
    meal: mealRegular,
    hipMeal: (mealsHipInput && mealsHipInput.value) || "",
    vegetarian: !!(vegCheckbox && vegCheckbox.checked),
    costTier: (costInput && costInput.value) || "",
    complexity: (compInput && compInput.value) || "",
  };

  const safeOriginalName = originalName || name;

  try {
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.textContent = mode === "edit" ? "Saving..." : "Adding...";
    }
    if (cancelBtn) {
      cancelBtn.disabled = true;
    }

    if (mode === "edit") {
      setStatus(`Saving changes for "${safeOriginalName}"...`);
      await apiPost("updatePlate", {
        originalName: safeOriginalName,
        plate: platePayload,
      });
      setStatus(`Plate "${name}" updated.`);
    } else {
      setStatus(`Adding "${name}"...`);
      await apiPost("addPlate", {
        plate: platePayload,
      });
      setStatus(`Plate "${name}" added.`);
    }

    closePlateEditor();
    await loadBankState();
  } catch (err) {
    console.error(err);
    if (errorEl) {
      errorEl.textContent =
        err && err.message
          ? err.message
          : "Error saving plate. Please try again.";
    }
    setStatus("Error saving plate.");
  } finally {
    const overlayStillOpen = document.getElementById("bank-editor-overlay");
    if (overlayStillOpen) {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent =
          mode === "edit" ? "Save changes" : "Add plate";
      }
      if (cancelBtn) {
        cancelBtn.disabled = false;
      }
    }
  }
}

// === CONTROLS ===

function wireBankControls() {
  if (bankControlsWired) return;
  bankControlsWired = true;

  const searchInput = document.getElementById("bank-filter-input");
  const showInactiveInput = document.getElementById("bank-show-inactive");
  const vegOnlyInput = document.getElementById("bank-filter-veg-only");
  const mealTypeSelect = document.getElementById("bank-filter-meal-type");

  if (searchInput) {
    searchInput.addEventListener("input", (e) => {
      bankFilterText = e.target.value || "";
      renderBankList();
    });
  }

  if (showInactiveInput) {
    showInactiveInput.addEventListener("change", (e) => {
      bankShowInactive = !!e.target.checked;
      renderBankList();
    });
  }

  if (vegOnlyInput) {
    vegOnlyInput.addEventListener("change", (e) => {
      bankFilterVegOnly = !!e.target.checked;
      renderBankList();
    });
  }

  if (mealTypeSelect) {
    mealTypeSelect.addEventListener("change", (e) => {
      bankFilterMealType = (e.target.value || "").toLowerCase();
      renderBankList();
    });
  }
}

// === LOAD STATE ===


async function loadBankState() {
  setStatus("Loading plate bank...");
  const state = await apiGet("state");
  bankState = state;
  setStatus("Plate bank loaded.");
  renderBankSummary(bankState);
  renderBankList();
}

async function bootBank() {
  try {
    wireBankControls();
    await loadBankState();
  } catch (err) {
    console.error(err);
    setStatus("Error: " + (err.message || err));
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bootBank);
} else {
  // DOM is already ready
  bootBank();
}

