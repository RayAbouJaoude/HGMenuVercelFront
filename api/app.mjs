// api/app.mjs
// Vercel/Netlify serverless handler that emulates your old Apps Script actions.
// Implemented actions (fully wired):
//   - state
//   - getsettings
//   - addplate
//   - updateplate
//   - setplateactive
//   - savemenu
//
// TODO (still need porting from code.gs):
//   - generatemenu
//   - applymenu
//   - undomenu
//   - exportmenujpgdata
//   - eligiblemap
//
// For persistence of settings/menu, we use a simple key/value "State" sheet:
//   Sheet name: State
//   Columns: A = key, B = JSON string
//
// Keys used:
//   - "settings" -> JSON of settings object
//   - "menu"     -> JSON of latest menu
//   - "undo"     -> JSON of undo snapshot (for future use)

import { getSheetsClient, SPREADSHEET_ID } from "../lib/googleSheets.mjs";

// Range constants
const BANK_SHEET_NAME = "Bank";
const BANK_RANGE = `${BANK_SHEET_NAME}!A2:N`; // Covers your Bank columns (A–N)
const STATE_SHEET_NAME = "State"; // You'll need to create this sheet manually

// Default settings copied from code.gs
const DEFAULT_SETTINGS = {
  days: 6,
  slots: ["Breakfast", "Lunch A", "Lunch B", "Dinner", "Snack1", "Snack2"],

  // Regular profile
  allowMeatInLunchB: false,

  // HIP profile
  hipAllowMeatInLunchB: true,

  // Per-meal rules
  perMeal: {
    breakfast: { cooldownWeeks: 4, rotateByBase: false, uniqueByBaseInWeek: true },
    lunch: { cooldownWeeks: 5, rotateByBase: true, uniqueByBaseInWeek: true },
    dinner: { cooldownWeeks: 6, rotateByBase: false, uniqueByBaseInWeek: true },
    snack2: { cooldownWeeks: 3, rotateByBase: false, uniqueByBaseInWeek: true }
  }
};

// === Helper: parse JSON body (Vercel-style) ===
function getBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", chunk => {
      data += chunk;
    });
    req.on("end", () => {
      if (!data) {
        resolve({});
        return;
      }
      try {
        const json = JSON.parse(data);
        resolve(json);
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", err => reject(err));
  });
}

// === Helper: load raw rows from Bank sheet and map to plate objects ===
async function loadBankPlates(sheets) {
  const resp = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: BANK_RANGE
  });

  const rows = resp.data.values || [];

  // Bank columns per your HGMenuDataDev.xlsx:
  // A Plate Name | B Base | C Family | D Protein | E Carb
  // F Meal       | G HIPMeal | H Vegetarian | I Last Seen | J Occurrence
  // K Cost Tier  | L Complexity | M Active
  const plates = rows
    .map(row => {
      const name = row[0] || "";
      if (!name) return null;

      return {
        name,
        base: row[1] || "",
        family: row[2] || "",
        protein: row[3] || "",
        carb: row[4] || "",
        mealRegular: row[5] || "",
        hipMeal: row[6] || "",
        vegetarian: normalizeFlag(row[7], false),
        lastSeen: row[8] || "",
        occurrence: Number(row[9] || 0),
        costTier: row[10] || "",
        complexity: row[11] || "",
        active:
          row[12] === "" || row[12] === undefined
            ? true
            : normalizeFlag(row[12], true)
      };
    })
    .filter(Boolean);

  return { plates, rows };
}

// === Helper: flag normalization (like normalizeFlag_ in code.gs) ===
function normalizeFlag(value, defaultValue) {
  if (value === "" || value === null || value === undefined) return !!defaultValue;
  const s = String(value).trim().toLowerCase();
  if (["true", "yes", "y", "1"].includes(s)) return true;
  if (["false", "no", "n", "0"].includes(s)) return false;
  return !!defaultValue;
}

