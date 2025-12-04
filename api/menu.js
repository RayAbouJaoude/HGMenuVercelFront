// api/menu.js
// Backend for HG menu planner using Google Sheets + service account.
// Vercel-style Node serverless function (CommonJS).

const { google } = require("googleapis");

// --- CONFIG ---
// 1) Spreadsheet ID from your sheet URL
//    https://docs.google.com/spreadsheets/d/THIS_ID/edit
const SPREADSHEET_ID = "1aJlCYjWfk388wGP6bnTdYPuxvpS0Yn-03TGzi_ZscW8";

// 2) Sheet names
const BANK_SHEET_NAME = "Bank";
const STATE_SHEET_NAME = "State";

// 3) Property keys (simulate PropertiesService)
const PROP_SETTINGS = "menuPlannerSettings";
const PROP_MENU = "menuPlannerMenu";
const PROP_UNDO = "menuPlannerUndo";

// 4) Default settings (copied from your code.gs)
const DEFAULT_SETTINGS = {
  days: 6,
  slots: ["Breakfast", "Lunch A", "Lunch B", "Dinner", "Snack1", "Snack2"],

  // Regular profile
  allowMeatInLunchB: false,

  // HIP profile (high protein)
  hipAllowMeatInLunchB: true,

  // Per-meal rules
  perMeal: {
    breakfast: { cooldownWeeks: 4, rotateByBase: false, uniqueByBaseInWeek: true },
    lunch: { cooldownWeeks: 5, rotateByBase: true, uniqueByBaseInWeek: true },
    dinner: { cooldownWeeks: 6, rotateByBase: false, uniqueByBaseInWeek: true },
    snack2: { cooldownWeeks: 3, rotateByBase: false, uniqueByBaseInWeek: true },
  },
};

// 5) Service account JSON (NO env vars)
// Put your JSON file at project root (same level as api/) and require it here.
const SERVICE_ACCOUNT = {
  "type": "service_account",
  "project_id": "plexy-247120",
  "private_key_id": "0aac17a48a0079c9a52985e19f495df7d8658a22",
  "client_email": "hg-menu-backend@plexy-247120.iam.gserviceaccount.com",
  "client_id": "112416207298677218804",
  "auth_uri": "https://accounts.google.com/o/oauth2/auth",
  "token_uri": "https://oauth2.googleapis.com/token",
  "auth_provider_x509_cert_url": "https://www.googleapis.com/oauth2/v1/certs",
  "client_x509_cert_url": "https://www.googleapis.com/robot/v1/metadata/x509/hg-menu-backend%40plexy-247120.iam.gserviceaccount.com",
  
  // The .replace() here fixes the "Invalid JWT Signature" error if the string was auto-formatted
  "private_key": "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQDe5uivSuvgO32x\nG0ctQMMcQvGxrdoZ453J/EpZn2Gf4cdf/hWG71n1XaNTyQ4Y8xS9ZrHf+Qk+wKlu\nWDw+GsVDvnq7Z1h/AUyZ2CKejs5SR8/cOP+ZBI+rpSOFkFFg0k78WIEYbOC25ePu\nrayB46DuXw+24HsOPXw9OQyjKBvr29yW2TjIrY3sc11uKZs4e525v1z7ZbQiLn/N\nuoeSrTp8C+T0ZshFhu7t+/cHvtKqMe3ixqbPWafWh2ZktQVNxJKXvQrQlB5bVXm9\nwMMXAj2A3GlCIdCV1AOrAgZeFeIQ36iO+CQhPJHgeZLUhoqndeI8sWDqFOpOSoD3\n9gv8BR0dAgMBAAECggEAHgxlSjownZAPg+hQOky8cKsin2f3Gp3ZV9ETqczHUZET\nekCLoN7T0vSuT51vMdRVE6pMKMwO37+Dp60r49hiht0e+PP31Vk0vRmKozLPo/5r\nyj2B0VwwzPwMU5VOrx1yyehZcNQ+n9FSXorZkkIAIBo/CVFuLU+DF9LAvh7qUqtW\nuNaSwgRKVKQGZ8E5rY8mgH0OEnZoGE1jE8TtICQ/kNGJ4CfROqtj0Po/YnPDHRDa\nDWcIpdLvWOjp6YRG5FkUa5nFIgyP6XyA2ISO4SB38Znj7HbwOKgKQY8orHfmq0M+\nlf1m+Qu/vn9tdkvh36j6JIB/8zW//OmrXcB2F7438QKBgQD3xsA0BDzNq1tKo+ch\nsZvQFKzJEf5P4ejklNkwvG12N5nUgw8XMk9hcgPzSNo17OVGXeEKZ9eIjMCQsFL3\nbfnNM4mhwd2SooWlrKgm78/LKxkjolmJLxZ5oLEJ0pXmKh4O7L+vu+d7cySc7V37\nZkKQQFroqao7Tq74mzoHI+/bbQKBgQDmTM+rSueHr9qEze+W5L3ExiPs+kpgkn5C\nRGBlmw+fnDR/gQU+EVoQZ2LrjUCGFbcGDCvP8XDy3U9mHGczPjSdSGC8wQkzzHIj\nRfz9ud+JHaIFTswMNtAdnVpNjV++YSt/w+9c0VX2hijlTrQC4Hs1mpTbhNxS2TlA\nNoxmi/8KcQKBgAg8ALM52NN0+Gm4nLvP7T+zEDL2eB8rgNPn5nfqKzEck+4uFNhO\ngbjZUyxIpYfZQZ1fDVWNMeqF0vh8A6XZb83UAqTvjm+LGynwXP4+RgeYfRNkF9mp\nSPPt1TRgXT7y82DHmW87rWu63eKhONhcA6ZLnTnSOagS61mzvu/xz8zZAoGBALSq\n63uwjoQWw/HNcLjKh8kXu9VL4Q9zvRMVex4akB4ht9mTCN7RU/tsb+Dkdgr6fBOF\ndtVxzq7oSUKM47UChtogjqtlMGfvalcbr8YIjEGP+qv5TgAC/C9PYylV0BeVOT/J\nIT2Kh8qXIvwJSxS6sE20EDVKPGHOQaiLYoeMKi8xAoGAIDinw8YgZMIYx4L5TSvT\ngSzII6yjH+bnfOg9hWWoqI0CmweVCVK/sRQSlYsUQSSAXKHfBbqzGDtlJhaCpZrB\nSgtnY7bazYYsWU89EJPecMqHDxCip2mc48rpcV0j1hASQfQ1vtsN/uqLiI6Sa0el\nQ9BCkKT19I2FoLjyO/c8Tls=\n-----END PRIVATE KEY-----\n".replace(/\\n/g, '\n'),
};

