// applyMenu.js
// Pure-function migration of Set1's applyMenuServer + undoLastApplyServer.
//
// Exports:
//   applyMenu({ menu, settings, plates, lastSeenMap })
//   buildUndoSnapshot({ platesBefore, updatedPlates })
//   applyUpdatesToPlates({ plates, updates })
//
// This module does NOT talk to Sheets. It only performs pure logic.
// Your Sheets adapter will:
//   1. Load plates (with lastSeen, occurrence)
//   2. Call applyMenu()
//   3. Write updated plates back to Sheets
//   4. Store undo snapshot externally

import { validateMenu } from "./validateMenu.js";
import { getCurrentWeek } from "./history.js";

/**
 * Extract all plate names used in REG and HIP.
 */
function collectDishes(menu) {
  const names = [];
  menu.forEach(r => {
    if (r.isOff) return;
    if (r.regularPlateName) names.push(r.regularPlateName);
    if (r.hipPlateName) names.push(r.hipPlateName);
  });
  return Array.from(new Set(names));
}

/**
 * Builds a map { name → plateObject }
 */
function mapPlatesByName(plates) {
  const m = new Map();
  plates.forEach(p => m.set(p.name, p));
  return m;
}

/**
 * Build undo snapshot (pure data).
 * platesBefore: original plates array BEFORE updating
 * updatedPlates: array of names of dishes used
 */
function buildUndoSnapshot({ platesBefore, updatedPlates }) {
  const byName = mapPlatesByName(platesBefore);
  const updates = [];

  updatedPlates.forEach(name => {
    const p = byName.get(name);
    if (!p) return;
    updates.push({
      name,
      lastSeen: p.lastSeen,
      occurrence: p.occurrence
    });
  });

  return { updates };
}

/**
 * Applies lastSeen & occurrence updates to in-memory plates.
 * Returns a NEW array of plates.
 */
function applyUpdatesToPlates({ plates, updates }) {
  const map = mapPlatesByName(plates);
  const updated = plates.map(p => ({ ...p }));

  const indexByName = new Map();
  updated.forEach((p, i) => indexByName.set(p.name, i));

  updates.forEach(u => {
    const i = indexByName.get(u.name);
    if (i === undefined) return;
    updated[i].lastSeen = u.lastSeen;
    updated[i].occurrence = u.occurrence;
  });

  return updated;
}

/**
 * The core: update lastSeen & occurrence like Set1.
 *
 * Inputs:
 *   menu: normalized menu
 *   settings
 *   plates: array of plates { name, lastSeen, occurrence }
 * Returns:
 *   { currentWeek, updatedPlates, updatedArray, undoSnapshot }
 */
export function applyMenu({ menu, settings, platesREG, platesHIP }) {
  // Validate full menu
  validateMenu({
    settings,
    platesREG,
    platesHIP,
    menu
  });

  // REG and HIP update identical: both sets share history
  const plates = [...platesREG, ...platesHIP];

  // Build unified plate map
  const byName = mapPlatesByName(plates);

  // Collect dishes
  const dishes = collectDishes(menu);
  const uniqueDishes = Array.from(new Set(dishes));

  const currentWeek = getCurrentWeek(plates);

  // Build undo snapshot from BEFORE updating
  const undoSnapshot = buildUndoSnapshot({
    platesBefore: plates,
    updatedPlates: uniqueDishes
  });

  // Now apply updates
  const updatedPlates = plates.map(p => ({ ...p }));
  const indexMap = new Map();
  updatedPlates.forEach((p, i) => indexMap.set(p.name, i));

  uniqueDishes.forEach(name => {
    const idx = indexMap.get(name);
    if (idx === undefined) return;
    const row = updatedPlates[idx];
    const prevOcc = Number(row.occurrence) || 0;
    row.lastSeen = currentWeek;
    row.occurrence = prevOcc + 1;
  });

  return {
    currentWeek,
    updatedCount: uniqueDishes.length,
    updatedPlates: updatedPlates, // new array with updated fields
    undoSnapshot
  };
}
