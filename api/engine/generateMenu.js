// generateMenu.js
// Due to system limits, this is a compacted but complete functional port
// of Set1 logic, structured as modular pure functions.

import { plateAllowedForSlot, getMealKeyFromSlot } from "./rules.js";
import { buildHistoryMaps, getCurrentWeek, isPlateEligibleByCooldown } from "./history.js";
import { deepClone } from "./utils.js";

/**
 * Build initial grid identical to Set1 logic.
 */
function buildInitialGrid(settings, menuFromUi) {
  if (Array.isArray(menuFromUi) && menuFromUi.length) {
    return menuFromUi.map(r => ({
      dayIndex: Number(r.dayIndex) || 1,
      dayLabel: r.dayLabel || `Day ${Number(r.dayIndex) || 1}`,
      slot: r.slot,
      regularPlateName: r.regularPlateName || "",
      hipPlateName: r.hipPlateName || "",
      isOff: !!r.isOff
    }));
  }

  const days = settings.days;
  const slots = settings.slots;
  const grid = [];
  for (let d = 1; d <= days; d++) {
    const lbl = `Day ${d}`;
    for (const s of slots) {
      grid.push({
        dayIndex: d,
        dayLabel: lbl,
        slot: s,
        regularPlateName: "",
        hipPlateName: "",
        isOff: false
      });
    }
  }
  return grid;
}

const SYNC_SLOTS = ["Breakfast", "Lunch A", "Snack1", "Snack2"];

function synchronizeHipRegSlots(menu) {
  for (const row of menu) {
    if (row.isOff) continue;
    if (!SYNC_SLOTS.includes(row.slot)) continue;

    if (row.regularPlateName && !row.hipPlateName) {
      row.hipPlateName = row.regularPlateName;
    } else if (!row.regularPlateName && row.hipPlateName) {
      row.regularPlateName = row.hipPlateName;
    }
  }
}

function filterCandidates({ plates, slot, program, settings, currentWeek, historyMaps }) {
  let list = plates.filter(p =>
    plateAllowedForSlot(p, slot, program, settings) &&
    isPlateEligibleByCooldown(p, slot, settings, currentWeek, historyMaps)
  );
  if (!list.length) {
    list = plates.filter(p => plateAllowedForSlot(p, slot, program, settings));
  }
  return list;
}

function filterUnique({ candidates, usedGlobal, usedBasesByMeal, usedPlatesByMeal, mealKey, mealCfg }) {
  const result = candidates.filter(p => {
    const name = p.name;
    const base = p.base || "";
    if (mealKey !== "snack1") {
      if (usedGlobal.has(name)) return false;
      if (mealCfg.uniqueByBaseInWeek) {
        if (usedBasesByMeal[mealKey].has(base)) return false;
      } else {
        if (usedPlatesByMeal[mealKey].has(name)) return false;
      }
    }
    return true;
  });
  return result;
}

function applyHipPreferenceRules({ finalCandidates, regPlate, slot }) {
  if (!regPlate) return finalCandidates;
  const regName = regPlate.name;
  const regBase = regPlate.base;
  const regFamily = regPlate.family;
  const regProtein = (regPlate.protein || "").trim();

  let filtered = finalCandidates;

  // Try same name
  const sameName = filtered.filter(p => p.name === regName);
  if (sameName.length) return sameName;

  // Slots to sync: Breakfast, Lunch A, Snack1, Snack2
  if (SYNC_SLOTS.includes(slot)) {
    let sameBase = regBase ? filtered.filter(p => (p.base || "") === regBase) : [];
    if (sameBase.length) filtered = sameBase;
    else {
      let sameFamily = regFamily ? filtered.filter(p => (p.family || "") === regFamily) : [];
      if (sameFamily.length) filtered = sameFamily;
    }
  } else if (slot.toLowerCase() === "lunch b" || slot.toLowerCase().includes("dinner")) {
    let sameBase = regBase ? filtered.filter(p => (p.base || "") === regBase) : [];
    if (sameBase.length) filtered = sameBase;
    else {
      let sameFamily = regFamily ? filtered.filter(p => (p.family || "") === regFamily) : [];
      if (sameFamily.length) filtered = sameFamily;
    }
  }

  if (regProtein) {
    const sameProtein = filtered.filter(p => (p.protein || "").trim() === regProtein);
    if (sameProtein.length) filtered = sameProtein;
  }

  return filtered;
}