let sheetsClient = null;

async function getSheets() {
  if (!sheetsClient) {
    const auth = new google.auth.JWT(
      SERVICE_ACCOUNT.client_email,
      null,
      SERVICE_ACCOUNT.private_key,
      ["https://www.googleapis.com/auth/spreadsheets"]
    );
    sheetsClient = google.sheets({ version: "v4", auth });
  }
  return sheetsClient;
}

// --- GLOBAL IN-MEMORY STATE FOR PURE LOGIC ---

let GLOBAL_SETTINGS = DEFAULT_SETTINGS;
let SETTINGS_LOADED = false;

let GLOBAL_BANK_VALUES = []; // raw rows A2:M (array of arrays)
let GLOBAL_BANK_PLATES = []; // mapped objects
let BANK_LOADED = false;

// Synchronous getter used by pure logic (copied from Apps Script)
function getSettings() {
  return GLOBAL_SETTINGS;
}

function getBankPlatesRaw_() {
  return GLOBAL_BANK_PLATES || [];
}

function invalidateBankCache_() {
  BANK_LOADED = false;
}

// --- STATE SHEET ("PropertiesService") HELPERS ---

// --- PROPERTIES STORED INSIDE "State" SHEET (cols A–B) ---

// Layout in Bank sheet:
//
//   N1 = "key",  O1 = "value"       (header - we manage it)
//   N2, O2, ... = rows like:
//     [ "menuPlannerSettings", "{...json...}" ]
//     [ "menuPlannerMenu",     "[...json...]" ]
//     [ "menuPlannerUndo",     "{...json...}" ]
//
// This avoids needing a separate "State" sheet.

async function readPropRows() {
  const sheets = await getSheets();
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `${STATE_SHEET_NAME}!A1:B`,
  });

  const values = res.data.values || [];
  if (!values.length) return [];         // no header or rows yet

  // Always treat row 1 as header ("key", "value"), everything after as data
  return values.slice(1);
}

async function writePropRows(rows) {
  const sheets = await getSheets();
  const allValues = [["key", "value"], ...rows];

  // 1. CLEAR the entire sheet content first to remove "ghost" rows
  await sheets.spreadsheets.values.clear({
    spreadsheetId: SPREADSHEET_ID,
    range: `${STATE_SHEET_NAME}!A:B`, // Clear all columns A and B
  });

  // 2. WRITE the new clean data
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `${STATE_SHEET_NAME}!A1:B${allValues.length}`,
    valueInputOption: "RAW",
    requestBody: { values: allValues },
  });
}

async function getProp(key) {
  const rows = await readPropRows();
  const row = rows.find((r) => r[0] === key);
  return row ? row[1] : null;
}

async function setProp(key, value) {
  const rows = await readPropRows();
  const str = value == null ? "" : String(value);

  const idx = rows.findIndex((r) => r[0] === key);
  if (idx === -1) {
    rows.push([key, str]);
  } else {
    rows[idx][1] = str;
  }

  await writePropRows(rows);
}

async function deleteProp(key) {
  const rows = await readPropRows();
  const filtered = rows.filter((r) => r[0] !== key);
  await writePropRows(filtered);
}

// --- LOAD SETTINGS FROM STATE SHEET ---

function normalizeSettings_(raw) {
  const base = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  if (!raw) return base;

  const s = typeof raw === "string" ? JSON.parse(raw) : raw;

  base.days = Number(s.days) || base.days;
  base.slots = Array.isArray(s.slots) && s.slots.length ? s.slots : base.slots;

  // Regular profile flags
  base.allowMeatInLunchB =
    s.allowMeatInLunchB === undefined
      ? base.allowMeatInLunchB
      : !!s.allowMeatInLunchB;

  // HIP profile flag
  base.hipAllowMeatInLunchB =
    s.hipAllowMeatInLunchB === undefined
      ? base.hipAllowMeatInLunchB
      : !!s.hipAllowMeatInLunchB;

  const pm = s.perMeal || {};
  ["breakfast", "lunch", "dinner", "snack2"].forEach((key) => {
    const src = pm[key] || {};
    const tgt = base.perMeal[key];
    if (!tgt) return;
    tgt.cooldownWeeks = Number(src.cooldownWeeks) || 0;
    tgt.rotateByBase = !!src.rotateByBase;
    tgt.uniqueByBaseInWeek = !!src.uniqueByBaseInWeek;
  });

  return base;
}

async function ensureSettingsLoaded() {
  if (SETTINGS_LOADED) return;
  const raw = await getProp(PROP_SETTINGS);
  if (!raw) {
    GLOBAL_SETTINGS = DEFAULT_SETTINGS;
  } else {
    try {
      GLOBAL_SETTINGS = normalizeSettings_(raw);
    } catch (e) {
      GLOBAL_SETTINGS = DEFAULT_SETTINGS;
    }
  }
  SETTINGS_LOADED = true;
}

async function saveSettingsAsync(settings) {
  const rawPrev = await getProp(PROP_SETTINGS);
  let previousDays = null;
  if (rawPrev) {
    try {
      const prev = normalizeSettings_(rawPrev);
      previousDays = Number(prev.days) || null;
    } catch (e) {
      previousDays = null;
    }
  }

  const normalized = normalizeSettings_(settings || {});
  await setProp(PROP_SETTINGS, JSON.stringify(normalized));
  GLOBAL_SETTINGS = normalized;
  SETTINGS_LOADED = true;

  const newDays = Number(normalized.days) || DEFAULT_SETTINGS.days;

  if (previousDays && newDays !== previousDays) {
    const keepMax = Math.min(previousDays, newDays);

    // Trim menu
    const rawMenu = await getProp(PROP_MENU);
    if (rawMenu) {
      try {
        const menu = JSON.parse(rawMenu) || [];
        const filteredMenu = Array.isArray(menu)
          ? menu.filter((row) => Number(row.dayIndex) <= keepMax)
          : [];
        await setProp(PROP_MENU, JSON.stringify(filteredMenu));
      } catch (e) {
        await deleteProp(PROP_MENU);
      }
    }

    // Trim undo snapshot
    const rawUndo = await getProp(PROP_UNDO);
    if (rawUndo) {
      try {
        const undo = JSON.parse(rawUndo) || {};
        if (undo && Array.isArray(undo.menu)) {
          undo.menu = undo.menu.filter(
            (row) => Number(row.dayIndex) <= keepMax
          );
          await setProp(PROP_UNDO, JSON.stringify(undo));
        }
      } catch (e) {
        await deleteProp(PROP_UNDO);
      }
    }
  }

  return normalized;
}