// === Helper: simple key/value state storage in "State" sheet ===
async function loadStateMap(sheets) {
  try {
    const resp = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: `${STATE_SHEET_NAME}!A2:B`
    });

    const rows = resp.data.values || [];
    const map = {};
    rows.forEach(row => {
      const key = row[0];
      const val = row[1];
      if (!key) return;
      map[key] = val;
    });
    return map;
  } catch (err) {
    // If sheet doesn't exist or no data yet, just return empty map
    console.warn("loadStateMap error (likely empty/absent State sheet):", err.message);
    return {};
  }
}

async function saveStateValue(sheets, key, obj) {
  const json = JSON.stringify(obj || null);

  // Read all rows to find existing key
  const resp = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `${STATE_SHEET_NAME}!A2:B`
  }).catch(() => ({ data: { values: [] } }));

  const rows = (resp.data && resp.data.values) || [];
  let foundIndex = -1;

  rows.forEach((row, idx) => {
    if (row[0] === key) {
      foundIndex = idx;
    }
  });

  if (foundIndex >= 0) {
    // Update existing row
    const rowNumber = 2 + foundIndex;
    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: `${STATE_SHEET_NAME}!A${rowNumber}:B${rowNumber}`,
      valueInputOption: "RAW",
      requestBody: {
        values: [[key, json]]
      }
    });
  } else {
    // Append new row
    await sheets.spreadsheets.values.append({
      spreadsheetId: SPREADSHEET_ID,
      range: `${STATE_SHEET_NAME}!A2:B`,
      valueInputOption: "RAW",
      requestBody: {
        values: [[key, json]]
      }
    });
  }
}

// === Helpers: settings & menu ===
async function loadSettings(sheets) {
  const stateMap = await loadStateMap(sheets);
  const raw = stateMap["settings"];
  if (!raw) return DEFAULT_SETTINGS;
  try {
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      perMeal: {
        ...DEFAULT_SETTINGS.perMeal,
        ...(parsed.perMeal || {})
      }
    };
  } catch (e) {
    console.warn("Invalid settings JSON in State sheet, using defaults:", e.message);
    return DEFAULT_SETTINGS;
  }
}

async function saveSettings(sheets, settings) {
  const safe = {
    ...DEFAULT_SETTINGS,
    ...(settings || {}),
    perMeal: {
      ...DEFAULT_SETTINGS.perMeal,
      ...((settings && settings.perMeal) || {})
    }
  };
  await saveStateValue(sheets, "settings", safe);
  return safe;
}

async function loadMenu(sheets) {
  const stateMap = await loadStateMap(sheets);
  const raw = stateMap["menu"];
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    console.warn("Invalid menu JSON in State sheet, returning empty:", e.message);
    return [];
  }
}

async function saveMenu(sheets, menu) {
  const safeMenu = Array.isArray(menu) ? menu : [];
  await saveStateValue(sheets, "menu", safeMenu);
  return safeMenu;
}

// === getCurrentWeek_ equivalent (uses Bank.lastSeen) ===
function computeCurrentWeekFromPlates(plates) {
  let maxSeen = 0;
  (plates || []).forEach(p => {
    const w = Number(p.lastSeen) || 0;
    if (w > maxSeen) maxSeen = w;
  });
  return maxSeen + 1;
}

// === Action handlers ===

async function handleState(sheets) {
  const { plates } = await loadBankPlates(sheets);
  const settings = await loadSettings(sheets);
  const menu = await loadMenu(sheets);
  const currentWeek = computeCurrentWeekFromPlates(plates);

  // Determine whether an undo snapshot exists in the State sheet.
  let hasUndo = false;
  try {
    const stateMap = await loadStateMap(sheets);
    const rawUndo = stateMap["undo"];
    if (rawUndo) {
      try {
        const undo = JSON.parse(rawUndo);
        if (
          undo &&
          typeof undo === "object" &&
          undo.plates &&
          Object.keys(undo.plates).length > 0
        ) {
          hasUndo = true;
        }
      } catch (e) {
        console.warn("Invalid undo JSON in State sheet, ignoring:", e.message);
      }
    }
  } catch (e) {
    console.warn("Error while checking undo state:", e.message);
  }

  return { settings, plates, currentWeek, menu, hasUndo };
}

