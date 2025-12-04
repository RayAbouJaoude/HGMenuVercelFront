// loadPlates.js
// Full migration of Set1 plate-loading logic to the Set2 Sheets API abstraction.
// This module handles:
// - Loading all plates from the Bank sheet
// - Returning unified plate objects for REG and HIP
// - addPlate, updatePlate, setPlateActive
// - Maintaining lastSeen and occurrence columns
//
// Requires the Sheets adapter to implement:
//   sheets.getRange(sheetName, startRow, startCol, numRows, numCols)
//   sheets.appendRow(sheetName, values[])
//   sheets.updateRange(sheetName, startRow, startCol, data[][])
//   sheets.findRows(sheetName) → returns all rows from row 2+
//   sheets.getLastRow(sheetName)
//   sheets.getLastColumn(sheetName)
//   sheets.invalidateCache(key)
//   sheets.getCached(key)
//   sheets.setCached(key, value, seconds)
//
// Columns (0-indexed):
// 0 name
// 1 base
// 2 family
// 3 protein
// 4 carb
// 5 mealRegular
// 6 hipMeal
// 7 vegetarian
// 8 lastSeen
// 9 occurrence
// 10 costTier
// 11 complexity
// 12 active

import { normalizeBool } from "./utils.js";
import { getMealKeysFromMealStringMulti } from "./rules.js";

export const BANK_SHEET_NAME = "Bank";
export const BANK_CACHE_KEY = "menuPlannerBankCache";

/**
 * Load raw plates from sheet with caching (same behavior as Set1).
 */
export async function loadBankPlatesRaw(sheets) {
  // Try cache
  const cached = await sheets.getCached(BANK_CACHE_KEY);
  if (cached) {
    try {
      const parsed = JSON.parse(cached);
      if (Array.isArray(parsed)) return parsed;
    } catch {}
  }

  // Load full sheet
  const rows = await sheets.findRows(BANK_SHEET_NAME);
  if (!rows || !rows.length) {
    await sheets.setCached(BANK_CACHE_KEY, JSON.stringify([]), 300);
    return [];
  }

  // Map into plate objects
  const plates = rows
    .map(r => {
      const vegetarian = normalizeBool(r[7], false);
      const active = r[12] === "" || r[12] === null
        ? true
        : normalizeBool(r[12], true);

      return {
        name: r[0],
        base: r[1],
        family: r[2],
        protein: r[3],
        carb: r[4],
        mealRegular: r[5],
        hipMeal: r[6],
        vegetarian,
        lastSeen: r[8],
        occurrence: r[9],
        costTier: r[10],
        complexity: r[11],
        active
      };
    })
    .filter(p => p.name);

  // Cache for 5 minutes
  await sheets.setCached(BANK_CACHE_KEY, JSON.stringify(plates), 300);
  return plates;
}

/**
 * Clear the bank cache.
 */
export async function invalidateBankCache(sheets) {
  await sheets.invalidateCache(BANK_CACHE_KEY);
}

/**
 * Project plates into REG or HIP program lists.
 */
export async function loadPlatesForProgram(sheets, program) {
  const isHip = program === "HIP";
  const raw = await loadBankPlatesRaw(sheets);

  return raw
    .map(r => {
      const meal = isHip ? (r.hipMeal || "") : (r.mealRegular || "");
      if (!meal) return null;
      const clone = { ...r, meal };
      return clone;
    })
    .filter(p => p && p.active);
}

/**
 * Add a new plate — replicates Set1's addPlate().
 */
export async function addPlate(sheets, plate) {
  if (!plate.name || !plate.name.trim()) {
    throw new Error("Plate name is required.");
  }
  if (!plate.meal || !plate.meal.trim()) {
    throw new Error("Meal type is required (Regular).");
  }

  const vegetarian = normalizeBool(plate.vegetarian, false);
  const hipMeal = plate.hipMeal ? plate.hipMeal.trim() : "";

  // Append new row
  await sheets.appendRow(BANK_SHEET_NAME, [
    plate.name.trim(),
    plate.base || "",
    plate.family || "",
    plate.protein || "",
    plate.carb || "",
    plate.meal.trim(),
    hipMeal,
    vegetarian,
    "",         // lastSeen
    0,          // occurrence
    plate.costTier || "",
    plate.complexity || "",
    true        // active
  ]);

  await invalidateBankCache(sheets);
  return true;
}

/**
 * Activate/deactivate a plate.
 * Mirrors Set1's setPlateActive().
 */
export async function setPlateActive(sheets, name, isActive) {
  const rows = await sheets.findRows(BANK_SHEET_NAME);
  if (!rows.length) throw new Error("No data rows in Bank.");

  let found = false;

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r[0] === name) {
      r[12] = normalizeBool(isActive, true);
      found = true;
      break;
    }
  }

  if (!found) throw new Error("Plate not found: " + name);

  await sheets.updateRange(BANK_SHEET_NAME, 2, 1, rows);
  await invalidateBankCache(sheets);
  return true;
}

/**
 * Update an existing plate — mirrors Set1's updatePlate().
 */
export async function updatePlate(sheets, originalName, plate) {
  const rows = await sheets.findRows(BANK_SHEET_NAME);
  if (!rows.length) throw new Error("No data rows in Bank.");

  const orig = (originalName || "").trim();
  if (!orig) throw new Error("Original plate name is required.");

  let found = false;

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r[0] === orig) {
      const vegetarian = normalizeBool(plate.vegetarian, false);

      r[0] = (plate.name || "").trim();
      r[1] = plate.base || "";
      r[2] = plate.family || "";
      r[3] = plate.protein || "";
      r[4] = plate.carb || "";
      r[5] = plate.meal || "";
      r[6] = plate.hipMeal || "";
      r[7] = vegetarian;
      r[10] = plate.costTier || "";
      r[11] = plate.complexity || "";

      found = true;
      break;
    }
  }

  if (!found) {
    throw new Error("Plate not found: " + originalName);
  }

  await sheets.updateRange(BANK_SHEET_NAME, 2, 1, rows);
  await invalidateBankCache(sheets);
  return true;
}