// --- LOAD BANK FROM SHEET ---

function normalizeFlag_(value, defaultValue) {
  if (value === undefined || value === null || value === "") {
    return !!defaultValue;
  }
  if (typeof value === "boolean") return value;

  const s = String(value).trim().toLowerCase();
  if (!s) return !!defaultValue;

  if (s === "true" || s === "yes" || s === "y" || s === "1") return true;
  if (s === "false" || s === "no" || s === "n" || s === "0") return false;

  return !!defaultValue;
}

async function ensureBankLoaded() {
  if (BANK_LOADED) return;
  const sheets = await getSheets();
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `${BANK_SHEET_NAME}!A2:M`,
  });
  const valuesRaw = res.data.values || [];

  GLOBAL_BANK_VALUES = valuesRaw.map((row) => {
    const r = [];
    for (let i = 0; i < 13; i++) r[i] = row[i] !== undefined ? row[i] : "";
    return r;
  });

  GLOBAL_BANK_PLATES = GLOBAL_BANK_VALUES
    .map((row) => {
      const vegetarian = normalizeFlag_(row[7], false); // H
      const active =
        row[12] === "" || row[12] === null
          ? true
          : normalizeFlag_(row[12], true); // M

      return {
        name: row[0],
        base: row[1],
        family: row[2],
        protein: row[3],
        carb: row[4],
        mealRegular: row[5],
        hipMeal: row[6],
        vegetarian: vegetarian,
        lastSeen: row[8],
        occurrence: row[9],
        costTier: row[10],
        complexity: row[11],
        active: active,
      };
    })
    .filter((p) => p.name);

  BANK_LOADED = true;
}

// --- BANK HELPERS PORTED FROM code.gs BUT USING GLOBALS ---

function getBankPlatesForProgram_(program) {
  const isHip = program === "HIP";
  const raw = getBankPlatesRaw_();

  return raw
    .map((r) => {
      const meal = isHip ? r.hipMeal || "" : r.mealRegular || "";
      if (!meal) return null;
      const clone = Object.assign({}, r);
      clone.meal = meal;
      return clone;
    })
    .filter((p) => p && p.active);
}

function getCurrentWeek_() {
  const plates = getBankPlatesRaw_();
  let maxSeen = 0;
  plates.forEach((p) => {
    const w = Number(p.lastSeen) || 0;
    if (w > maxSeen) maxSeen = w;
  });
  return maxSeen + 1;
}

// --- MEAL / SLOT HELPERS (copied from code.gs) ---

function getMealKeyFromMealString_(mealStr) {
  const m = (mealStr || "").toString().toLowerCase();
  if (m.includes("breakfast")) return "breakfast";
  if (m.includes("lunch")) return "lunch";
  if (m.includes("dinner")) return "dinner";
  if (m.includes("snack1")) return "snack1";
  if (m.includes("snack2")) return "snack2";
  return "other";
}

