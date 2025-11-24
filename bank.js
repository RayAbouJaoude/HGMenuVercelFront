// bank.js
// Plate bank page – read-only list for this step

let bankState = null;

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

    listEl.appendChild(item);
  });
}

async function loadBankState() {
  setStatus("Loading plate bank from Google Sheets...");
  const state = await apiGet("state");
  bankState = state;
  setStatus("Loaded.");
  renderBankSummary(bankState);
  renderBankList(bankState);
}

async function bootBank() {
  try {
    await loadBankState();
  } catch (err) {
    console.error(err);
    setStatus("Error: " + (err.message || err));
  }
}

document.addEventListener("DOMContentLoaded", bootBank);