async function handleClearMenu(sheets) {
  // Clear the stored menu and also clear undo for safety
  await saveMenu(sheets, []);
  try {
    await saveStateValue(sheets, "undo", null);
  } catch (e) {
    console.warn("Could not clear undo state:", e.message);
  }
  return true;
}

async function handleGetSettings(sheets) {
  const settings = await loadSettings(sheets);
  return settings;
}

async function handleSaveSettings(sheets, settings) {
  const saved = await saveSettings(sheets, settings);
  return saved;
}

async function handleAddPlate(sheets, plate) {
  if (!plate || !plate.name || !plate.name.trim()) {
    throw new Error("Plate name is required.");
  }
  if (!plate.meal && !plate.mealRegular) {
    throw new Error("Meal type is required (Regular).");
  }

  const resp = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: BANK_RANGE
  });

  const rows = resp.data.values || [];

  const vegetarian = !!(plate.vegetarian || plate.isVegetarian);
  const mealRegular = plate.mealRegular || plate.meal || "";
  const hipMeal = plate.hipMeal || "";

  const newRow = [
    plate.name || "",
    plate.base || "",
    plate.family || "",
    plate.protein || "",
    plate.carb || "",
    mealRegular,
    hipMeal,
    vegetarian ? "TRUE" : "FALSE",
    "", // Last Seen
    "0", // Occurrence
    plate.costTier || "",
    plate.complexity || "",
    "TRUE" // Active
  ];

  await sheets.spreadsheets.values.append({
    spreadsheetId: SPREADSHEET_ID,
    range: BANK_RANGE,
    valueInputOption: "USER_ENTERED",
    requestBody: {
      values: [newRow]
    }
  });

  return true;
}

async function handleSetPlateActive(sheets, name, isActive) {
  if (!name) throw new Error("Plate name is required.");
  const resp = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: BANK_RANGE
  });

  const rows = resp.data.values || [];
  let updated = false;

  const newRows = rows.map(row => {
    if (row[0] === name) {
      // Active is column M (index 12)
      const newRow = [...row];
      newRow[12] = isActive ? "TRUE" : "FALSE";
      updated = true;
      return newRow;
    }
    return row;
  });

  if (!updated) {
    throw new Error(`Plate not found: ${name}`);
  }

  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: BANK_RANGE,
    valueInputOption: "USER_ENTERED",
    requestBody: {
      values: newRows
    }
  });

  return true;
}

async function handleUpdatePlate(sheets, plate) {
  if (!plate || !plate.name) {
    throw new Error("Plate name is required for update.");
  }
  const name = plate.name;

  const resp = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: BANK_RANGE
  });

  const rows = resp.data.values || [];
  let updated = false;

  const newRows = rows.map(row => {
    if (row[0] === name) {
      const newRow = [...row];
      newRow[1] = plate.base || row[1]; // Base
      newRow[2] = plate.family || row[2]; // Family
      newRow[3] = plate.protein || row[3]; // Protein
      newRow[4] = plate.carb || row[4]; // Carb
      newRow[5] = plate.mealRegular || plate.meal || row[5]; // Meal
      newRow[6] = plate.hipMeal || row[6]; // HIPMeal
      newRow[7] = (plate.vegetarian || plate.isVegetarian) ? "TRUE" : "FALSE"; // Vegetarian
      newRow[10] = plate.costTier || row[10]; // Cost Tier
      newRow[11] = plate.complexity || row[11]; // Complexity
      newRow[12] = plate.active !== undefined ? (plate.active ? "TRUE" : "FALSE") : row[12]; // Active
      updated = true;
      return newRow;
    }
    return row;
  });

  if (!updated) {
    throw new Error(`Plate not found: ${name}`);
  }

  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: BANK_RANGE,
    valueInputOption: "USER_ENTERED",
    requestBody: {
      values: newRows
    }
  });

  return true;
}

async function handleSaveMenu(sheets, menuFromUi) {
  const menu = Array.isArray(menuFromUi) ? menuFromUi : [];
  await saveMenu(sheets, menu);
  return true;
}

