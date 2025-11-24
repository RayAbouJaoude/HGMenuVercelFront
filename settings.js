// settings.js
// Settings page – read-only snapshot for this step

function setStatus(message) {
  const el = document.getElementById("status");
  if (el) el.textContent = message;
}

function boolLabel(v) {
  return v ? "On" : "Off";
}

function renderSettings(settings) {
  const card = document.getElementById("settings-card");
  if (!card) return;

  const days = settings.days ?? 6;
  const slots = Array.isArray(settings.slots) && settings.slots.length
    ? settings.slots
    : ["Breakfast", "Lunch A", "Lunch B", "Dinner", "Snack1", "Snack2"];

  document.getElementById("settings-days").textContent = String(days);
  document.getElementById("settings-slots").textContent = slots.join(", ");

  document.getElementById("settings-reg-meat-b").textContent =
    boolLabel(!!settings.allowMeatInLunchB);
  document.getElementById("settings-reg-parity").textContent =
    boolLabel(!!settings.limitProtein2Days);
  document.getElementById("settings-reg-family").textContent =
    boolLabel(!!settings.regAvoidSameFamilyConsecutiveDays);

  document.getElementById("settings-hip-meat-b").textContent =
    boolLabel(!!settings.hipAllowMeatInLunchB);
  document.getElementById("settings-hip-family").textContent =
    boolLabel(!!settings.hipAvoidSameFamilyConsecutiveDays);

  card.hidden = false;
}

async function loadSettings() {
  setStatus("Loading settings from backend...");
  const settings = await apiGet("getSettings");
  renderSettings(settings);
  setStatus("Settings loaded.");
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
