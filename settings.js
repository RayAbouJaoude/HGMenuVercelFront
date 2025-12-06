// settings.js
// Settings page: edit days, slots, profile flags and per-meal rules.

let settingsState = null;
let settingsControlsWired = false;


function showSettingsError(msg) {
  const el = document.getElementById("settings-error");
  if (el) {
    el.textContent = msg || "";
  }
}

// --- RENDER ---

function renderSettingsForm(s) {
  if (!s) return;

  showSettingsError("");

  const daysInput = document.getElementById("settings-days");

  if (daysInput) {
    daysInput.value = s.days != null ? s.days : 6;
  }

  // Regular profile flags
  const regAllowMeat = document.getElementById(
    "settings-reg-allowMeatInLunchB"
  );

  if (regAllowMeat) regAllowMeat.checked = !!s.allowMeatInLunchB;

  // HIP flags
  const hipAllowMeat = document.getElementById(
    "settings-hip-allowMeatInLunchB"
  );

  // Lunch A Limits
  const lim = s.lunchAProteinLimits || {};
  const limEnabled = document.getElementById("settings-lunch-limits-enabled");
  const limChicken = document.getElementById("settings-limit-chicken");
  const limBeef = document.getElementById("settings-limit-beef");
  const limFish = document.getElementById("settings-limit-fish");

  if (limEnabled) limEnabled.checked = !!lim.enabled;
  if (limChicken) limChicken.value = lim.chicken != null ? lim.chicken : 3;
  if (limBeef) limBeef.value = lim.beef != null ? lim.beef : 2;
  if (limFish) limFish.value = lim.fish != null ? lim.fish : 1;
  if (hipAllowMeat)
    hipAllowMeat.checked = !!s.hipAllowMeatInLunchB;

  // Per-meal
  const per = s.perMeal || {};

  function applyPerMeal(key, idKey) {
    const cfg = per[key] || {};
    const cooldownEl = document.getElementById(
      `pm-${idKey}-cooldown`
    );
    const rotateEl = document.getElementById(
      `pm-${idKey}-rotateByBase`
    );
    const uniqueEl = document.getElementById(
      `pm-${idKey}-uniqueByBaseInWeek`
    );

    if (cooldownEl) {
      cooldownEl.value =
        cfg.cooldownWeeks != null ? cfg.cooldownWeeks : 0;
    }
    if (rotateEl) {
      rotateEl.checked = !!cfg.rotateByBase;
    }
    if (uniqueEl) {
      uniqueEl.checked = !!cfg.uniqueByBaseInWeek;
    }
  }

  applyPerMeal("breakfast", "breakfast");
  applyPerMeal("lunch", "lunch");
  applyPerMeal("dinner", "dinner");
  applyPerMeal("snack2", "snack2");
}

// --- READ FORM → SETTINGS OBJECT ---

function readSettingsFromForm() {
  const daysInput = document.getElementById("settings-days");
  const days = daysInput ? Number(daysInput.value) || 6 : 6;

  // Keep the existing slots from the last loaded settings
  const slots =
    settingsState &&
    Array.isArray(settingsState.slots) &&
    settingsState.slots.length
      ? settingsState.slots
      : ["Breakfast", "Lunch A", "Lunch B", "Dinner", "Snack1", "Snack2"];

  const regAllowMeat = document.getElementById("settings-reg-allowMeatInLunchB");
  const hipAllowMeat = document.getElementById("settings-hip-allowMeatInLunchB");

  // Helper to read per-meal inputs
  function readPerMeal(key, idKey) {
    const cooldownEl = document.getElementById(`pm-${idKey}-cooldown`);
    const rotateEl = document.getElementById(`pm-${idKey}-rotateByBase`);
    const uniqueEl = document.getElementById(`pm-${idKey}-uniqueByBaseInWeek`);

    return {
      cooldownWeeks: cooldownEl ? Number(cooldownEl.value) || 0 : 0,
      rotateByBase: !!(rotateEl && rotateEl.checked),
      uniqueByBaseInWeek: !!(uniqueEl && uniqueEl.checked),
    };
  }

  // 1. DEFINE perMeal object FIRST
  const perMeal = {
    breakfast: readPerMeal("breakfast", "breakfast"),
    lunch: readPerMeal("lunch", "lunch"),
    dinner: readPerMeal("dinner", "dinner"),
    snack2: readPerMeal("snack2", "snack2"),
  };

  // 2. DEFINE limits object
  const limEnabled = document.getElementById("settings-lunch-limits-enabled");
  const limChicken = document.getElementById("settings-limit-chicken");
  const limBeef = document.getElementById("settings-limit-beef");
  const limFish = document.getElementById("settings-limit-fish");

  const lunchAProteinLimits = {
    enabled: !!(limEnabled && limEnabled.checked),
    chicken: limChicken ? Number(limChicken.value) : 3,
    beef: limBeef ? Number(limBeef.value) : 2,
    fish: limFish ? Number(limFish.value) : 1,
  };

  // 3. RETURN everything at once
  return {
    days,
    slots,
    allowMeatInLunchB: !!(regAllowMeat && regAllowMeat.checked),
    hipAllowMeatInLunchB: !!(hipAllowMeat && hipAllowMeat.checked),
    lunchAProteinLimits,
    perMeal, 
  };
}

// --- CONTROLS ---

function wireSettingsControls() {
  if (settingsControlsWired) return;
  settingsControlsWired = true;

  const saveBtn = document.getElementById("settings-save");
  const revertBtn = document.getElementById("settings-revert");

  if (saveBtn) {
    saveBtn.addEventListener("click", handleSettingsSave);
  }
  if (revertBtn) {
    revertBtn.addEventListener("click", handleSettingsRevert);
  }
}

// --- LOAD ---

async function loadSettings() {
  setStatus("Loading settings...");
  showSettingsError("");
  const settings = await apiGet("getSettings");
  settingsState = settings;
  renderSettingsForm(settingsState);
  setStatus("Settings loaded.");
}

// --- BUTTON HANDLERS ---

async function handleSettingsSave() {
  // Use shared withButtonBusy helper
  await withButtonBusy("settings-save", "Saving...", async () => {
    try {
      showSettingsError("");
      const revertBtn = document.getElementById("settings-revert");
      if (revertBtn) revertBtn.disabled = true;

      const newSettings = readSettingsFromForm();
      setStatus("Saving settings...");

      const normalized = await apiPost("saveSettings", {
        settings: newSettings,
      });

      settingsState = normalized;
      renderSettingsForm(settingsState);
      setStatus("Settings saved.");
    } catch (err) {
      console.error(err);
      showSettingsError(err && err.message ? err.message : "Error saving settings.");
      setStatus("Error saving settings.");
    } finally {
      const revertBtn = document.getElementById("settings-revert");
      if (revertBtn) revertBtn.disabled = false;
    }
  });
}

function handleSettingsRevert() {
  if (!settingsState) {
    return;
  }
  renderSettingsForm(settingsState);
  showSettingsError("");
  setStatus("Changes reverted to last saved settings.");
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

document.addEventListener("DOMContentLoaded", () => {
  setupMobileInputTweaks();
  bootSettings();
});