async function handleApplyMenu(sheets, menuFromUi) {
  const menu = Array.isArray(menuFromUi) ? menuFromUi : [];
  if (!menu.length) {
    throw new Error("Menu is empty; nothing to apply.");
  }

  const { plates, rows } = await loadBankPlates(sheets);
  if (!plates.length || !rows.length) {
    throw new Error("No plates found in Bank sheet.");
  }

  // Week number we are applying *now*
  const weekToApply = computeCurrentWeekFromPlates(plates);

  // Map plate name -> row index + current history
  const plateRowInfo = new Map();
  rows.forEach((row, idx) => {
    const name = row[0];
    if (!name) return;
    if (!plateRowInfo.has(name)) {
      const lastSeen = row[8] || "";
      const occurrence = Number(row[9] || 0);
      plateRowInfo.set(name, { rowIndex: idx, lastSeen, occurrence });
    }
  });

  // Unique plate names used by this menu (REG + HIP, non-off days)
  const usedNames = new Set();
  menu.forEach((row) => {
    if (!row || row.isOff) return;
    if (row.regularPlateName) usedNames.add(row.regularPlateName);
    if (row.hipPlateName) usedNames.add(row.hipPlateName);
  });

  if (!usedNames.size) {
    throw new Error("No plates selected in this menu.");
  }

  const newRows = rows.map((row) => [...row]);
  const undoPlates = {};
  let updatedCount = 0;

  for (const name of usedNames) {
    const info = plateRowInfo.get(name);
    if (!info) {
      console.warn(`applymenu: plate not found in Bank: "${name}", skipping.`);
      continue;
    }

    const { rowIndex, lastSeen, occurrence } = info;
    const row = newRows[rowIndex];

    // Ensure A–M (13 columns)
    while (row.length < 13) row.push("");

    const prevOccurrence = Number(occurrence || 0);

    // Save previous history for undo
    undoPlates[name] = {
      lastSeen: lastSeen || "",
      occurrence: prevOccurrence,
    };

    // Update history
    row[8] = String(weekToApply);           // Last Seen (I)
    row[9] = String(prevOccurrence + 1);    // Occurrence (J)

    updatedCount++;
  }

  if (!updatedCount) {
    throw new Error("None of the plates in this menu exist in the Bank sheet.");
  }

  // Write updated Bank rows
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: BANK_RANGE,
    valueInputOption: "USER_ENTERED",
    requestBody: { values: newRows },
  });

  // Store undo snapshot and the menu we just applied
  const undoSnapshot = {
    appliedAt: new Date().toISOString(),
    appliedWeek: weekToApply,
    plates: undoPlates,
  };
  await saveStateValue(sheets, "undo", undoSnapshot);
  await saveMenu(sheets, menu);

  return {
    // This is the week we just applied (what the UI displays in the toast).
    currentWeek: weekToApply,
    updatedCount,
  };
}