function getMealKeysFromMealStringMulti_(mealStr) {
  const raw = (mealStr || "").toString().toLowerCase();
  if (!raw) return [];
  const keys = new Set();

  raw.split(";").forEach((part) => {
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

function getMealKeyFromSlot_(slot) {
  const s = (slot || "").toString().toLowerCase();
  if (s.includes("breakfast")) return "breakfast";
  if (s.startsWith("lunch")) return "lunch";
  if (s.includes("dinner")) return "dinner";
  if (s.includes("snack1")) return "snack1";
  if (s.includes("snack2")) return "snack2";
  return "other";
}

// --- SLOT / VEG RULES (copied) ---

function plateAllowedForSlot_(plate, slot, program, settings) {
  const mealRaw = (plate.meal || "").toString().toLowerCase();
  const slotLower = (slot || "").toString().toLowerCase();

  if (slotLower.startsWith("lunch")) {
    if (!mealRaw.includes("lunch")) return false;
  } else {
    if (!mealRaw.includes(slotLower)) return false;
  }

  const isVeg = !!plate.vegetarian;
  const isHip = program === "HIP";

  const allowMeatInLunchB = isHip
    ? !!settings.hipAllowMeatInLunchB
    : !!settings.allowMeatInLunchB;

  if (slotLower === "lunch a" && isVeg) return false;

  if (slotLower === "lunch b" && !allowMeatInLunchB) {
    if (!isVeg) return false;
  }

  return true;
}

// --- COOLDOWN / HISTORY MAPS (copied) ---

function buildHistoryMaps_(plates) {
  const plateLastSeen = {};
  const baseLastSeenByMeal = {};
  const baseLastSeenGlobal = {};

  (plates || []).forEach((p) => {
    const name = p.name;
    const base = p.base || "";
    const lastSeenNum = Number(p.lastSeen) || 0;

    plateLastSeen[name] = lastSeenNum;

    if (base) {
      if (!baseLastSeenGlobal[base] || lastSeenNum > baseLastSeenGlobal[base]) {
        baseLastSeenGlobal[base] = lastSeenNum;
      }
    }

    const mealKeys = getMealKeysFromMealStringMulti_(p.meal);
    mealKeys.forEach((mealKey) => {
      if (!baseLastSeenByMeal[mealKey]) baseLastSeenByMeal[mealKey] = {};
      const mMap = baseLastSeenByMeal[mealKey];
      if (!mMap[base] || lastSeenNum > mMap[base]) {
        mMap[base] = lastSeenNum;
      }
    });
  });

  return { plateLastSeen, baseLastSeenByMeal, baseLastSeenGlobal };
}

function isPlateEligibleByCooldown_(plate, slot, settings, currentWeek, historyMaps) {
  // Snack1 stays "free"
  const slotMealKey = getMealKeyFromSlot_(slot);
  if (slotMealKey === "snack1") return true;

  const { plateLastSeen, baseLastSeenGlobal } = historyMaps;

  // Figure out which meals this plate participates in (for this program)
  const mealKeys = getMealKeysFromMealStringMulti_(plate.meal || "");

  let cooldown = 0;
  let rotateByBase = false;

  mealKeys.forEach((mKey) => {
    if (mKey === "snack1") return; // don't let Snack1 settings affect rotation
    const cfg = settings.perMeal[mKey] || {};
    const cd = Number(cfg.cooldownWeeks) || 0;
    if (cd > cooldown) {
      cooldown = cd;
      rotateByBase = !!cfg.rotateByBase;
    } else if (cd === cooldown && cd > 0) {
      // if equal cooldown, OR the rotateByBase flag for safety
      rotateByBase = rotateByBase || !!cfg.rotateByBase;
    }
  });

  if (cooldown <= 0) return true;

  let lastSeenKey = 0;

  if (rotateByBase) {
    const base = plate.base || "";
    lastSeenKey = base ? Number(baseLastSeenGlobal[base] || 0) : 0;
  } else {
    lastSeenKey = Number(plateLastSeen[plate.name] || 0);
  }

  if (!lastSeenKey) return true;
  return currentWeek - lastSeenKey >= cooldown;
}

// --- MENU GENERATION (copied, using helpers above) ---

function generateMenuForProgram_(menuFromUi, program, settings) {
  const platesAll = getBankPlatesForProgram_(program);
  if (!platesAll.length) {
    if (program === "HIP") return menuFromUi;
    throw new Error("No active plates for program " + program + " in Bank.");
  }

  const days = Number(settings.days) || DEFAULT_SETTINGS.days;
  const slots =
    settings.slots && settings.slots.length
      ? settings.slots
      : DEFAULT_SETTINGS.slots;
  const currentWeek = getCurrentWeek_();
  const historyMaps = buildHistoryMaps_(platesAll);
  const isHip = program === "HIP";

  let regPlateByName = {};
  if (isHip) {
    const platesREG = getBankPlatesForProgram_("REG");
    platesREG.forEach((p) => {
      regPlateByName[p.name] = p;
    });
  }

  let menu = [];
  if (Array.isArray(menuFromUi) && menuFromUi.length) {
    menu = menuFromUi.map((row) => ({
      dayIndex: Number(row.dayIndex) || 1,
      dayLabel: row.dayLabel || "Day " + (Number(row.dayIndex) || 1),
      slot: row.slot,
      regularPlateName: row.regularPlateName || "",
      hipPlateName: row.hipPlateName || "",
      isOff: !!row.isOff,
    }));
  } else {
    for (let dayIndex = 1; dayIndex <= days; dayIndex++) {
      const dayLabel = "Day " + dayIndex;
      for (let s = 0; s < slots.length; s++) {
        menu.push({
          dayIndex,
          dayLabel,
          slot: slots[s],
          regularPlateName: "",
          hipPlateName: "",
          isOff: false,
        });
      }
    }
  }

  const usedBasesByMeal = {
    breakfast: new Set(),
    lunch: new Set(),
    dinner: new Set(),
    snack1: new Set(),
    snack2: new Set(),
    other: new Set(),
  };
  const usedPlatesByMeal = {
    breakfast: new Set(),
    lunch: new Set(),
    dinner: new Set(),
    snack1: new Set(),
    snack2: new Set(),
    other: new Set(),
  };
  const usedPlatesGlobal = new Set();

  const syncSlots = ["Breakfast", "Lunch A", "Snack1", "Snack2"];

  menu.forEach((row) => {
    if (row.isOff) return;

    const plateName = isHip ? row.hipPlateName : row.regularPlateName;
    if (!plateName) return;

    const plate = platesAll.find((p) => p.name === plateName);
    if (!plate) return;

    const mealKey = getMealKeyFromSlot_(row.slot);
    const base = plate.base || "";
    const mealCfg = settings.perMeal[mealKey] || { uniqueByBaseInWeek: false };

    usedPlatesGlobal.add(plate.name);
    if (mealCfg.uniqueByBaseInWeek && mealKey !== "snack1") {
      usedBasesByMeal[mealKey].add(base);
    } else {
      usedPlatesByMeal[mealKey].add(plate.name);
    }
  });

  const failures = [];

  for (let i = 0; i < menu.length; i++) {
    const row = menu[i];
    if (row.isOff) continue;

    const plateName = isHip ? row.hipPlateName : row.regularPlateName;
    if (plateName) continue;

    const { dayIndex, slot } = row;
    const mealKey = getMealKeyFromSlot_(slot);

    const rawMealCfg = settings.perMeal[mealKey] || {};
    const mealCfg = {
      cooldownWeeks: Number(rawMealCfg.cooldownWeeks) || 0,
      rotateByBase: !!rawMealCfg.rotateByBase,
      uniqueByBaseInWeek:
        mealKey === "snack1" ? false : !!rawMealCfg.uniqueByBaseInWeek,
    };

    const dayLabel = row.dayLabel || "Day " + dayIndex;

    let candidates = platesAll.filter(
    (p) =>
        plateAllowedForSlot_(p, slot, program, settings) &&
        isPlateEligibleByCooldown_(p, slot, settings, currentWeek, historyMaps)
    );

    // If nothing matches, we do NOT relax cooldown.
    // Just record a failure and leave the slot blank.
    if (!candidates.length) {
    failures.push({
        dayIndex,
        dayLabel,
        slot,
        reason:
        "no candidates in Bank for program " +
        program +
        " after cooldown/veg rules",
    });
    continue;
    }


    let filtered = candidates;
    if (mealKey !== "snack1") {
      filtered = candidates.filter((p) => !usedPlatesGlobal.has(p.name));
    }

    if (!filtered.length) {
      failures.push({
        dayIndex,
        dayLabel,
        slot,
        reason: "not enough distinct plates for week (" + program + ")",
      });
      continue;
    }

    const usedBaseSet = usedBasesByMeal[mealKey];
    const usedPlateSet = usedPlatesByMeal[mealKey];

    let filteredUnique = filtered.filter((p) => {
      const base = p.base || "";
      if (mealCfg.uniqueByBaseInWeek && mealKey !== "snack1") {
        return !usedBaseSet.has(base);
      } else {
        return !usedPlateSet.has(p.name);
      }
    });

    if (!filteredUnique.length) {
      failures.push({
        dayIndex,
        dayLabel,
        slot,
        reason:
          "not enough distinct bases/plates for " +
          mealKey +
          " (" +
          program +
          ")",
      });
      continue;
    }

    let finalCandidates = filteredUnique;

    if (isHip) {
      const regName = row.regularPlateName || "";
      const regPlate = regName ? regPlateByName[regName] : null;
      const slotLower = (slot || "").toString().toLowerCase();

      if (regPlate) {
        const regBase = (regPlate.base || "").toString();
        const regFamily = (regPlate.family || "").toString();
        const regProtein = (regPlate.protein || "").toString().trim();

        const syncSlotsLocal = ["Breakfast", "Lunch A", "Snack1", "Snack2"];

        if (syncSlotsLocal.includes(slot)) {
          let preferred = finalCandidates;

          const sameName = finalCandidates.filter((p) => p.name === regName);
          if (sameName.length) {
            preferred = sameName;
          } else {
            let sameBase = [];
            if (regBase) {
              sameBase = finalCandidates.filter(
                (p) => (p.base || "") === regBase
              );
            }
            if (sameBase.length) {
              preferred = sameBase;
            } else {
              let sameFamily = [];
              if (regFamily) {
                sameFamily = finalCandidates.filter(
                  (p) => (p.family || "") === regFamily
                );
              }
              if (sameFamily.length) {
                preferred = sameFamily;
              }
            }
          }

          finalCandidates = preferred;
        } else if (
          slotLower === "lunch b" ||
          slotLower.includes("dinner")
        ) {
          let preferred = finalCandidates;

          let sameBase = [];
          if (regBase) {
            sameBase = finalCandidates.filter(
              (p) => (p.base || "") === regBase
            );
          }
          if (sameBase.length) {
            preferred = sameBase;
          } else {
            let sameFamily = [];
            if (regFamily) {
              sameFamily = finalCandidates.filter(
                (p) => (p.family || "") === regFamily
              );
            }
            if (sameFamily.length) {
              preferred = sameFamily;
            }
          }

          finalCandidates = preferred;
        }

        if (regProtein) {
          const sameProtein = finalCandidates.filter(
            (p) => (p.protein || "").toString().trim() === regProtein
          );
          if (sameProtein.length) {
            finalCandidates = sameProtein;
          }
        }
      }
    }

    if (!finalCandidates.length) {
      failures.push({
        dayIndex,
        dayLabel,
        slot,
        reason: "no candidate after filters (" + program + ")",
      });
      continue;
    }

    const chosen =
      finalCandidates[Math.floor(Math.random() * finalCandidates.length)];
    if (!chosen) {
      failures.push({
        dayIndex,
        dayLabel,
        slot,
        reason: "no candidate after filters (" + program + ")",
      });
      continue;
    }

    if (isHip) {
      row.hipPlateName = chosen.name;
    } else {
      row.regularPlateName = chosen.name;
    }

    const base = chosen.base || "";
    if (mealKey !== "snack1") {
      if (mealCfg.uniqueByBaseInWeek) {
        usedBasesByMeal[mealKey].add(base);
      } else {
        usedPlatesByMeal[mealKey].add(chosen.name);
      }
      usedPlatesGlobal.add(chosen.name);
    }
  }

  return menu;
}

function generateMenuServer(menuFromUi) {
  const settings = getSettings();
  const syncSlots = ["Breakfast", "Lunch A", "Snack1", "Snack2"];

  // Build sets of valid plate names for REG and HIP
  const regNameSet = new Set(
    getBankPlatesForProgram_("REG").map((p) => p.name)
  );
  const hipNameSet = new Set(
    getBankPlatesForProgram_("HIP").map((p) => p.name)
  );

  let menu = Array.isArray(menuFromUi)
    ? menuFromUi.map((row) => {
        const dayIndex = Number(row.dayIndex) || 1;
        const dayLabel = row.dayLabel || "Day " + dayIndex;

        const regName = (row.regularPlateName || "").toString();
        const hipName = (row.hipPlateName || "").toString();

        return {
          dayIndex,
          dayLabel,
          slot: row.slot,
          // Only keep names that still exist in the active Bank
          regularPlateName:
            regName && regNameSet.has(regName) ? regName : "",
          hipPlateName: hipName && hipNameSet.has(hipName) ? hipName : "",
          isOff: !!row.isOff,
        };
      })
    : [];

  if (!menu.length) {
    const days = Number(settings.days) || DEFAULT_SETTINGS.days;
    const slots =
      settings.slots && settings.slots.length
        ? settings.slots
        : DEFAULT_SETTINGS.slots;
    for (let dayIndex = 1; dayIndex <= days; dayIndex++) {
      const dayLabel = "Day " + dayIndex;
      for (let s = 0; s < slots.length; s++) {
        menu.push({
          dayIndex,
          dayLabel,
          slot: slots[s],
          regularPlateName: "",
          hipPlateName: "",
          isOff: false,
        });
      }
    }
  }

  menu.forEach((row) => {
    if (row.isOff) return;
    if (!syncSlots.includes(row.slot)) return;

    if (row.regularPlateName && !row.hipPlateName) {
      row.hipPlateName = row.regularPlateName;
    } else if (!row.regularPlateName && row.hipPlateName) {
      row.regularPlateName = row.hipPlateName;
    }
  });

  menu = generateMenuForProgram_(menu, "REG", settings);
  menu = generateMenuForProgram_(menu, "HIP", settings);

  return menu;
}

// --- MENU VALIDATION (copied) ---

function validateMenuForProgram_(menu, program) {
  if (!Array.isArray(menu)) throw new Error("Menu must be an array.");

  const settings = getSettings();
  const platesAll = getBankPlatesForProgram_(program);
  if (!platesAll.length)
    throw new Error(
      "No active plates in Bank for program " + program + "."
    );

  const currentWeek = getCurrentWeek_();
  const historyMaps = buildHistoryMaps_(platesAll);

  const plateByName = {};
  platesAll.forEach((p) => {
    plateByName[p.name] = p;
  });

  const usedBasesByMeal = {
    breakfast: new Set(),
    lunch: new Set(),
    dinner: new Set(),
    snack1: new Set(),
    snack2: new Set(),
    other: new Set(),
  };
  const usedPlatesByMeal = {
    breakfast: new Set(),
    lunch: new Set(),
    dinner: new Set(),
    snack1: new Set(),
    snack2: new Set(),
    other: new Set(),
  };
  const usedPlatesGlobal = new Set();

  const isHip = program === "HIP";

  const slotsOrder =
    settings.slots && settings.slots.length
      ? settings.slots
      : DEFAULT_SETTINGS.slots;
  const slotIndex = {};
  slotsOrder.forEach((s, i) => {
    slotIndex[s] = i;
  });

  const sortedMenu = menu.slice().sort((a, b) => {
    const da = Number(a.dayIndex) || 0;
    const db = Number(b.dayIndex) || 0;
    if (da !== db) return da - db;
    const sa = slotIndex[a.slot] ?? 999;
    const sb = slotIndex[b.slot] ?? 999;
    return sa - sb;
  });

  for (let row of sortedMenu) {
    const isOff = !!row.isOff;
    if (isOff) continue;

    const dayIndex = Number(row.dayIndex) || 0;
    const slot = row.slot;
    const dayLabel = row.dayLabel || "Day " + dayIndex;
    const plateName = isHip ? row.hipPlateName : row.regularPlateName;

    if (!plateName) continue;

    const plate = plateByName[plateName];
    if (!plate) {
      throw new Error(
        `Menu error (${program}): plate "${plateName}" ( ${dayLabel} – ${slot} ) not found or inactive.`
      );
    }

    if (!plateAllowedForSlot_(plate, slot, program, settings)) {
      throw new Error(
        `Menu error (${program}): "${plateName}" is not allowed in ${slot} on ${dayLabel} (meal/veg rule).`
      );
    }

    const mealKey = getMealKeyFromSlot_(slot);
    const rawMealCfg = settings.perMeal[mealKey] || {};
    const mealCfg = {
      cooldownWeeks: Number(rawMealCfg.cooldownWeeks) || 0,
      rotateByBase: !!rawMealCfg.rotateByBase,
      uniqueByBaseInWeek:
        mealKey === "snack1" ? false : !!rawMealCfg.uniqueByBaseInWeek,
    };
    const base = plate.base || "";

    if (
      !isPlateEligibleByCooldown_(
        plate,
        slot,
        settings,
        currentWeek,
        historyMaps
      )
    ) {
      throw new Error(
        `Menu error (${program}): "${plateName}" in ${slot} on ${dayLabel} violates cooldown for ${mealKey}.`
      );
    }

    const usedBaseSet = usedBasesByMeal[mealKey];
    const usedPlateSet = usedPlatesByMeal[mealKey];

    if (mealCfg.uniqueByBaseInWeek && mealKey !== "snack1") {
      if (usedBaseSet.has(base)) {
        throw new Error(
          `Menu error (${program}): base "${base}" repeated for ${mealKey} in the same week ( ${dayLabel} – ${slot} ).`
        );
      }
      usedBaseSet.add(base);
    } else {
      if (usedPlateSet.has(plateName) && mealKey !== "snack1") {
        throw new Error(
          `Menu error (${program}): plate "${plateName}" repeated for ${mealKey} in the same week ( ${dayLabel} – ${slot} ).`
        );
      }
      usedPlateSet.add(plateName);
    }

    if (usedPlatesGlobal.has(plateName) && mealKey !== "snack1") {
      throw new Error(
        `Menu error (${program}): plate "${plateName}" is used multiple times this week ( ${dayLabel} – ${slot} ).`
      );
    }
    usedPlatesGlobal.add(plateName);
  }

  return true;
}

function validateMenuServer(menu) {
  validateMenuForProgram_(menu, "REG");
  validateMenuForProgram_(menu, "HIP");
  return true;
}

// --- EXPORT JPG DATA (copied, but getBgDataUrl_ simplified) ---

function buildMenuByDayForProgram_(menuFromUi, program) {
  const menuByDay = {};
  const offDaysSet = {};

  menuFromUi.forEach((row) => {
    const d = Number(row.dayIndex) || 0;
    if (row.isOff) {
      offDaysSet[d] = true;
      return;
    }

    const plateName =
      program === "HIP" ? row.hipPlateName : row.regularPlateName;
    if (!plateName) return;

    if (!menuByDay[d]) menuByDay[d] = [];
    menuByDay[d].push({
      slot: row.slot,
      plateName,
    });
  });

  const offDays = Object.keys(offDaysSet).map((n) => Number(n));
  return { menuByDay, offDays };
}

// In Node we don’t pull from Drive; just return a static image URL or empty string.
function getBgDataUrl_() {
  // If your app is served from the domain root:
  return "/menu-bg.jpg";

  // If you serve it from a subfolder (e.g. /hg-menu/), this might be safer:
  // return "./menu-bg.jpg";
}


function exportMenuJpgData(menuFromUi, title, subtitle, program) {
  if (!Array.isArray(menuFromUi) || !menuFromUi.length) {
    throw new Error("No menu to export.");
  }

  const programKey = program === "HIP" ? "HIP" : "REG";

  validateMenuForProgram_(menuFromUi, programKey);

  const settings = getSettings();
  const days = Number(settings.days) || DEFAULT_SETTINGS.days;
  const slots =
    settings.slots && settings.slots.length
      ? settings.slots
      : DEFAULT_SETTINGS.slots;

  const slotsOrder = slots;
  const slotIndex = {};
  slotsOrder.forEach((s, i) => {
    slotIndex[s] = i;
  });

  const sorted = menuFromUi.slice().sort((a, b) => {
    const da = Number(a.dayIndex) || 0;
    const db = Number(b.dayIndex) || 0;
    if (da !== db) return da - db;
    const sa = slotIndex[a.slot] ?? 999;
    const sb = slotIndex[b.slot] ?? 999;
    return sa - sb;
  });

  const result = buildMenuByDayForProgram_(sorted, programKey);
  const menuByDay = result.menuByDay;
  const offDays = result.offDays;

  const effectiveTitle =
    title || "MENU " + (settings.menuNumber || getCurrentWeek_());
  const effectiveSubtitle =
    subtitle || (programKey === "HIP" ? "High in protein" : "");

  return {
    title: effectiveTitle,
    subtitle: effectiveSubtitle,
    program: programKey,
    days,
    slots: slotsOrder,
    menuByDay,
    offDays,
    backgroundUrl: getBgDataUrl_(),
  };
}

// --- MENU PERSISTENCE / STATE (Node) ---

async function saveMenuServerAsync(menuFromUi) {
  const norm = Array.isArray(menuFromUi)
    ? menuFromUi.map((row) => ({
        dayIndex: Number(row.dayIndex) || 1,
        dayLabel: row.dayLabel || "Day " + (Number(row.dayIndex) || 1),
        slot: row.slot,
        regularPlateName: row.regularPlateName || "",
        hipPlateName: row.hipPlateName || "",
        isOff: !!row.isOff,
      }))
    : [];
  await setProp(PROP_MENU, JSON.stringify(norm));
  return true;
}

async function clearMenuServerAsync() {
  await ensureSettingsLoaded();

  const settings = getSettings();
  const days = Number(settings.days) || DEFAULT_SETTINGS.days;
  const slots =
    settings.slots && settings.slots.length
      ? settings.slots
      : DEFAULT_SETTINGS.slots;

  // Build a fully blank menu (same shape as getStateServer)
  const menu = [];
  for (let dayIndex = 1; dayIndex <= days; dayIndex++) {
    const dayLabel = "Day " + dayIndex;
    for (let i = 0; i < slots.length; i++) {
      menu.push({
        dayIndex,
        dayLabel,
        slot: slots[i],
        regularPlateName: "",
        hipPlateName: "",
        isOff: false,
      });
    }
  }

  // Persist the cleared menu so it survives reloads
  await setProp(PROP_MENU, JSON.stringify(menu));

  // Clear undo history
  await deleteProp(PROP_UNDO);

  // Return the new menu to the client
  return menu;
}

async function getStateServer() {
  // FORCE REFRESH: Invalidate memory cache so we read fresh Settings/Bank from Sheet
  SETTINGS_LOADED = false;
  invalidateBankCache_(); 

  await ensureSettingsLoaded();
  await ensureBankLoaded();

  const settings = getSettings();
  const plates = getBankPlatesRaw_();
  const currentWeek = getCurrentWeek_();

  const rawMenu = await getProp(PROP_MENU);
  const rawUndo = await getProp(PROP_UNDO);

  let menu = [];
  if (rawMenu) {
    try {
      menu = JSON.parse(rawMenu) || [];
    } catch (e) {
      menu = [];
    }
  }

  if (!Array.isArray(menu)) menu = [];
  if (!menu.length) {
    const days = Number(settings.days) || DEFAULT_SETTINGS.days;
    const slots =
      settings.slots && settings.slots.length
        ? settings.slots
        : DEFAULT_SETTINGS.slots;

    for (let dayIndex = 1; dayIndex <= days; dayIndex++) {
      const dayLabel = "Day " + dayIndex;
      for (let i = 0; i < slots.length; i++) {
        menu.push({
          dayIndex,
          dayLabel,
          slot: slots[i],
          regularPlateName: "",
          hipPlateName: "",
          isOff: false,
        });
      }
    }
  }

  const hasUndo = !!rawUndo;

  return { settings, plates, currentWeek, menu, hasUndo };
}

// --- APPLY / UNDO (Node implementations) ---

async function applyMenuServerAsync(menuFromUi) {
  await ensureSettingsLoaded();
  await ensureBankLoaded();

  if (!Array.isArray(menuFromUi) || !menuFromUi.length) {
    throw new Error("No menu to apply.");
  }

  // Validate using the same rules as Apps Script
  validateMenuServer(menuFromUi);

  // Build nameToIndex from current bank values
  const nameToIndex = {};
  GLOBAL_BANK_VALUES.forEach((row, i) => {
    const name = row[0];
    if (name && !(name in nameToIndex)) {
      nameToIndex[name] = i;
    }
  });

  const dishes = menuFromUi
    .filter((r) => !r.isOff)
    .flatMap((r) => [r.regularPlateName, r.hipPlateName])
    .filter(Boolean);

  const uniqueDishes = Array.from(new Set(dishes));
  const currentWeek = getCurrentWeek_();

  const undo = {
    week: currentWeek,
    updates: [],
  };
  const seen = new Set();

  uniqueDishes.forEach((dish) => {
    const idx = nameToIndex[dish];
    if (idx === undefined) return;
    const row = GLOBAL_BANK_VALUES[idx];

    const prevLastSeen = row[8];
    const prevOcc = row[9];

    if (!seen.has(dish)) {
      undo.updates.push({
        name: dish,
        lastSeen: prevLastSeen,
        occurrence: prevOcc,
      });
      seen.add(dish);
    }

    const currOcc = Number(prevOcc) || 0;
    row[8] = String(currentWeek);
    row[9] = String(currOcc + 1);
  });

  // Write back to sheet
  const sheets = await getSheets();
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `${BANK_SHEET_NAME}!A2:M`,
    valueInputOption: "RAW",
    requestBody: { values: GLOBAL_BANK_VALUES },
  });

  invalidateBankCache_();
  await ensureBankLoaded();

  await setProp(PROP_UNDO, JSON.stringify(undo));

  return { currentWeek, updatedCount: uniqueDishes.length };
}

async function undoLastApplyServerAsync() {
  await ensureBankLoaded();

  const raw = await getProp(PROP_UNDO);
  if (!raw) throw new Error("No apply operation to undo.");

  let undo;
  try {
    undo = JSON.parse(raw);
  } catch (e) {
    throw new Error("Undo data corrupted.");
  }

  if (!undo || !Array.isArray(undo.updates) || !undo.updates.length) {
    throw new Error("No apply operation to undo.");
  }

  const nameToIndex = {};
  GLOBAL_BANK_VALUES.forEach((row, i) => {
    const name = row[0];
    if (name && !(name in nameToIndex)) {
      nameToIndex[name] = i;
    }
  });

  let restoredCount = 0;

  undo.updates.forEach((u) => {
    const idx = nameToIndex[u.name];
    if (idx === undefined) return;
    const row = GLOBAL_BANK_VALUES[idx];
    row[8] = u.lastSeen;
    row[9] = u.occurrence;
    restoredCount++;
  });

  const sheets = await getSheets();
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `${BANK_SHEET_NAME}!A2:M`,
    valueInputOption: "RAW",
    requestBody: { values: GLOBAL_BANK_VALUES },
  });

  invalidateBankCache_();
  await ensureBankLoaded();

  await deleteProp(PROP_UNDO);

  const currentWeek = getCurrentWeek_();
  return { currentWeek, restoredCount };
}

