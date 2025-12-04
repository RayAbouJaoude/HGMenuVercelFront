// history.js
// Full migration of Set1's history + cooldown logic.

import { getMealKeysFromMealStringMulti, getMealKeyFromSlot } from "./rules.js";
import { toNumber } from "./utils.js";

// Build history maps (plateLastSeen, baseLastSeenByMeal, baseLastSeenGlobal)
export function buildHistoryMaps(plates) {
  const plateLastSeen = {};
  const baseLastSeenByMeal = {};
  const baseLastSeenGlobal = {};

  (plates || []).forEach(p => {
    const name = p.name;
    const base = p.base || "";
    const lastSeenNum = toNumber(p.lastSeen, 0);

    plateLastSeen[name] = lastSeenNum;

    if (base) {
      if (!baseLastSeenGlobal[base] || lastSeenNum > baseLastSeenGlobal[base]) {
        baseLastSeenGlobal[base] = lastSeenNum;
      }
    }

    const mealKeys = getMealKeysFromMealStringMulti(p.meal);
    mealKeys.forEach(mKey => {
      if (!baseLastSeenByMeal[mKey]) baseLastSeenByMeal[mKey] = {};
      const mMap = baseLastSeenByMeal[mKey];
      if (!mMap[base] || lastSeenNum > mMap[base]) {
        mMap[base] = lastSeenNum;
      }
    });
  });

  return { plateLastSeen, baseLastSeenByMeal, baseLastSeenGlobal };
}

// Compute current week = max(lastSeen) + 1
export function getCurrentWeek(plates) {
  let maxSeen = 0;
  (plates || []).forEach(p => {
    const w = toNumber(p.lastSeen, 0);
    if (w > maxSeen) maxSeen = w;
  });
  return maxSeen + 1;
}

// Cooldown eligibility logic
export function isPlateEligibleByCooldown(
  plate,
  slot,
  settings,
  currentWeek,
  historyMaps
) {
  const mealKey = getMealKeyFromSlot(slot);
  if (mealKey === "snack1") return true;

  const { plateLastSeen, baseLastSeenGlobal } = historyMaps;

  const mealKeys = getMealKeysFromMealStringMulti(plate.meal || "");
  let cooldown = 0;
  let rotateByBase = false;

  mealKeys.forEach(mKey => {
    if (mKey === "snack1") return;
    const cfg = settings.perMeal[mKey] || {};
    const cd = toNumber(cfg.cooldownWeeks, 0);
    if (cd > cooldown) {
      cooldown = cd;
      rotateByBase = !!cfg.rotateByBase;
    } else if (cd === cooldown && cd > 0) {
      rotateByBase = rotateByBase || !!cfg.rotateByBase;
    }
  });

  if (cooldown <= 0) return true;

  let lastSeenKey = 0;

  if (rotateByBase) {
    const base = plate.base || "";
    lastSeenKey = base ? toNumber(baseLastSeenGlobal[base], 0) : 0;
  } else {
    lastSeenKey = toNumber(plateLastSeen[plate.name], 0);
  }

  if (!lastSeenKey) return true;
  return (currentWeek - lastSeenKey) >= cooldown;
}
