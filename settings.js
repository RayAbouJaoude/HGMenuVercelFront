// settings.js
// Settings page: edit days, profile flags, per-meal rules, and Lunch A ceilings.

let settingsState = null;
let settingsControlsWired = false;

// --- UTILS ---

function setStatus(message) {
  const el = document.getElementById("status");
  if (el) {
    el.textContent = message || "";
  }
}

function showSettingsError(message) {
  const el = document.getElementById("settings-error");
  if (!el) return;
  if (!message) {
    el.hidden = true;
    el.textContent = "";
  } else {
    el.hidden = false;
    el.textContent = message;
  }
}

// --- RENDER FORM ---

function renderSettingsForm(s) {
  if (!s) return;

  showSettingsError("");

  const daysInput = document.getElementById("settings-days");
  const slotsTextarea = document.getElementById("settings-slots"); // no longer present, kept for safety

  if (daysInput) {
    daysInput.value = s.days != null ? s.days : 6;
  }

  // Slots are now fixed, but if the textarea still exists somewhere, keep it in sync.
  if (slotsTextarea) {
    const slots = Array.isArray(s.slots) && s.slots.length ? s.slots : [];
    slotsTextarea.value = slots.join("\n");
  }

  // Regular flags
  const regAllowMeat = document.getElementById("settings-reg-allowMeatInLunchB");
  if (regAllowMeat) {
    regAllowMeat.checked = !!s.allowMeatInLunchB;
  }

  // HIP flags
  const hipAllowMeat = document.getElementById("settings-hip-allowMeatInLunchB");
  if (hipAllowMeat) {
    hipAllowMeat.checked = !!s.hipAllowMeatInLunchB;
  }

  // Per-meal rules
  const per = s.perMeal || {};

  function applyPerMeal(key, idKey) {
    const cfg = per[key] || {};
    const cooldownEl = document.getElementById(`pm-${idKey}-cooldown`);
    const rotateEl = document.getElementById(`pm-${idKey}-rotateByBase`);
    const uniqueEl = document.getElementById(`pm-${idKey}-uniqueByBaseInWeek`);

    if (cooldownEl) {
      cooldownEl.value = cfg.cooldownWeeks != null ? cfg.cooldownWeeks : 0;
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
  applyPerMeal("snack1", "snack1");
  applyPerMeal("snack2", "snack2");
  applyPerMeal("other", "other");

  // Lunch A protein ceilings
  const caps = s.lunchAProteinCaps || {};
  const capsEnabledEl = document.getElementById("settings-lunchA-proteinCapsEnabled");
  const chickenEl = document.getElementById("settings-lunchA-chickenMax");
  const beefEl = document.getElementById("settings-lunchA-beefMax");
  const fishShrimpEl = document.getElementById("settings-lunchA-fishShrimpMax");

  if (capsEnabledEl) {
    capsEnabledEl.checked = !!caps.enabled;
  }
  if (chickenEl) {
    chickenEl.value = caps.chickenMax != null ? caps.chickenMax : 3;
  }
  if (beefEl) {
    beefEl.value = caps.beefMax != null ? caps.beefMax : 2;
  }
  if (fishShrimpEl) {
    fishShrimpEl.value = caps.fishShrimpMax != null ? caps.fishShrimpMax : 1;
  }
}

// --- READ FORM → SETTINGS OBJECT ---

function readSettingsFromForm() {
  const daysInput = document.getElementById("settings-days");

  const days = daysInput ? Number(daysInput.value) || 6 : 6;

  // Keep existing slots (no longer editable in UI)
  const existingSlots =
    settingsState && Array.isArray(settingsState.slots)
      ? settingsState.slots.slice()
      : [];

  const slots = existingSlots;

  const regAllowMeat = document.getElementById(
    "settings-reg-allowMeatInLunchB"
  );

  const hipAllowMeat = document.getElementById(
    "settings-hip-allowMeatInLunchB"
  );

  function readPerMeal(key, idKey) {
    const cooldownEl = document.getElementById(`pm-${idKey}-cooldown`);
    const rotateEl = document.getElementById(`pm-${idKey}-rotateByBase`);
    const uniqueEl = document.getElementById(
      `pm-${idKey}-uniqueByBaseInWeek`
    );

    return {
      cooldownWeeks: cooldownEl ? Number(cooldownEl.value) || 0 : 0,
      rotateByBase: !!(rotateEl && rotateEl.checked),
      uniqueByBaseInWeek: !!(uniqueEl && uniqueEl.checked),
    };
  }

  const perMeal = {
    breakfast: readPerMeal("breakfast", "breakfast"),
    lunch: readPerMeal("lunch", "lunch"),
    dinner: readPerMeal("dinner", "dinner"),
    snack1: readPerMeal("snack1", "snack1"),
    snack2: readPerMeal("snack2", "snack2"),
    other: readPerMeal("other", "other"),
  };

  const capsEnabledEl = document.getElementById(
    "settings-lunchA-proteinCapsEnabled"
  );
  const chickenEl = document.getElementById("settings-lunchA-chickenMax");
  const beefEl = document.getElementById("settings-lunchA-beefMax");
  const fishShrimpEl = document.getElementById(
    "settings-lunchA-fishShrimpMax"
  );

  const lunchAProteinCaps = {
    enabled: !!(capsEnabledEl && capsEnabledEl.checked),
    chickenMax: chickenEl ? Number(chickenEl.value) || 0 : 0,
    beefMax: beefEl ? Number(beefEl.value) || 0 : 0,
    fishShrimpMax: fishShrimpEl ? Number(fishShrimpEl.value) || 0 : 0,
  };

  return {
    days,
    slots,
    allowMeatInLunchB: !!(regAllowMeat && regAllowMeat.checked),
    hipAllowMeatInLunchB: !!(hipAllowMeat && hipAllowMeat.checked),
    perMeal,
    lunchAProteinCaps,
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

// --- LOAD / SAVE API ---

async function loadSettings() {
  setStatus("Loading settings...");
  showSettingsError("");
  const settings = await apiGet("getSettings");
  settingsState = settings;
  renderSettingsForm(settingsState);
  setStatus("Settings loaded.");
}

async function saveSettings(settings) {
  setStatus("Saving settings...");
  showSettingsError("");
  await apiPost("saveSettings", settings);
  settingsState = settings;
  setStatus("Settings saved.");
}

// --- BUTTON HANDLERS ---

async function handleSettingsSave() {
  try {
    showSettingsError("");
    const updated = readSettingsFromForm();
    await saveSettings(updated);
  } catch (err) {
    console.error(err);
    showSettingsError("Failed to save settings: " + (err.message || err));
    setStatus("Error while saving.");
  }
}

async function handleSettingsRevert() {
  try {
    showSettingsError("");
    if (!settingsState) {
      await loadSettings();
    } else {
      renderSettingsForm(settingsState);
      setStatus("Reverted unsaved changes.");
    }
  } catch (err) {
    console.error(err);
    showSettingsError("Failed to revert settings: " + (err.message || err));
  }
}

// --- BOOT ---

async function bootSettings() {
  try {
    wireSettingsControls();
    await loadSettings();
  } catch (err) {
    console.error(err);
    showSettingsError("Error loading settings: " + (err.message || err));
    setStatus("Error loading settings.");
  }
}

document.addEventListener("DOMContentLoaded", () => {
  bootSettings();
});
