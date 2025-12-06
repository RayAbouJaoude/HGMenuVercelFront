// bank.js
// Plate bank page: list + filters + active/inactive toggle + add/edit

let bankState = {
  plates: [],
  currentWeek: 0,
};
let bankControlsWired = false;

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

  // Debounced render for text inputs to prevent layout thrashing
  const debouncedRender = debounce(() => renderBankList(), 250);

  if (nameInput) {
    nameInput.addEventListener("input", (e) => {
      bankFilters.name = (e.target.value || "").trim().toLowerCase();
      debouncedRender();
    });
  }

  if (baseInput) {
    baseInput.addEventListener("input", (e) => {
      bankFilters.base = (e.target.value || "").trim().toLowerCase();
      debouncedRender();
    });
  }

  if (proteinInput) {
    proteinInput.addEventListener("input", (e) => {
      bankFilters.protein = (e.target.value || "").trim().toLowerCase();
      debouncedRender();
    });
  }

  if (carbInput) {
    carbInput.addEventListener("input", (e) => {
      bankFilters.carb = (e.target.value || "").trim().toLowerCase();
      debouncedRender();
    });
  }

  // Immediate render for selects/checkboxes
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
  const container = document.getElementById("bank-summary");
  if (!container) return;

  const plates = (bankState && bankState.plates) || [];
  const total = plates.length;
  const activeCount = plates.filter((p) => p.active).length;
  const inactiveCount = total - activeCount;
  const week = bankState.currentWeek || 0;

  // Using the DOM helper for cleaner updates
  container.innerHTML = "";
  container.appendChild(
    el("span", {}, el("strong", {}, total), " plates")
  );
  container.appendChild(
    el("span", {}, el("strong", {}, activeCount), " active")
  );
  container.appendChild(
    el("span", {}, el("strong", {}, inactiveCount), " inactive")
  );
  container.appendChild(
    el("span", {}, "Current week: ", el("strong", {}, week))
  );
}

// === FILTERING ===

function applyBankFilters(plates) {
  let filtered = Array.isArray(plates) ? plates.slice() : [];

  if (!bankFilters.showInactive) {
    filtered = filtered.filter((p) => p.active);
  }

  if (bankFilters.veg === "veg") {
    filtered = filtered.filter((p) => p.vegetarian);
  } else if (bankFilters.veg === "nonveg") {
    filtered = filtered.filter((p) => !p.vegetarian);
  }

  if (bankFilters.mealType) {
    const token = bankFilters.mealType;
    filtered = filtered.filter((p) => {
      const reg = (p.mealRegular || "").toLowerCase();
      const hip = (p.hipMeal || "").toLowerCase();
      if (token === "breakfast")
        return reg.includes("breakfast") || hip.includes("breakfast");
      if (token === "lunch")
        return reg.includes("lunch") || hip.includes("lunch");
      if (token === "dinner")
        return reg.includes("dinner") || hip.includes("dinner");
      if (token === "snack")
        return reg.includes("snack") || hip.includes("snack");
      return true;
    });
  }

  const matchText = (value, needle) => {
    if (!needle) return true;
    if (!value) return false;
    return String(value).toLowerCase().includes(needle);
  };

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
    container.appendChild(
      el("div", { className: "empty-state" }, "No plates match your filters.")
    );
    return;
  }

  filtered.forEach((plate) => {
    // Collect tags first
    const tags = [];
    if (plate.vegetarian) {
      tags.push(el("span", { className: "bank-tag bank-tag-veg" }, "Vegetarian"));
    }
    if (plate.mealRegular) {
      tags.push(el("span", { className: "bank-tag" }, `REG: ${plate.mealRegular}`));
    }
    if (plate.hipMeal) {
      tags.push(el("span", { className: "bank-tag" }, `HIP: ${plate.hipMeal}`));
    }
    if (plate.costTier) {
      tags.push(el("span", { className: "bank-tag" }, `Cost: ${plate.costTier}`));
    }
    if (plate.complexity) {
      tags.push(el("span", { className: "bank-tag" }, `Complexity: ${plate.complexity}`));
    }

    const lastSeen = Number(plate.lastSeen || 0);
    const occ = Number(plate.occurrence || 0);

    const item = el(
      "article",
      { className: `bank-item ${!plate.active ? "bank-item-inactive" : ""}` },
      // Header
      el(
        "div",
        { className: "bank-item-header" },
        el(
          "div",
          { className: "bank-item-title-row" },
          el("h3", { className: "bank-item-name" }, plate.name || "(unnamed)"),
          el(
            "span",
            { className: "bank-item-pill" },
            plate.active ? "Active" : "Inactive"
          )
        ),
        tags.length > 0 ? el("div", { className: "bank-item-tags" }, ...tags) : null
      ),
      // Body
      el(
        "div",
        { className: "bank-item-body" },
        el(
          "div",
          { className: "bank-item-meta-row" },
          el("span", {}, "Base: ", el("strong", {}, plate.base || "-")),
          el("span", {}, "Family: ", el("strong", {}, plate.family || "-"))
        ),
        el(
          "div",
          { className: "bank-item-meta-row" },
          el("span", {}, "Protein: ", el("strong", {}, plate.protein || "-")),
          el("span", {}, "Carb: ", el("strong", {}, plate.carb || "-"))
        ),
        el(
          "div",
          { className: "bank-item-meta-row" },
          el(
            "span",
            {},
            "Last week planned: ",
            el("strong", {}, lastSeen > 0 ? lastSeen : "Never")
          ),
          el("span", {}, "Times planned: ", el("strong", {}, occ))
        )
      ),
      // Actions
      el(
        "div",
        { className: "bank-item-actions" },
        el(
          "button",
          {
            className: "btn btn-secondary",
            onclick: () => handleToggleActive(plate),
          },
          plate.active ? "Deactivate" : "Activate"
        ),
        el(
          "button",
          {
            className: "btn",
            onclick: () => openPlateEditor("edit", plate),
          },
          "Edit"
        )
      )
    );

    container.appendChild(item);
  });
}