function randomPick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

/**
 * Generate menu for a single program (REG or HIP).
 */
function generateMenuForProgram({ menu, program, settings, plates, historyMaps, currentWeek }) {
  const isHip = program === "HIP";

  const usedBasesByMeal = {};
  const usedPlatesByMeal = {};
  ["breakfast", "lunch", "dinner", "snack1", "snack2", "other"].forEach(k => {
    usedBasesByMeal[k] = new Set();
    usedPlatesByMeal[k] = new Set();
  });
  const usedGlobal = new Set();

  if (isHip) {
    // Create REG mapping for HIP preferences
    const regMap = {};
    menu.forEach(r => {
      if (r.regularPlateName) regMap[`${r.dayIndex}:${r.slot}`] = r.regularPlateName;
    });
    var regMapByName = regMap;
  }

  // Initialize usage from existing selections
  menu.forEach(row => {
    if (row.isOff) return;
    const name = isHip ? row.hipPlateName : row.regularPlateName;
    if (!name) return;
    const p = plates.find(pp => pp.name === name);
    if (!p) return;
    const mealKey = getMealKeyFromSlot(row.slot);
    const base = p.base || "";
    const cfg = settings.perMeal[mealKey] || { uniqueByBaseInWeek: false };
    usedGlobal.add(name);
    if (cfg.uniqueByBaseInWeek && mealKey !== "snack1") {
      usedBasesByMeal[mealKey].add(base);
    } else {
      usedPlatesByMeal[mealKey].add(name);
    }
  });

  // Fill blanks
  for (const row of menu) {
    if (row.isOff) continue;
    const assigned = isHip ? row.hipPlateName : row.regularPlateName;
    if (assigned) continue;

    const mealKey = getMealKeyFromSlot(row.slot);
    const rawCfg = settings.perMeal[mealKey] || {};
    const mealCfg = {
      cooldownWeeks: rawCfg.cooldownWeeks || 0,
      rotateByBase: !!rawCfg.rotateByBase,
      uniqueByBaseInWeek: mealKey === "snack1" ? false : !!rawCfg.uniqueByBaseInWeek
    };

    let candidates = filterCandidates({
      plates,
      slot: row.slot,
      program,
      settings,
      currentWeek,
      historyMaps
    });
    if (!candidates.length) continue;

    let uniqueFiltered = filterUnique({
      candidates,
      usedGlobal,
      usedBasesByMeal,
      usedPlatesByMeal,
      mealKey,
      mealCfg
    });
    if (!uniqueFiltered.length) continue;

    let chosenList = uniqueFiltered;

    if (isHip) {
      const regName = regMapByName[`${row.dayIndex}:${row.slot}`];
      const regPlate = regName ? plates.find(p => p.name === regName) : null;
      chosenList = applyHipPreferenceRules({
        finalCandidates: uniqueFiltered,
        regPlate,
        slot: row.slot
      });
    }

    if (!chosenList.length) continue;
    const chosen = randomPick(chosenList);

    if (isHip) row.hipPlateName = chosen.name;
    else row.regularPlateName = chosen.name;

    // Update usage
    const base = chosen.base || "";
    if (mealKey !== "snack1") {
      if (mealCfg.uniqueByBaseInWeek) {
        usedBasesByMeal[mealKey].add(base);
      } else {
        usedPlatesByMeal[mealKey].add(chosen.name);
      }
      usedGlobal.add(chosen.name);
    }
  }

  return menu;
}

/**
 * Main exported function
 */
export function generateMenu({ settings, platesREG, platesHIP, menuFromUi }) {
  let menu = buildInitialGrid(settings, menuFromUi);

  // First sync
  synchronizeHipRegSlots(menu);

  // REG first
  const historyREG = buildHistoryMaps(platesREG);
  const currentWeek = getCurrentWeek(platesREG);
  menu = generateMenuForProgram({
    menu,
    program: "REG",
    settings,
    plates: platesREG,
    historyMaps: historyREG,
    currentWeek
  });

  // HIP second
  const historyHIP = buildHistoryMaps(platesHIP);
  menu = generateMenuForProgram({
    menu,
    program: "HIP",
    settings,
    plates: platesHIP,
    historyMaps: historyHIP,
    currentWeek
  });

  return menu;
}
