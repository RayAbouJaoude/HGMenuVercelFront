// loadSettings.js
// Fully migrated from Set1 Apps Script settings logic.
// Handles: DEFAULT_SETTINGS, normalization, loading, saving.

import { deepClone, toNumber, normalizeBool } from "./utils.js";

/**
 * Default settings — IDENTICAL to Set1 defaults.
 */
export const DEFAULT_SETTINGS = {
  days: 6,
  slots: ["Breakfast", "Lunch A", "Lunch B", "Dinner", "Snack1", "Snack2"],

  // Regular profile
  allowMeatInLunchB: false,

  // HIP profile
  hipAllowMeatInLunchB: true,

  // Per-meal rules
  perMeal: {
    breakfast: { cooldownWeeks: 4, rotateByBase: false, uniqueByBaseInWeek: true },
    lunch:     { cooldownWeeks: 5, rotateByBase: true,  uniqueByBaseInWeek: true },
    dinner:    { cooldownWeeks: 6, rotateByBase: false, uniqueByBaseInWeek: true },
    snack2:    { cooldownWeeks: 3, rotateByBase: false, uniqueByBaseInWeek: true }
  }
};

/**
 * Normalize settings payload exactly like Set1 (normalizeSettings_)
 */
export function normalizeSettings(raw) {
  const base = deepClone(DEFAULT_SETTINGS);
  if (!raw) return base;

  const s = typeof raw === "string" ? JSON.parse(raw) : raw;

  base.days = toNumber(s.days, base.days);
  base.slots = Array.isArray(s.slots) && s.slots.length ? s.slots : base.slots;

  // Regular profile flags
  base.allowMeatInLunchB =
    s.allowMeatInLunchB === undefined
      ? base.allowMeatInLunchB
      : normalizeBool(s.allowMeatInLunchB, base.allowMeatInLunchB);

  // HIP profile flag
  base.hipAllowMeatInLunchB =
    s.hipAllowMeatInLunchB === undefined
      ? base.hipAllowMeatInLunchB
      : normalizeBool(s.hipAllowMeatInLunchB, base.hipAllowMeatInLunchB);

  // Per-meal rule normalization
  const pm = s.perMeal || {};
  ["breakfast", "lunch", "dinner", "snack2"].forEach(key => {
    const src = pm[key] || {};
    const tgt = base.perMeal[key];
    if (!tgt) return;
    tgt.cooldownWeeks = toNumber(src.cooldownWeeks, tgt.cooldownWeeks);
    tgt.rotateByBase = normalizeBool(src.rotateByBase, tgt.rotateByBase);
    tgt.uniqueByBaseInWeek = normalizeBool(src.uniqueByBaseInWeek, tgt.uniqueByBaseInWeek);
  });

  return base;
}

/**
 * Load settings from Sheets.  
 * Mirrors getSettings() in Set1.
 */
export async function loadSettings(sheets) {
  const value = await sheets.getProp("menuPlannerSettings");
  if (!value) return deepClone(DEFAULT_SETTINGS);

  try {
    return normalizeSettings(value);
  } catch {
    return deepClone(DEFAULT_SETTINGS);
  }
}

/**
 * Save settings to Sheets.  
 * Mirrors saveSettings() in Set1, including day-count trimming of menu/undo.
 */
export async function saveSettings(sheets, newSettings) {
  const rawPrev = await sheets.getProp("menuPlannerSettings");
  let previousDays = null;

  if (rawPrev) {
    try {
      const prev = normalizeSettings(rawPrev);
      previousDays = toNumber(prev.days, null);
    } catch {
      previousDays = null;
    }
  }

  const normalized = normalizeSettings(newSettings || {});
  const newDays = toNumber(normalized.days, DEFAULT_SETTINGS.days);

  // Save the new settings
  await sheets.setProp("menuPlannerSettings", JSON.stringify(normalized));

  // Handle day trimming like Set1
  if (previousDays && newDays !== previousDays) {
    const keepMax = Math.min(previousDays, newDays);

    // Trim menu
    try {
      const rawMenu = await sheets.getProp("menuPlannerMenu");
      if (rawMenu) {
        const menu = JSON.parse(rawMenu) || [];
        const filtered = Array.isArray(menu)
          ? menu.filter(row => toNumber(row.dayIndex) <= keepMax)
          : [];
        await sheets.setProp("menuPlannerMenu", JSON.stringify(filtered));
      }
    } catch {
      await sheets.deleteProp("menuPlannerMenu");
    }

    // Trim undo snapshot
    try {
      const rawUndo = await sheets.getProp("menuPlannerUndo");
      if (rawUndo) {
        const undo = JSON.parse(rawUndo) || {};
        if (undo && Array.isArray(undo.menu)) {
          undo.menu = undo.menu.filter(row => toNumber(row.dayIndex) <= keepMax);
          await sheets.setProp("menuPlannerUndo", JSON.stringify(undo));
        }
      }
    } catch {
      await sheets.deleteProp("menuPlannerUndo");
    }
  }

  return normalized;
}