async function handleUndoMenu(sheets) {
  // Load undo snapshot
  const stateMap = await loadStateMap(sheets);
  const rawUndo = stateMap["undo"];
  if (!rawUndo) {
    throw new Error("No undo information stored. Apply a menu first.");
  }

  let undo;
  try {
    undo = JSON.parse(rawUndo);
  } catch (e) {
    console.warn("Invalid undo JSON in State sheet:", e.message);
    throw new Error("Stored undo information is invalid; cannot undo.");
  }

  const plateSnapshots = (undo && undo.plates) || null;
  if (!plateSnapshots || typeof plateSnapshots !== "object") {
    throw new Error("Undo snapshot has no plate information.");
  }

  const { plates, rows } = await loadBankPlates(sheets);
  if (!plates.length || !rows.length) {
    throw new Error("Bank sheet is empty; nothing to undo.");
  }

  // Map plate name -> row index
  const nameToRowIndex = new Map();
  rows.forEach((row, idx) => {
    const name = row[0];
    if (!name) return;
    if (!nameToRowIndex.has(name)) {
      nameToRowIndex.set(name, idx);
    }
  });

  const newRows = rows.map((row) => [...row]);
  let restoredCount = 0;

  Object.entries(plateSnapshots).forEach(([name, snap]) => {
    const rowIndex = nameToRowIndex.get(name);
    if (rowIndex === undefined) {
      console.warn(`undomenu: plate not found in Bank: "${name}", skipping.`);
      return;
    }

    const row = newRows[rowIndex];
    while (row.length < 13) row.push("");

    const prevLastSeen =
      snap && snap.lastSeen !== undefined && snap.lastSeen !== null
        ? String(snap.lastSeen)
        : "";
    const prevOccurrence =
      snap && snap.occurrence !== undefined && snap.occurrence !== null
        ? String(snap.occurrence)
        : row[9] || "";

    row[8] = prevLastSeen;   // Last Seen
    row[9] = prevOccurrence; // Occurrence
    restoredCount++;
  });

  if (!restoredCount) {
    // Snapshot is useless; clear it to avoid user confusion.
    await saveStateValue(sheets, "undo", null);
    throw new Error("Undo snapshot did not match any plates in the Bank sheet.");
  }

  // Write reverted Bank rows
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: BANK_RANGE,
    valueInputOption: "USER_ENTERED",
    requestBody: { values: newRows },
  });

  // Clear undo so it’s single-use
  await saveStateValue(sheets, "undo", null);

  // Recompute currentWeek the same way handleState does
  const { plates: updatedPlates } = await loadBankPlates(sheets);
  const currentWeek = computeCurrentWeekFromPlates(updatedPlates);

  return {
    restoredCount,
    currentWeek,
  };
}

// Clear just clears the stored menu JSON; it does NOT touch history or undo.
async function handleClearMenu(sheets) {
  await saveMenu(sheets, []);
  return true;
}

// === MAIN HANDLER ===
export default async function handler(req, res) {
  // Basic CORS / headers
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.statusCode = 200;
    res.end();
    return;
  }

  const url = new URL(req.url, `http://${req.headers.host}`);
  const action = (url.searchParams.get("action") || "").toLowerCase();

  let payload = {};
  if (req.method === "POST") {
    try {
      payload = await getBody(req);
    } catch (err) {
      res.statusCode = 400;
      res.end(JSON.stringify({ ok: false, error: "Invalid JSON body." }));
      return;
    }
  }

  try {
    const sheets = await getSheetsClient();
    let data;

    if (!action || action === "state") {
      data = await handleState(sheets);
    } else if (action === "getsettings") {
      data = await handleGetSettings(sheets);
    } else if (action === "savesettings") {
      data = await handleSaveSettings(sheets, payload.settings || payload);
    } else if (action === "addplate") {
      data = await handleAddPlate(sheets, payload.plate || payload);
    } else if (action === "updateplate") {
      data = await handleUpdatePlate(sheets, payload.plate || payload);
    } else if (action === "setplateactive") {
      data = await handleSetPlateActive(sheets, payload.name, payload.isActive);
    } else if (action === "savemenu") {
      data = await handleSaveMenu(sheets, payload.menu || []);
    } else if (action === "clearmenu") {
      data = await handleClearMenu(sheets);
    }

    // === Still-to-port actions from Apps Script ===
    else if (action === "generatemenu") {
      // For now, just echo back what the UI sent.
      console.warn("generatemenu not yet implemented in Node backend; echoing menu.");
      data = payload.menu || [];
    } else if (action === "applymenu") {
      data = await handleApplyMenu(sheets, payload.menu || []);
    } else if (action === "undomenu") {
      data = await handleUndoMenu(sheets);
    } else if (action === "exportmenujpgdata") {
      console.warn("exportmenujpgdata not yet implemented in Node backend.");
      data = { dataUrl: "", message: "exportmenujpgdata not implemented yet" };
    } else if (action === "eligiblemap") {
      console.warn("eligiblemap not yet implemented in Node backend.");
      data = { eligible: {} };
    }
    else {
      throw new Error(`Unknown action: "${action}"`);
    }

    res.statusCode = 200;
    res.end(JSON.stringify({ ok: true, data }));
  } catch (err) {
    console.error("API error:", err);
    res.statusCode = 500;
    res.end(
      JSON.stringify({
        ok: false,
        error: err && err.message ? err.message : String(err)
      })
    );
  }
}
