// validateMenu.js
// Pure-function migration of Set1's validateMenuServer + validateMenuForProgram_.
//
// Export:
//   validateMenu({ settings, platesREG, platesHIP, menu })
//
// Validates:
//   - slot rules
//   - cooldown rules
//   - unique base/week
//   - unique plate/week
//   - global uniqueness (non-snack1)
//   - existence of plate in the Bank
//
// Throws descriptive errors exactly like Set1.
//

import { plateAllowedForSlot, getMealKeyFromSlot } from "./rules.js";
import { buildHistoryMaps, getCurrentWeek, isPlateEligibleByCooldown } from "./history.js";

/**
 * Normalize input rows.
 */
function normalizeMenu(menu) {
  if (!Array.isArray(menu)) throw new Error("Menu must be an array.");
  return menu.map(r => ({
    dayIndex: Number(r.dayIndex) || 1,
    dayLabel: r.dayLabel || `Day ${Number(r.dayIndex) || 1}`,
    slot: r.slot,
    regularPlateName: r.regularPlateName || "",
    hipPlateName: r.hipPlateName || "",
    isOff: !!r.isOff
  }));
}

/**
 * Validate menu for one program (REG or HIP)
 */
function validateForProgram({ menu, program, settings, plates }) {
  const isHip = program === "HIP";

  // Build lookup
  const plateByName = {};
  plates.forEach(p => { plateByName[p.name] = p; });

  const days = settings.days;
  const slots = settings.slots;

  const hist = buildHistoryMaps(plates);
  const currentWeek = getCurrentWeek(plates);

  const usedBasesByMeal = {};
  const usedPlatesByMeal = {};
  ["breakfast", "lunch", "dinner", "snack1", "snack2", "other"].forEach(k => {
    usedBasesByMeal[k] = new Set();
    usedPlatesByMeal[k] = new Set();
  });
  const usedGlobal = new Set();

  // Sort menu
  const slotIndex = {};
  slots.forEach((s, i) => slotIndex[s] = i);
  const sorted = menu.slice().sort((a, b) => {
    const da = a.dayIndex - b.dayIndex;
    if (da !== 0) return da;
    return (slotIndex[a.slot] ?? 999) - (slotIndex[b.slot] ?? 999);
  });

  for (const row of sorted) {
    if (row.isOff) continue;

    const name = isHip ? row.hipPlateName : row.regularPlateName;
    if (!name) continue;

    const plate = plateByName[name];
    if (!plate) {
      throw new Error(
        `Menu error (${program}): plate "${name}" ( ${row.dayLabel} – ${row.slot} ) not found or inactive.`
      );
    }

    if (!plateAllowedForSlot(plate, row.slot, program, settings)) {
      throw new Error(
        `Menu error (${program}): "${name}" is not allowed in ${row.slot} on ${row.dayLabel} (meal/veg rule).`
      );
    }

    const mealKey = getMealKeyFromSlot(row.slot);
    const rawCfg = settings.perMeal[mealKey] || {};
    const mealCfg = {
      cooldownWeeks: rawCfg.cooldownWeeks || 0,
      rotateByBase: !!rawCfg.rotateByBase,
      uniqueByBaseInWeek: mealKey === "snack1" ? false : !!rawCfg.uniqueByBaseInWeek
    };

    if (!isPlateEligibleByCooldown(plate, row.slot, settings, currentWeek, hist)) {
      throw new Error(
        `Menu error (${program}): "${name}" in ${row.slot} on ${row.dayLabel} violates cooldown for ${mealKey}.`
      );
    }

    const base = plate.base || "";
    if (mealKey !== "snack1") {
      if (mealCfg.uniqueByBaseInWeek) {
        if (usedBasesByMeal[mealKey].has(base)) {
          throw new Error(
            `Menu error (${program}): base "${base}" repeated for ${mealKey} in the same week ( ${row.dayLabel} – ${row.slot} ).`
          );
        }
        usedBasesByMeal[mealKey].add(base);
      } else {
        if (usedPlatesByMeal[mealKey].has(name)) {
          throw new Error(
            `Menu error (${program}): plate "${name}" repeated for ${mealKey} in the same week ( ${row.dayLabel} – ${row.slot} ).`
          );
        }
        usedPlatesByMeal[mealKey].add(name);
      }

      if (usedGlobal.has(name)) {
        throw new Error(
          `Menu error (${program}): plate "${name}" is used multiple times this week ( ${row.dayLabel} – ${row.slot} ).`
        );
      }
      usedGlobal.add(name);
    }
  }

  return true;
}

export function validateMenu({ settings, platesREG, platesHIP, menu }) {
  const norm = normalizeMenu(menu);
  validateForProgram({ menu: norm, program: "REG", settings, plates: platesREG });
  validateForProgram({ menu: norm, program: "HIP", settings, plates: platesHIP });
  return true;
}
