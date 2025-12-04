// eligibleMap.js
// Pure-function migration of Set1's eligible map engine.
//
// Export:
//   buildEligibleMap({ settings, platesREG, platesHIP, menuFromUi })
//
// Behavior:
//   For every day × slot × program (REG/HIP), return the list of eligible plates
//   considering:
//     - Allowed slot rules
//     - Cooldown
//     - Unique base/week
//     - Unique plate/week
//     - Global uniqueness (for all non-snack1 slots)
//   Excludes the plate already assigned in that cell only for "used" checks.
//   Matches Set1's state->eligibleMap server logic.
//

import { plateAllowedForSlot, getMealKeyFromSlot } from "./rules.js";
import { buildHistoryMaps, getCurrentWeek, isPlateEligibleByCooldown } from "./history.js";
import { deepClone } from "./utils.js";

function normalizeMenuRow(r) {
  return {
    dayIndex: Number(r.dayIndex) || 1,
    dayLabel: r.dayLabel || `Day ${Number(r.dayIndex) || 1}`,
    slot: r.slot,
    regularPlateName: r.regularPlateName || "",
    hipPlateName: r.hipPlateName || "",
    isOff: !!r.isOff
  };
}

function normalizeMenu(menuFromUi) {
  return Array.isArray(menuFromUi)
    ? menuFromUi.map(normalizeMenuRow)
    : [];
}

/**
 * Build usedBase/usedPlate/usedGlobal maps from all cells EXCEPT the one we're querying.
 */
function buildUsageMaps({ menu, program, targetDay, targetSlot, settings }) {
  const usedBasesByMeal = {};
  const usedPlatesByMeal = {};
  ["breakfast", "lunch", "dinner", "snack1", "snack2", "other"].forEach(k => {
    usedBasesByMeal[k] = new Set();
    usedPlatesByMeal[k] = new Set();
  });
  const usedGlobal = new Set();

  // build plate lookup
  const plateNameKey = program === "HIP" ? "hipPlateName" : "regularPlateName";

  menu.forEach(row => {
    if (row.isOff) return;
    // skip current day+slot
    if (row.dayIndex === targetDay && row.slot === targetSlot) return;

    const name = row[plateNameKey];
    if (!name) return;

    const mealKey = getMealKeyFromSlot(row.slot);
    const base = row.base || null; // but we don't know plate.base here
    // we'll allow checking global uniqueness strictly by name,
    // and per-meal uniqueness by name.
    usedGlobal.add(name);

    // base-level uniqueness is applied once we know plate.base during eligibility filtering.
    usedPlatesByMeal[mealKey].add(name);
  });

  return { usedBasesByMeal, usedPlatesByMeal, usedGlobal };
}

/**
 * For each program (REG/HIP), each day, each slot:
 *   produce eligible plate list
 */
function buildEligibleListForSlot({
  menu,
  plates,
  settings,
  program,
  dayIndex,
  slot,
  currentWeek,
  historyMaps
}) {
  const plateNameKey = program === "HIP" ? "hipPlateName" : "regularPlateName";

  const targetRow = menu.find(r => r.dayIndex === dayIndex && r.slot === slot) || null;
  const currentName = targetRow ? targetRow[plateNameKey] : "";

  const mealKey = getMealKeyFromSlot(slot);
  const rawCfg = settings.perMeal[mealKey] || {};
  const mealCfg = {
    cooldownWeeks: rawCfg.cooldownWeeks || 0,
    rotateByBase: !!rawCfg.rotateByBase,
    uniqueByBaseInWeek: mealKey === "snack1" ? false : !!rawCfg.uniqueByBaseInWeek
  };

  const { usedBasesByMeal, usedPlatesByMeal, usedGlobal } = buildUsageMaps({
    menu,
    program,
    targetDay: dayIndex,
    targetSlot: slot,
    settings
  });

  // build lookup by name for base info
  const plateByName = {};
  plates.forEach(p => {
    if (p && p.name) plateByName[p.name] = p;
  });

  let eligible = [];

  for (const p of plates) {
    const name = p.name;
    const base = p.base || "";

    // slot rules
    if (!plateAllowedForSlot(p, slot, program, settings)) continue;
    // cooldown
    if (!isPlateEligibleByCooldown(p, slot, settings, currentWeek, historyMaps)) continue;

    // uniqueness checks
    // snack1 has no week-level constraints
    if (mealKey !== "snack1") {
      // global uniqueness
      if (usedGlobal.has(name) && name !== currentName) continue;

      const usedPlateSet = usedPlatesByMeal[mealKey];
      if (usedPlateSet.has(name) && name !== currentName) continue;

      if (mealCfg.uniqueByBaseInWeek) {
        // base uniqueness
        // must check other used bases for this mealKey
        // but we do not have other used bases => must derive from usedPlatesByMeal
        // Actually we need plate.base to fill usedBasesByMeal. We'll recalc here:
        // We'll rebuild usedBasesByMeal using actual plates:
        // But simpler approach: compute used bases here on the fly.
        // usedBasesByMeal was constructed empty, so let's derive from usedPlatesByMeal.
        // Let's do that:
        // Build dynamic set for used bases for this mealKey:
        const usedBasesSet = new Set();
        for (const usedPlateName of usedPlatesByMeal[mealKey]) {
          const up = plateByName[usedPlateName];
          if (up && up.base) usedBasesSet.add(up.base);
        }
        if (usedBasesSet.has(base) && name !== currentName) continue;
      }
    }

    eligible.push({
      name: p.name,
      base: p.base || "",
      family: p.family || "",
      protein: p.protein || "",
      vegetarian: !!p.vegetarian
    });
  }

  eligible.sort((a, b) => a.name.localeCompare(b.name));
  return eligible;
}

export function buildEligibleMap({ settings, platesREG, platesHIP, menuFromUi }) {
  const menu = normalizeMenu(menuFromUi);

  const days = settings.days;
  const slots = settings.slots;

  const histREG = buildHistoryMaps(platesREG);
  const histHIP = buildHistoryMaps(platesHIP);

  const currentWeekREG = getCurrentWeek(platesREG);
  const currentWeekHIP = getCurrentWeek(platesHIP);

  const map = { REG: {}, HIP: {} };

  for (let d = 1; d <= days; d++) {
    map.REG[d] = {};
    map.HIP[d] = {};
    for (const slot of slots) {
      map.REG[d][slot] = buildEligibleListForSlot({
        menu,
        plates: platesREG,
        settings,
        program: "REG",
        dayIndex: d,
        slot,
        currentWeek: currentWeekREG,
        historyMaps: histREG
      });
      map.HIP[d][slot] = buildEligibleListForSlot({
        menu,
        plates: platesHIP,
        settings,
        program: "HIP",
        dayIndex: d,
        slot,
        currentWeek: currentWeekHIP,
        historyMaps: histHIP
      });
    }
  }

  return map;
}