// --- BANK MUTATIONS (add/update/activate) ---

async function addPlateAsync(plate) {
  await ensureBankLoaded();

  if (!plate.name || !plate.name.trim()) {
    throw new Error("Plate name is required.");
  }
  if (!plate.meal || !plate.meal.trim()) {
    throw new Error("Meal type is required (Regular).");
  }

  const newRow = [
    plate.name.trim(), // A
    plate.base || "", // B
    plate.family || "", // C
    plate.protein || "", // D
    plate.carb || "", // E
    plate.meal.trim(), // F
    (plate.hipMeal || "").trim(), // G
    plate.vegetarian ? "TRUE" : "FALSE", // H
    "", // I lastSeen
    0, // J occurrence
    plate.costTier || "", // K
    plate.complexity || "", // L
    "TRUE", // M active
  ];

  const sheets = await getSheets();
  await sheets.spreadsheets.values.append({
    spreadsheetId: SPREADSHEET_ID,
    range: `${BANK_SHEET_NAME}!A2:M`,
    valueInputOption: "USER_ENTERED",
    insertDataOption: "INSERT_ROWS",
    requestBody: { values: [newRow] },
  });

  invalidateBankCache_();
  await ensureBankLoaded();
  return true;
}

async function setPlateActiveAsync(name, isActive) {
  await ensureBankLoaded();

  const active = !!isActive;
  let updated = false;

  GLOBAL_BANK_VALUES.forEach((row) => {
    if (row[0] === name) {
      row[12] = active ? "TRUE" : "FALSE";
      updated = true;
    }
  });

  if (!updated) throw new Error("Plate not found: " + name);

  const sheets = await getSheets();
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `${BANK_SHEET_NAME}!A2:M`,
    valueInputOption: "RAW",
    requestBody: { values: GLOBAL_BANK_VALUES },
  });

  invalidateBankCache_();
  await ensureBankLoaded();
  return true;
}

