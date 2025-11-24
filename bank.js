// bank.js
// Plate bank page: list + filters + active/inactive toggle

let bankState = null;
let bankControlsWired = false;
let bankFilterText = "";
let bankShowInactive = false;

function setStatus(message) {
  const el = document.getElementById("status");
  if (el) el.textContent = message;
}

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

function applyBankFilters(plates) {
  const text = bankFilterText.trim().toLowerCase();
  return (plates || []).filter((p) => {
    if (!bankShowInactive && !p.active) return false;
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

function formatBooleanTag(label, on) {
  return on ? label : "";
}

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
    toggleBtn.className = "btn btn-sm " + (plate.active ? "btn-outline-danger" : "btn-primary");
    toggleBtn.textContent = plate.active ? "Deactivate" : "Activate";
    toggleBtn.dataset.name = plate.name;
    toggleBtn.dataset.active = plate.active ? "true" : "false";
    toggleBtn.addEventListener("click", handleToggleActiveClick);

    actions.appendChild(toggleBtn);

    // Placeholder for future "Edit" button
    // const editBtn = document.createElement("button");
    // ...

    item.appendChild(actions);

    container.appendChild(item);
  });
}

async function handleToggleActiveClick(event) {
  const btn = event.currentTarget;
  const name = btn.dataset.name || "";
  const current = btn.dataset.active === "true";

  if (!name) return;

  try {
    setStatus((current ? "Deactivating" : "Activating") + ` "${name}"...`);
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

    // Re-render
    renderBankSummary(bankState);
    renderBankList();
    setStatus(`Plate "${name}" is now ${!current ? "active" : "inactive"}.`);
  } catch (err) {
    console.error(err);
    setStatus("Error toggling plate: " + (err.message || err));
  }
}

function wireBankControls() {
  if (bankControlsWired) return;
  bankControlsWired = true;

  const searchInput = document.getElementById("bank-search");
  const showInactiveInput = document.getElementById("bank-show-inactive");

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
}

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

document.addEventListener("DOMContentLoaded", bootBank);
