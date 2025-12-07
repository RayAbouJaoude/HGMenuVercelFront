// lib/backend.js
import { google } from 'googleapis';

// --- CONFIG ---
// SECURITY: Use Env Var. Fallback only for local dev if strictly necessary, but better to enforce Env Var.
const SPREADSHEET_ID = process.env.GOOGLE_SHEET_ID; 
if (!SPREADSHEET_ID) {
  throw new Error("Configuration Error: GOOGLE_SHEET_ID is missing from environment variables.");
}

const BANK_SHEET_NAME = "Bank";
const STATE_SHEET_NAME = "State";

const PROP_SETTINGS = "menuPlannerSettings";
const PROP_MENU = "menuPlannerMenu";
const PROP_UNDO = "menuPlannerUndo";

const DEFAULT_SETTINGS = {
  days: 6,
  slots: ["Breakfast", "Lunch A", "Lunch B", "Dinner", "Snack1", "Snack2"],
  allowMeatInLunchB: false,
  hipAllowMeatInLunchB: true,
  lunchAProteinLimits: { enabled: false, chicken: 3, beef: 2, fish: 1 },
  perMeal: {
    breakfast: { cooldownWeeks: 4, rotateByBase: false, uniqueByBaseInWeek: true },
    lunch: { cooldownWeeks: 5, rotateByBase: true, uniqueByBaseInWeek: true },
    dinner: { cooldownWeeks: 6, rotateByBase: false, uniqueByBaseInWeek: true },
    snack2: { cooldownWeeks: 3, rotateByBase: false, uniqueByBaseInWeek: true },
  },
};

// --- AUTH ---
const getServiceAccount = () => ({
  client_email: process.env.GOOGLE_CLIENT_EMAIL || process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
  private_key: (process.env.GOOGLE_PRIVATE_KEY || "").replace(/\\n/g, "\n"),
});

let sheetsClient = null;
async function getSheets() {
  if (!sheetsClient) {
    const creds = getServiceAccount();
    if (!creds.client_email || !creds.private_key) {
      throw new Error("Missing Google Credentials in Environment Variables");
    }
    const auth = new google.auth.JWT(
      creds.client_email,
      null,
      creds.private_key,
      ["https://www.googleapis.com/auth/spreadsheets"]
    );
    sheetsClient = google.sheets({ version: "v4", auth });
  }
  return sheetsClient;
}

// --- DYNAMIC HEADER HELPERS ---

/**
 * Creates a map of { "header_name_lowercase": column_index }
 */
function createHeaderMap(headerRow) {
  const map = {};
  headerRow.forEach((colName, index) => {
    if (colName) map[colName.trim().toLowerCase()] = index;
  });
  return map;
}

/**
 * Helper to safely get value by header name using the map
 */
function getVal(row, headerMap, ...keys) {
  for (const key of keys) {
    const idx = headerMap[key.toLowerCase()];
    if (idx !== undefined && row[idx] !== undefined) {
      return row[idx];
    }
  }
  return "";
}

/**
 * Helper to safely set value by header name
 */
function setVal(row, headerMap, key, value) {
  const idx = headerMap[key.toLowerCase()];
  if (idx !== undefined) {
    row[idx] = value;
  }
}

// --- DATA PARSING ---

function normalizeFlag(value, defaultValue) {
  if (value === undefined || value === null || value === "") return !!defaultValue;
  const s = String(value).trim().toLowerCase();
  if (s === "true" || s === "yes" || s === "1") return true;
  if (s === "false" || s === "no" || s === "0") return false;
  return !!defaultValue;
}