async function updatePlateAsync(originalName, plate) {
  await ensureBankLoaded();

  const orig = (originalName || "").trim();
  if (!orig) throw new Error("Original plate name is required.");

  let found = false;

  for (let i = 0; i < GLOBAL_BANK_VALUES.length; i++) {
    const row = GLOBAL_BANK_VALUES[i];
    if (row[0] === orig) {
      const vegetarian = !!plate.vegetarian;

      row[0] = (plate.name || "").trim();
      row[1] = plate.base || "";
      row[2] = plate.family || "";
      row[3] = plate.protein || "";
      row[4] = plate.carb || "";
      row[5] = plate.meal || "";
      row[6] = plate.hipMeal || "";
      row[7] = vegetarian ? "TRUE" : "FALSE";
      row[10] = plate.costTier || "";
      row[11] = plate.complexity || "";
      found = true;
      break;
    }
  }

  if (!found) {
    throw new Error("Plate not found: " + originalName);
  }

  const sheets = await getSheets();
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `${BANK_SHEET_NAME}!A2:M`,
    valueInputOption: "RAW",
    requestBody: { values: GLOBAL_BANK_VALUES },
  });

  invalidateBankCache_();
  await ensureBankLoaded();
  return true;
}

// --- WRAPPERS FOR PURE FUNCTIONS THAT NEED LOADED STATE ---