// === TOGGLE ACTIVE ===

async function handleToggleActive(plate) {
  if (!plate || !plate.name) return;
  const targetActive = !plate.active;
  const verb = targetActive ? "activate" : "deactivate";

  if (!window.confirm(`Are you sure you want to ${verb} "${plate.name}"?`)) {
    return;
  }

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

  // Cleanup existing overlay
  const existing = document.querySelector(".bank-editor-overlay");
  if (existing) existing.remove();

  // Helper for input fields
  const buildField = (label, id, value, placeholder = "") => {
    return el(
      "div",
      { className: "field-group" },
      el("label", { className: "field-label", htmlFor: id }, label),
      el("input", {
        id,
        className: "field-input",
        type: "text",
        value: value || "",
        placeholder,
        autocomplete: "off",
      })
    );
  };

  const p = plate || {};

  const overlay = el(
    "div",
    {
      className: "bank-editor-overlay",
      onclick: (e) => {
        if (e.target.classList.contains("bank-editor-overlay")) {
          e.currentTarget.remove();
        }
      },
    },
    el(
      "div",
      { className: "bank-editor-panel" },
      // Header
      el(
        "div",
        { className: "bank-editor-header" },
        el("h2", { className: "bank-editor-title" }, isEdit ? "Edit plate" : "Add new plate"),
        el("p", { className: "bank-editor-subtitle" }, "Regular meal is required. HIP meal is optional.")
      ),
      // Error box
      el("div", {
        className: "bank-editor-error",
        id: "bank-editor-error",
        style: { display: "none" },
      }),
      // Form
      el(
        "form",
        {
          className: "bank-editor-form",
          id: "bank-editor-form",
          onsubmit: (e) => {
            e.preventDefault();
            handlePlateEditorSave(mode, originalName, document.querySelector(".bank-editor-overlay"));
          },
        },
        el(
          "div",
          { className: "field-row" },
          el(
            "div",
            { className: "field-group field-group-full" },
            el("label", { className: "field-label", htmlFor: "bank-editor-name" }, "Plate name *"),
            el("input", {
              id: "bank-editor-name",
              className: "field-input",
              type: "text",
              value: p.name || "",
              autocomplete: "off",
            })
          )
        ),
        el(
          "div",
          { className: "field-row" },
          buildField("Base", "bank-editor-base", p.base),
          buildField("Family", "bank-editor-family", p.family)
        ),
        el(
          "div",
          { className: "field-row" },
          buildField("Protein", "bank-editor-protein", p.protein),
          buildField("Carb", "bank-editor-carb", p.carb)
        ),
        el(
          "div",
          { className: "field-row" },
          buildField("Regular meal(s) *", "bank-editor-meal-regular", p.mealRegular, "e.g. Breakfast, Lunch"),
          buildField("HIP meal(s)", "bank-editor-meal-hip", p.hipMeal, "optional")
        ),
        el(
          "div",
          { className: "bank-editor-flags" },
          el(
            "label",
            { className: "checkbox" },
            el("input", { id: "bank-editor-vegetarian", type: "checkbox", checked: !!p.vegetarian }),
            el("span", {}, "Vegetarian")
          ),
          buildField("Cost tier", "bank-editor-cost", p.costTier, "e.g. 1, 2, 3"),
          buildField("Complexity", "bank-editor-complexity", p.complexity, "e.g. Easy, Medium")
        ),
        el(
          "div",
          { className: "bank-editor-footer" },
          el(
            "button",
            {
              type: "button",
              className: "btn btn-secondary",
              onclick: (e) => e.target.closest(".bank-editor-overlay").remove(),
            },
            "Cancel"
          ),
          el("button", { type: "submit", className: "btn btn-primary" }, "Save")
        )
      )
    )
  );

  document.body.appendChild(overlay);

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

  const getVal = (id) => {
    const el = overlay.querySelector(id);
    return el ? el.value.trim() : "";
  };

  const name = getVal("#bank-editor-name");
  if (!name) return showError("Plate name is required.");
  
  const mealRegular = getVal("#bank-editor-meal-regular");
  if (!mealRegular) return showError("Regular meal is required.");

  const platePayload = {
    name,
    base: getVal("#bank-editor-base"),
    family: getVal("#bank-editor-family"),
    protein: getVal("#bank-editor-protein"),
    carb: getVal("#bank-editor-carb"),
    meal: mealRegular,
    hipMeal: getVal("#bank-editor-meal-hip"),
    costTier: getVal("#bank-editor-cost"),
    complexity: getVal("#bank-editor-complexity"),
    vegetarian: overlay.querySelector("#bank-editor-vegetarian").checked,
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
  initMobileInputTweaks(); // Global utility
  bootBank();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", startBank);
} else {
  startBank();
}