function parseSettings(rawJson) {
  const base = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  if (!rawJson) return base;
  try {
    const s = JSON.parse(rawJson);
    base.days = Number(s.days) || base.days;
    base.slots = Array.isArray(s.slots) && s.slots.length ? s.slots : base.slots;
    base.allowMeatInLunchB = s.allowMeatInLunchB ?? base.allowMeatInLunchB;
    base.hipAllowMeatInLunchB = s.hipAllowMeatInLunchB ?? base.hipAllowMeatInLunchB;
    
    // Merge perMeal
    const pm = s.perMeal || {};
    ["breakfast", "lunch", "dinner", "snack2"].forEach(k => {
      if (pm[k]) Object.assign(base.perMeal[k], pm[k]);
    });

    // Merge limits
    if (s.lunchAProteinLimits) Object.assign(base.lunchAProteinLimits, s.lunchAProteinLimits);
    return base;
  } catch (e) { return base; }
}

function parseBankRows(rows, headerMap) {
  return rows.map(row => {
    const name = getVal(row, headerMap, "name");
    if (!name) return null;

    return {
      name: name,
      base: getVal(row, headerMap, "base"),
      family: getVal(row, headerMap, "family"),
      protein: getVal(row, headerMap, "protein"),
      carb: getVal(row, headerMap, "carb"),
      mealRegular: getVal(row, headerMap, "mealreg", "meal regular"), 
      hipMeal: getVal(row, headerMap, "mealhip", "hip meal"),
      vegetarian: normalizeFlag(getVal(row, headerMap, "veg", "vegetarian"), false),
      lastSeen: getVal(row, headerMap, "lastseen", "last seen"),
      occurrence: getVal(row, headerMap, "occ", "occurrence"),
      costTier: getVal(row, headerMap, "cost", "cost tier"),
      complexity: getVal(row, headerMap, "complex", "complexity"),
      active: getVal(row, headerMap, "active") === "" ? true : normalizeFlag(getVal(row, headerMap, "active"), true)
    };
  }).filter(p => p);
}

// Fetch all necessary data in 1 API call
async function fetchFullState() {
  const sheets = await getSheets();
  const res = await sheets.spreadsheets.values.batchGet({
    spreadsheetId: SPREADSHEET_ID,
    // CHANGED: Read from A1 to get headers
    ranges: [`${STATE_SHEET_NAME}!A:B`, `${BANK_SHEET_NAME}!A1:M`], 
  });

  const stateRows = res.data.valueRanges[0].values || [];
  const allBankRows = res.data.valueRanges[1].values || [];

  const headerRow = allBankRows[0] || [];
  const bankDataRows = allBankRows.slice(1); // Exclude header for parsing
  const headerMap = createHeaderMap(headerRow);

  // Parse Props
  let rawSettings = null, rawMenu = null, rawUndo = null;
  stateRows.forEach(row => {
    if (row[0] === PROP_SETTINGS) rawSettings = row[1];
    if (row[0] === PROP_MENU) rawMenu = row[1];
    if (row[0] === PROP_UNDO) rawUndo = row[1];
  });

  const settings = parseSettings(rawSettings);
  const plates = parseBankRows(bankDataRows, headerMap);
  const menu = rawMenu ? JSON.parse(rawMenu) : [];
  const undo = rawUndo ? JSON.parse(rawUndo) : null;

  // Calculate currentWeek
  let maxSeen = 0;
  plates.forEach(p => {
    const w = Number(p.lastSeen) || 0;
    if (w > maxSeen) maxSeen = w;
  });
  const currentWeek = maxSeen + 1;

  // Return raw rows and map for writing operations
  return { settings, plates, menu, undo, currentWeek, bankDataRows, headerMap, headerRow };
}

// --- CRUD ACTIONS ---

async function handleGetState() {
  const { settings, plates, menu, undo, currentWeek } = await fetchFullState();
  
  // Skeleton menu if empty
  let finalMenu = menu;
  if (!Array.isArray(finalMenu) || !finalMenu.length) {
    finalMenu = [];
    const days = settings.days || 6;
    const slots = settings.slots || [];
    for (let d = 1; d <= days; d++) {
      for (const slot of slots) {
        finalMenu.push({ 
          dayIndex: d, dayLabel: "Day "+d, slot, 
          regularPlateName: "", hipPlateName: "", isOff: false 
        });
      }
    }
  }

  return { settings, plates, currentWeek, menu: finalMenu, hasUndo: !!undo };
}