async function generateMenuServerAsync(menuFromUi) {
  await ensureSettingsLoaded();
  await ensureBankLoaded();
  return generateMenuServer(menuFromUi || []);
}

async function validateMenuServerAsync(menuFromUi) {
  await ensureSettingsLoaded();
  await ensureBankLoaded();
  return validateMenuServer(menuFromUi || []);
}

async function exportMenuJpgDataAsync(menuFromUi, title, subtitle, program) {
  await ensureSettingsLoaded();
  await ensureBankLoaded();
  return exportMenuJpgData(menuFromUi || [], title, subtitle, program);
}

// --- HTTP HANDLER (Vercel) ---

module.exports = async (req, res) => {
  const action = String(req.query.action || "").toLowerCase();

  try {
    let payload = {};
    if (req.method === "POST") {
      if (typeof req.body === "string") {
        try {
          payload = JSON.parse(req.body || "{}");
        } catch (e) {
          payload = {};
        }
      } else if (req.body && typeof req.body === "object") {
        payload = req.body;
      }
    }

    let result;

    if (!action || action === "state") {
      result = await getStateServer();
    } else if (action === "getsettings") {
      await ensureSettingsLoaded();
      result = getSettings();
    } else if (action === "savesettings") {
      result = await saveSettingsAsync(payload.settings || {});
    } else if (action === "savemenu") {
      result = await saveMenuServerAsync(payload.menu || []);
    } else if (action === "clearmenu") {
      result = await clearMenuServerAsync();
    } else if (action === "generatemenu") {
      result = await generateMenuServerAsync(payload.menu || []);
    } else if (action === "applymenu") {
      result = await applyMenuServerAsync(payload.menu || []);
    } else if (action === "undomenu") {
      result = await undoLastApplyServerAsync();
    } else if (action === "exportmenujpgdata") {
      const menu = payload.menu || [];
      const title = payload.title || "";
      const subtitle = payload.subtitle || "";
      const program = payload.program || "REG";
      result = await exportMenuJpgDataAsync(menu, title, subtitle, program);
    } else if (action === "addplate") {
      result = await addPlateAsync(payload.plate || payload);
    } else if (action === "updateplate") {
      result = await updatePlateAsync(
        payload.originalName || "",
        payload.plate || payload
      );
    } else if (action === "setplateactive") {
      result = await setPlateActiveAsync(payload.name || "", payload.isActive);
    } else {
      throw new Error("Unknown action: " + action);
    }

    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ ok: true, data: result }));
  } catch (err) {
    console.error(err);
    res.statusCode = 200; // match Apps Script (always 200 with ok:false)
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        ok: false,
        error: err && err.message ? err.message : String(err),
      })
    );
  }
};


