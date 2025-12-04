// rules.js
// Ported from Apps Script: plateAllowedForSlot_, getMealKeyFromSlot_, getMealKeysFromMealStringMulti_

import { normalizeBool } from "./utils.js";

// Map raw meal strings to meal keys (breakfast, lunch, dinner, snack1, snack2)
export function getMealKeysFromMealStringMulti(mealStr) {
  const raw = (mealStr || "").toString().toLowerCase();
  if (!raw) return [];
  const keys = new Set();
  raw.split(";").forEach(part => {
    const s = part.trim();
    if (!s) return;
    if (s.includes("breakfast")) keys.add("breakfast");
    else if (s.includes("lunch")) keys.add("lunch");
    else if (s.includes("dinner")) keys.add("dinner");
    else if (s.includes("snack1")) keys.add("snack1");
    else if (s.includes("snack2")) keys.add("snack2");
  });
  return Array.from(keys);
}

export function getMealKeyFromSlot(slot) {
  const s = (slot || "").toString().toLowerCase();
  if (s.includes("breakfast")) return "breakfast";
  if (s.startsWith("lunch")) return "lunch";
  if (s.includes("dinner")) return "dinner";
  if (s.includes("snack1")) return "snack1";
  if (s.includes("snack2")) return "snack2";
  return "other";
}

// Main slot + veg rule check
export function plateAllowedForSlot(plate, slot, program, settings) {
  const mealRaw = (plate.meal || "").toString().toLowerCase();
  const slotLower = (slot || "").toString().toLowerCase();

  if (slotLower.startsWith("lunch")) {
    if (!mealRaw.includes("lunch")) return false;
  } else {
    if (!mealRaw.includes(slotLower)) return false;
  }

  const isVeg = !!plate.vegetarian;
  const isHip = (program === "HIP");
  const allowMeatInLunchB = isHip
    ? !!settings.hipAllowMeatInLunchB
    : !!settings.allowMeatInLunchB;

  if (slotLower === "lunch a" && isVeg) return false;

  if (slotLower === "lunch b" && !allowMeatInLunchB) {
    if (!isVeg) return false;
  }

  return true;
}