async function handleSaveSettings(newSettings) {
  const sheets = await getSheets();
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `${STATE_SHEET_NAME}!A:B`,
  });
  const rows = res.data.values || [];
  
  const merged = parseSettings(JSON.stringify(newSettings));
  const jsonStr = JSON.stringify(merged);

  let rowIndex = rows.findIndex(r => r[0] === PROP_SETTINGS);
  if (rowIndex === -1) {
    rows.push([PROP_SETTINGS, jsonStr]);
  } else {
    rows[rowIndex][1] = jsonStr;
  }

  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `${STATE_SHEET_NAME}!A1:B${rows.length}`,
    valueInputOption: "RAW",
    requestBody: { values: rows },
  });

  return merged;
}

async function handleSaveMenu(menu) {
  const sheets = await getSheets();
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `${STATE_SHEET_NAME}!A:B`,
  });
  const rows = res.data.values || [];

  const jsonStr = JSON.stringify(menu || []);
  let rowIndex = rows.findIndex(r => r[0] === PROP_MENU);
  if (rowIndex === -1) {
    rows.push([PROP_MENU, jsonStr]);
  } else {
    rows[rowIndex][1] = jsonStr;
  }

  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `${STATE_SHEET_NAME}!A1:B${rows.length}`,
    valueInputOption: "RAW",
    requestBody: { values: rows },
  });
  return true;
}

async function handleClearMenu() {
  const { settings } = await fetchFullState();
  const menu = [];
  const days = settings.days || 6;
  const slots = settings.slots || [];
  for (let d = 1; d <= days; d++) {
    for (const slot of slots) {
      menu.push({ 
        dayIndex: d, dayLabel: "Day "+d, slot, 
        regularPlateName: "", hipPlateName: "", isOff: false 
      });
    }
  }

  const sheets = await getSheets();
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `${STATE_SHEET_NAME}!A:B`,
  });
  let rows = res.data.values || [];

  const menuStr = JSON.stringify(menu);
  const mIdx = rows.findIndex(r => r[0] === PROP_MENU);
  if (mIdx === -1) rows.push([PROP_MENU, menuStr]);
  else rows[mIdx][1] = menuStr;

  rows = rows.filter(r => r[0] !== PROP_UNDO);

  await sheets.spreadsheets.values.clear({ spreadsheetId: SPREADSHEET_ID, range: `${STATE_SHEET_NAME}!A1:B` });
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `${STATE_SHEET_NAME}!A1:B${rows.length}`,
    valueInputOption: "RAW",
    requestBody: { values: rows },
  });

  return menu;
}

