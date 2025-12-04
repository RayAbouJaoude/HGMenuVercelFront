// utils.js
// Shared helper utilities for the HG Menu Planner engine.

export function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export function toNumber(value, fallback = 0) {
  const n = Number(value);
  return isNaN(n) ? fallback : n;
}

export function normalizeBool(value, defaultValue = false) {
  if (value === undefined || value === null || value === '') return !!defaultValue;
  if (typeof value === 'boolean') return value;
  const s = String(value).trim().toLowerCase();
  if (['true','yes','y','1'].includes(s)) return true;
  if (['false','no','n','0'].includes(s)) return false;
  return !!defaultValue;
}
