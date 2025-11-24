// settings.js
// Read-only view of backend settings for now

function setStatus(message) {
  const el = document.getElementById("status");
  if (el) el.textContent = message;
}

function booleanLabel(value) {
  return value ? "Enabled" : "Disabled";
}

function renderSettings(settings) {
  const card = document.getElementById("settings-card");
  if (!card) return;

  const daysEl = document.getElementById("settings-days");
  const slotsEl = document.getElementById("settings-slots");
  const regMeatBEl = document.getElementById("settings-reg-meat-b");
  const regParityEl = document.getElementById("settings-reg-parity");
  const regFamilyEl = document.getElementById("settings-reg-family");
  const hipMeatBEl = document.getElementById("settings-hip-meat-b");
  const hipFamilyEl = document.getElementById("settings-hip-family");

  if (daysEl) daysEl.textContent = settings.days ?? "–";
  if (slotsEl) slotsEl.textContent = (settings.slots || []).join(", ") || "–";

  if (regMeatBEl) {
    regMeatBEl.textContent = booleanLabel(!!settings.allowMeatInLunchB);
  }
  if (regParityEl) {
    regParityEl.textContent = booleanLabel(!!settings.limitProtein2Days);
  }
  if (regFamilyEl) {
    regFamilyEl.textContent = booleanLabel(
      !!settings.regAvoidSameFamilyConsecutiveDays
    );
  }
  if (hipMeatBEl) {
    hipMeatBEl.textContent = booleanLabel(!!settings.hipAllowMeatInLunchB);
  }
  if (hipFamilyEl) {
    hipFamilyEl.textContent = booleanLabel(
      !!settings.hipAvoidSameFamilyConsecutiveDays
    );
  }

  card.hidden = false;
}

async function loadSettings() {
  setStatus("Loading settings...");
  const settings = await apiGet("getSettings");
  setStatus("Settings loaded.");
  renderSettings(settings);
}

async function bootSettings() {
  try {
    await loadSettings();
  } catch (err) {
    console.error(err);
    setStatus("Error: " + (err.message || err));
  }
}

document.addEventListener("DOMContentLoaded", bootSettings);