async function handleApplyMenu(menu) {
  const { bankDataRows, headerMap, headerRow, currentWeek } = await fetchFullState();
  
  const uniqueDishes = new Set();
  (menu || []).forEach(row => {
    if (!row.isOff) {
      if (row.regularPlateName) uniqueDishes.add(row.regularPlateName);
      if (row.hipPlateName) uniqueDishes.add(row.hipPlateName);
    }
  });

  // Map name -> row index (relative to bankDataRows)
  const nameToIdx = {};
  bankDataRows.forEach((r, i) => { 
    const n = getVal(r, headerMap, "name");
    if (n) nameToIdx[n] = i; 
  });

  const undoUpdates = [];
  let updatedCount = 0;

  uniqueDishes.forEach(dish => {
    const i = nameToIdx[dish];
    if (i !== undefined) {
      const r = bankDataRows[i];
      // Pad if needed
      while(r.length < headerRow.length) r.push("");

      const oldLastSeen = getVal(r, headerMap, "lastseen", "last seen");
      const oldOcc = getVal(r, headerMap, "occ", "occurrence");

      undoUpdates.push({ name: dish, lastSeen: oldLastSeen, occurrence: oldOcc });
      
      setVal(r, headerMap, "lastseen", String(currentWeek));
      setVal(r, headerMap, "occ", String((Number(oldOcc) || 0) + 1));
      
      updatedCount++;
    }
  });

  const undoObj = { week: currentWeek, updates: undoUpdates };

  // Write back Bank (starting A2)
  const sheets = await getSheets();
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `${BANK_SHEET_NAME}!A2:M${bankDataRows.length + 1}`,
    valueInputOption: "RAW",
    requestBody: { values: bankDataRows },
  });

  // Write Undo
  const resState = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID, range: `${STATE_SHEET_NAME}!A:B`
  });
  const stateRows = resState.data.values || [];
  const jsonStr = JSON.stringify(undoObj);
  const uIdx = stateRows.findIndex(r => r[0] === PROP_UNDO);
  if (uIdx === -1) stateRows.push([PROP_UNDO, jsonStr]);
  else stateRows[uIdx][1] = jsonStr;

  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `${STATE_SHEET_NAME}!A1:B${stateRows.length}`,
    valueInputOption: "RAW",
    requestBody: { values: stateRows },
  });

  return { currentWeek, updatedCount };
}

async function handleUndoMenu() {
  const { bankDataRows, headerMap, headerRow, undo, currentWeek } = await fetchFullState();
  if (!undo) throw new Error("No undo available");

  const nameToIdx = {};
  bankDataRows.forEach((r, i) => { 
    const n = getVal(r, headerMap, "name");
    if (n) nameToIdx[n] = i; 
  });

  let restoredCount = 0;
  (undo.updates || []).forEach(u => {
    const i = nameToIdx[u.name];
    if (i !== undefined) {
      const r = bankDataRows[i];
      while(r.length < headerRow.length) r.push("");
      
      setVal(r, headerMap, "lastseen", u.lastSeen);
      setVal(r, headerMap, "occ", u.occurrence);
      restoredCount++;
    }
  });

  const sheets = await getSheets();
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `${BANK_SHEET_NAME}!A2:M${bankDataRows.length + 1}`,
    valueInputOption: "RAW",
    requestBody: { values: bankDataRows },
  });

  // Clear Undo
  const resState = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID, range: `${STATE_SHEET_NAME}!A:B`
  });
  let stateRows = resState.data.values || [];
  stateRows = stateRows.filter(r => r[0] !== PROP_UNDO);

  await sheets.spreadsheets.values.clear({ spreadsheetId: SPREADSHEET_ID, range: `${STATE_SHEET_NAME}!A1:B` });
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `${STATE_SHEET_NAME}!A1:B${stateRows.length}`,
    valueInputOption: "RAW",
    requestBody: { values: stateRows },
  });

  return { currentWeek, restoredCount };
}

async function handleAddPlate(plate) {
  // Fetch current structure to know header order
  const { headerMap, headerRow } = await fetchFullState();
  
  // Create empty row
  const newRow = new Array(headerRow.length).fill("");
  
  setVal(newRow, headerMap, "name", plate.name.trim());
  setVal(newRow, headerMap, "base", plate.base||"");
  setVal(newRow, headerMap, "family", plate.family||"");
  setVal(newRow, headerMap, "protein", plate.protein||"");
  setVal(newRow, headerMap, "carb", plate.carb||"");
  setVal(newRow, headerMap, "mealreg", plate.meal.trim());
  setVal(newRow, headerMap, "mealhip", (plate.hipMeal||"").trim());
  setVal(newRow, headerMap, "veg", plate.vegetarian?"TRUE":"FALSE");
  setVal(newRow, headerMap, "cost", plate.costTier||"");
  setVal(newRow, headerMap, "complex", plate.complexity||"");
  setVal(newRow, headerMap, "active", "TRUE");
  setVal(newRow, headerMap, "lastseen", "");
  setVal(newRow, headerMap, "occ", "0");

  const sheets = await getSheets();
  await sheets.spreadsheets.values.append({
    spreadsheetId: SPREADSHEET_ID, range: `${BANK_SHEET_NAME}!A:A`, 
    valueInputOption: "USER_ENTERED", insertDataOption: "INSERT_ROWS", 
    requestBody: { values: [newRow] },
  });
  return true;
}

