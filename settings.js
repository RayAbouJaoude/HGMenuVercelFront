// settings.js
// Settings page: edit days, slots, profile flags and per-meal rules.
// Uses shared api.js helpers (apiGet / apiPost).

let settingsState = null;
let settingsControlsWired = false;

function setStatus(message) {
  const el = document.getElementById("status");
  if (el) el.textContent = message;
}

// --- RENDERING ---

function renderSettingsForm(settings) {
  if (!settings) return;
  settingsState = settings;

  const daysInput = document.getElementById("settings-days");
  if (daysInput) {
    daysInput.value = settings.days != null ? settings.days : "";
  }

  const slotsTextarea = document.getElementById("settings-slots");
  if (slotsTextarea) {
    const slots = Array.isArray(settings.slots) ? settings.slots : [];
    slotsTextarea.value = slots.join("\n");
  }

  // Regular profile flags
  const allowMeatInLunchB = document.getElementById("settings-allowMeatInLunchB");
  if (allowMeatInLunchB) {
    allowMeatInLunchB.checked = !!settings.allowMeatInLunchB;
  }

  const limitProtein2Days = document.getElementById("settings-limitProtein2Days");
  if (limitProtein2Days) {
    limitProtein2Days.checked = !!settings.limitProtein2Days;
  }

  const regAvoidSameFamily = document.getElementById(
    "settings-regAvoidSameFamilyConsecutiveDays"
  );
  if (regAvoidSameFamily) {
    regAvoidSameFamily.checked = !!settings.regAvoidSameFamilyConsecutiveDays;
  }

  // HIP profile flags
  const hipAllowMeatInLunchB = document.getElementById("settings-hipAllowMeatInLunchB");
  if (hipAllowMeatInLunchB) {
    hipAllowMeatInLunchB.checked = !!settings.hipAllowMeatInLunchB;
  }

  const hipAvoidSameFamily = document.getElementById(
    "settings-hipAvoidSameFamilyConsecutiveDays"
  );
  if (hipAvoidSameFamily) {
    hipAvoidSameFamily.checked = !!settings.hipAvoidSameFamilyConsecutiveDays;
  }

  // Per-meal rules
  const perMeal = settings.perMeal || {};
  const mealKeys = ["breakfast", "lunch", "dinner", "snack1", "snack2"];

  mealKeys.forEach((key) => {
    const cfg = perMeal[key] || {};
    const prefix = `settings-meal-${key}`;

    const cooldownEl = document.getElementById(`${prefix}-cooldownWeeks`);
    if (cooldownEl) {
      const v =
        cfg.cooldownWeeks === 0 || cfg.cooldownWeeks
          ? cfg.cooldownWeeks
          : 0;
      cooldownEl.value = v;
    }

    const rotateEl = document.getElementById(`${prefix}-rotateByBase`);
    if (rotateEl) {
      rotateEl.checked = !!cfg.rotateByBase;
    }

    const uniqueEl = document.getElementById(`${prefix}-uniqueByBaseInWeek`);
    if (uniqueEl) {
      uniqueEl.checked = !!cfg.uniqueByBaseInWeek;
    }
  });
}

// --- LOAD & SAVE ---

async function loadSettings() {
  setStatus("Loading settings...");
  try {
    const data = await apiGet("getSettings");
    renderSettingsForm(data);
    setStatus("Settings loaded.");
  } catch (err) {
    console.error(err);
    setStatus("Error loading settings: " + (err.message || err));
  }
}

function readSettingsFromForm() {
  const getInt = (id) => {
    const el = document.getElementById(id);
    if (!el) return 0;
    const n = parseInt(el.value, 10);
    return Number.isNaN(n) ? 0 : n;
  };

  const daysEl = document.getElementById("settings-days");
  const days = daysEl ? getInt("settings-days") : 0;

  const slotsTextarea = document.getElementById("settings-slots");
  const slots = slotsTextarea
    ? slotsTextarea.value
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  const settings = {
    days,
    slots,
    allowMeatInLunchB: !!document.getElementById("settings-allowMeatInLunchB")?.checked,
    limitProtein2Days: !!document.getElementById("settings-limitProtein2Days")?.checked,
    regAvoidSameFamilyConsecutiveDays: !!document.getElementById(
      "settings-regAvoidSameFamilyConsecutiveDays"
    )?.checked,
    hipAllowMeatInLunchB: !!document.getElementById("settings-hipAllowMeatInLunchB")?.checked,
    hipAvoidSameFamilyConsecutiveDays: !!document.getElementById(
      "settings-hipAvoidSameFamilyConsecutiveDays"
    )?.checked,
    perMeal: {},
  };

  const mealKeys = ["breakfast", "lunch", "dinner", "snack1", "snack2"];

  mealKeys.forEach((key) => {
    const prefix = `settings-meal-${key}`;
    settings.perMeal[key] = {
      cooldownWeeks: getInt(`${prefix}-cooldownWeeks`),
      rotateByBase: !!document.getElementById(`${prefix}-rotateByBase`)?.checked,
      uniqueByBaseInWeek: !!document.getElementById(
        `${prefix}-uniqueByBaseInWeek`
      )?.checked,
    };
  });

  return settings;
}

async function handleSaveSettings() {
  try {
    setStatus("Saving settings...");
    const newSettings = readSettingsFromForm();
    const saved = await apiPost("saveSettings", { settings: newSettings });
    renderSettingsForm(saved);
    setStatus("Settings saved.");
  } catch (err) {
    console.error(err);
    setStatus("Error saving settings: " + (err.message || err));
  }
}

async function handleRevertSettings() {
  try {
    await loadSettings();
  } catch (err) {
    console.error(err);
    setStatus("Error reverting settings: " + (err.message || err));
  }
}

// --- WIRING ---

function wireSettingsControls() {
  if (settingsControlsWired) return;
  settingsControlsWired = true;

  const saveBtn = document.getElementById("settings-save");
  if (saveBtn) {
    saveBtn.addEventListener("click", (evt) => {
      evt.preventDefault();
      handleSaveSettings();
    });
  }

  const revertBtn = document.getElementById("settings-revert");
  if (revertBtn) {
    revertBtn.addEventListener("click", (evt) => {
      evt.preventDefault();
      handleRevertSettings();
    });
  }
}

// --- BOOT ---

async function bootSettings() {
  try {
    wireSettingsControls();
    await loadSettings();
  } catch (err) {
    console.error(err);
    setStatus("Error: " + (err.message || err));
  }
}

document.addEventListener("DOMContentLoaded", bootSettings);
