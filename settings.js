// settings.js
// Settings page: edit days, slots, profile flags and per-meal rules.

let settingsState = null;
let settingsControlsWired = false;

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


function setStatus(message) {
  const el = document.getElementById("status");
  if (el) el.textContent = message;
}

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

function parseSlotsFromTextarea(text) {
  if (!text) return [];
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function readSettingsFromForm() {
  const daysInput = document.getElementById("settings-days");

  const days = daysInput ? Number(daysInput.value) || 6 : 6;

  // Keep the existing slots from the last loaded settings
  // so they can't be edited from the UI.
  const slots =
    settingsState &&
    Array.isArray(settingsState.slots) &&
    settingsState.slots.length
      ? settingsState.slots
      : ["Breakfast", "Lunch A", "Lunch B", "Dinner", "Snack1", "Snack2"];

  const regAllowMeat = document.getElementById(
    "settings-reg-allowMeatInLunchB"
  );

  const hipAllowMeat = document.getElementById(
    "settings-hip-allowMeatInLunchB"
  );

  const limEnabled = document.getElementById("settings-lunch-limits-enabled");
  const limChicken = document.getElementById("settings-limit-chicken");
  const limBeef = document.getElementById("settings-limit-beef");
  const limFish = document.getElementById("settings-limit-fish");

  const lunchAProteinLimits = {
    enabled: !!(limEnabled && limEnabled.checked),
    chicken: limChicken ? Number(limChicken.value) : 3,
    beef: limBeef ? Number(limBeef.value) : 2,
    fish: limFish ? Number(limFish.value) : 1, // Covers Fish OR Shrimp
  };

  return {
    days,
    slots,
    allowMeatInLunchB: !!(regAllowMeat && regAllowMeat.checked),
    hipAllowMeatInLunchB: !!(hipAllowMeat && hipAllowMeat.checked),
    lunchAProteinLimits, // <--- ADD THIS
    perMeal,
  };

  function readPerMeal(key, idKey) {
    const cooldownEl = document.getElementById(
      `pm-${idKey}-cooldown`
    );
    const rotateEl = document.getElementById(
      `pm-${idKey}-rotateByBase`
    );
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
    snack2: readPerMeal("snack2", "snack2"),
  };

  return {
    days,
    slots,
    allowMeatInLunchB: !!(regAllowMeat && regAllowMeat.checked),
    hipAllowMeatInLunchB: !!(hipAllowMeat && hipAllowMeat.checked),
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
  try {
    showSettingsError("");

    const saveBtn = document.getElementById("settings-save");
    const revertBtn = document.getElementById("settings-revert");
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.textContent = "Saving...";
    }
    if (revertBtn) {
      revertBtn.disabled = true;
    }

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
    showSettingsError(
      err && err.message
        ? err.message
        : "Error saving settings. Please try again."
    );
    setStatus("Error saving settings.");
  } finally {
    const saveBtn = document.getElementById("settings-save");
    const revertBtn = document.getElementById("settings-revert");
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = "Save settings";
    }
    if (revertBtn) {
      revertBtn.disabled = false;
    }
  }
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