async function handleUpdatePlate(originalName, plate) {
  const { bankDataRows, headerMap, headerRow } = await fetchFullState();
  
  const idx = bankDataRows.findIndex(r => getVal(r, headerMap, "name") === originalName);
  if (idx === -1) throw new Error("Plate not found");
  
  const r = bankDataRows[idx];
  while(r.length < headerRow.length) r.push("");

  setVal(r, headerMap, "name", plate.name.trim());
  setVal(r, headerMap, "base", plate.base||"");
  setVal(r, headerMap, "family", plate.family||"");
  setVal(r, headerMap, "protein", plate.protein||"");
  setVal(r, headerMap, "carb", plate.carb||"");
  setVal(r, headerMap, "mealreg", plate.meal.trim());
  setVal(r, headerMap, "mealhip", (plate.hipMeal||"").trim());
  setVal(r, headerMap, "veg", plate.vegetarian?"TRUE":"FALSE");
  setVal(r, headerMap, "cost", plate.costTier||"");
  setVal(r, headerMap, "complex", plate.complexity||"");
  // Preserve Stats/Active
  
  const sheets = await getSheets();
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID, 
    range: `${BANK_SHEET_NAME}!A${idx+2}:M${idx+2}`, // A2 start
    valueInputOption: "RAW", requestBody: { values: [r] }
  });
  return true;
}

async function handleSetPlateActive(name, isActive) {
  const { bankDataRows, headerMap, headerRow } = await fetchFullState();

  const idx = bankDataRows.findIndex(r => getVal(r, headerMap, "name") === name);
  if (idx === -1) throw new Error("Plate not found");

  const r = bankDataRows[idx];
  while(r.length < headerRow.length) r.push("");
  setVal(r, headerMap, "active", isActive ? "TRUE" : "FALSE");

  const sheets = await getSheets();
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID, 
    range: `${BANK_SHEET_NAME}!A${idx+2}:M${idx+2}`,
    valueInputOption: "RAW", requestBody: { values: [r] }
  });
  return true;
}

// --- MAIN DISPATCHER ---

export async function handleApiRequest(action, body, query) {
  const act = String(action || "").toLowerCase();
  
  try {
    let result;
    if (!act || act === "state") {
      result = await handleGetState();
    } else if (act === "getsettings") {
      const s = await fetchFullState();
      result = s.settings;
    } else if (act === "savesettings") {
      result = await handleSaveSettings(body.settings || {});
    } else if (act === "savemenu") {
      result = await handleSaveMenu(body.menu);
    } else if (act === "clearmenu") {
      result = await handleClearMenu();
    } else if (act === "applymenu") {
      result = await handleApplyMenu(body.menu);
    } else if (act === "undomenu") {
      result = await handleUndoMenu();
    } else if (act === "addplate") {
      result = await handleAddPlate(body.plate || body);
    } else if (act === "updateplate") {
      result = await handleUpdatePlate(body.originalName, body.plate || body);
    } else if (act === "setplateactive") {
      result = await handleSetPlateActive(body.name, body.isActive);
    } else {
      throw new Error("Unknown action: " + act);
    }

    return { statusCode: 200, body: { ok: true, data: result } };
  } catch (err) {
    console.error(err);
    return { statusCode: 200, body: { ok: false, error: err.message || String(err) } };
  }
}