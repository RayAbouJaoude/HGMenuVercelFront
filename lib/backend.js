// lib/backend.js
import { google } from 'googleapis';

// --- CONFIG ---
const SPREADSHEET_ID = process.env.GOOGLE_SHEET_ID || "1LQ1qnNE-7dJuNAvc5-c0QZD-qdHBXBHOu2WHgD0H8vo";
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

// --- DATA HELPERS (Stateless) ---

// Helpers to parse raw strings/flags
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

function parseBankRows(rows) {
  return rows.map(row => {
    // A=0:Name, B=1:Base, C=2:Family, D=3:Prot, E=4:Carb, F=5:MealReg, G=6:MealHip, 
    // H=7:Veg, I=8:LastSeen, J=9:Occ, K=10:Cost, L=11:Complex, M=12:Active
    // Pad row to ensure index access
    const r = [...row];
    while(r.length < 13) r.push("");

    return {
      name: r[0],
      base: r[1],
      family: r[2],
      protein: r[3],
      carb: r[4],
      mealRegular: r[5],
      hipMeal: r[6],
      vegetarian: normalizeFlag(r[7], false),
      lastSeen: r[8],
      occurrence: r[9],
      costTier: r[10],
      complexity: r[11],
      active: r[12] === "" ? true : normalizeFlag(r[12], true)
    };
  }).filter(p => p.name); // Filter empty names
}

// Fetch all necessary data in 1 API call
async function fetchFullState() {
  const sheets = await getSheets();
  const res = await sheets.spreadsheets.values.batchGet({
    spreadsheetId: SPREADSHEET_ID,
    ranges: [`${STATE_SHEET_NAME}!A:B`, `${BANK_SHEET_NAME}!A2:M`],
  });

  const stateRows = res.data.valueRanges[0].values || [];
  const bankRows = res.data.valueRanges[1].values || [];

  // Parse Props
  let rawSettings = null, rawMenu = null, rawUndo = null;
  stateRows.forEach(row => {
    if (row[0] === PROP_SETTINGS) rawSettings = row[1];
    if (row[0] === PROP_MENU) rawMenu = row[1];
    if (row[0] === PROP_UNDO) rawUndo = row[1];
  });

  const settings = parseSettings(rawSettings);
  const plates = parseBankRows(bankRows);
  const menu = rawMenu ? JSON.parse(rawMenu) : [];
  const undo = rawUndo ? JSON.parse(rawUndo) : null;

  // Calculate currentWeek
  let maxSeen = 0;
  plates.forEach(p => {
    const w = Number(p.lastSeen) || 0;
    if (w > maxSeen) maxSeen = w;
  });
  const currentWeek = maxSeen + 1;

  return { settings, plates, menu, undo, currentWeek, bankRows }; // Return raw bankRows too for writing updates
}

// --- CRUD ACTIONS ---

async function handleGetState() {
  const { settings, plates, menu, undo, currentWeek } = await fetchFullState();
  
  // If menu is empty, return skeleton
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
  // Fetch existing state to get props row index/content
  const sheets = await getSheets();
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `${STATE_SHEET_NAME}!A:B`,
  });
  const rows = res.data.values || [];
  
  // Merge
  const merged = parseSettings(JSON.stringify(newSettings)); // Clean input
  const jsonStr = JSON.stringify(merged);

  let rowIndex = rows.findIndex(r => r[0] === PROP_SETTINGS);
  if (rowIndex === -1) {
    rows.push([PROP_SETTINGS, jsonStr]);
  } else {
    rows[rowIndex][1] = jsonStr;
  }

  // Write back State sheet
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
  
  // Build blank menu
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

  // Fetch State rows to update MENU and delete UNDO
  const sheets = await getSheets();
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `${STATE_SHEET_NAME}!A:B`,
  });
  let rows = res.data.values || [];

  // Update Menu
  const menuStr = JSON.stringify(menu);
  const mIdx = rows.findIndex(r => r[0] === PROP_MENU);
  if (mIdx === -1) rows.push([PROP_MENU, menuStr]);
  else rows[mIdx][1] = menuStr;

  // Delete Undo
  rows = rows.filter(r => r[0] !== PROP_UNDO);

  // Write
  await sheets.spreadsheets.values.clear({ spreadsheetId: SPREADSHEET_ID, range: `${STATE_SHEET_NAME}!A1:B` }); // Clear first to remove residuals
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `${STATE_SHEET_NAME}!A1:B${rows.length}`,
    valueInputOption: "RAW",
    requestBody: { values: rows },
  });

  return menu;
}

async function handleApplyMenu(menu) {
  const { bankRows, currentWeek } = await fetchFullState();
  const uniqueDishes = new Set();
  (menu || []).forEach(row => {
    if (!row.isOff) {
      if (row.regularPlateName) uniqueDishes.add(row.regularPlateName);
      if (row.hipPlateName) uniqueDishes.add(row.hipPlateName);
    }
  });

  // Map name -> row index
  const nameToIdx = {};
  bankRows.forEach((r, i) => { if (r[0]) nameToIdx[r[0]] = i; });

  const undoUpdates = [];
  let updatedCount = 0;

  uniqueDishes.forEach(dish => {
    const i = nameToIdx[dish];
    if (i !== undefined) {
      // Create undo record
      const r = bankRows[i];
      // Pad if needed for safety
      while(r.length < 13) r.push("");
      
      undoUpdates.push({ name: dish, lastSeen: r[8], occurrence: r[9] });
      
      // Update row
      r[8] = String(currentWeek);
      r[9] = String((Number(r[9]) || 0) + 1);
      updatedCount++;
    }
  });

  const undoObj = { week: currentWeek, updates: undoUpdates };

  // Update Bank
  const sheets = await getSheets();
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `${BANK_SHEET_NAME}!A2:M${bankRows.length + 1}`, // +1 because we read from A2 but indices are 0-based from A2? No, length matches. A2 start.
    valueInputOption: "RAW",
    requestBody: { values: bankRows },
  });

  // Write Undo to State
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
  const { bankRows, undo, currentWeek } = await fetchFullState();
  if (!undo) throw new Error("No undo available");

  const nameToIdx = {};
  bankRows.forEach((r, i) => { if (r[0]) nameToIdx[r[0]] = i; });

  let restoredCount = 0;
  (undo.updates || []).forEach(u => {
    const i = nameToIdx[u.name];
    if (i !== undefined) {
      const r = bankRows[i];
      while(r.length < 13) r.push("");
      r[8] = u.lastSeen;
      r[9] = u.occurrence;
      restoredCount++;
    }
  });

  // Update Bank
  const sheets = await getSheets();
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `${BANK_SHEET_NAME}!A2:M${bankRows.length + 1}`,
    valueInputOption: "RAW",
    requestBody: { values: bankRows },
  });

  // Remove Undo from State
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
  const newRow = [
    plate.name.trim(), plate.base||"", plate.family||"", plate.protein||"", plate.carb||"",
    plate.meal.trim(), (plate.hipMeal||"").trim(), plate.vegetarian?"TRUE":"FALSE",
    "", 0, plate.costTier||"", plate.complexity||"", "TRUE"
  ];
  const sheets = await getSheets();
  await sheets.spreadsheets.values.append({
    spreadsheetId: SPREADSHEET_ID, range: `${BANK_SHEET_NAME}!A2:M`, 
    valueInputOption: "USER_ENTERED", insertDataOption: "INSERT_ROWS", 
    requestBody: { values: [newRow] },
  });
  return true;
}

async function handleUpdatePlate(originalName, plate) {
  // Read whole bank to find row index
  const sheets = await getSheets();
  const res = await sheets.spreadsheets.values.get({ spreadsheetId: SPREADSHEET_ID, range: `${BANK_SHEET_NAME}!A2:M` });
  const rows = res.data.values || [];
  
  const idx = rows.findIndex(r => r[0] === originalName);
  if (idx === -1) throw new Error("Plate not found");
  
  const r = rows[idx];
  // Update fields A-G, K-L. Preserve H(Veg) logic, Preserve I,J (Stats), M (Active)
  r[0] = plate.name.trim(); r[1] = plate.base||""; r[2] = plate.family||"";
  r[3] = plate.protein||""; r[4] = plate.carb||""; r[5] = plate.meal||"";
  r[6] = plate.hipMeal||""; r[7] = plate.vegetarian?"TRUE":"FALSE";
  r[10] = plate.costTier||""; r[11] = plate.complexity||"";
  // Active state is managed by separate call, but let's ensure it exists
  while(r.length < 13) r.push("");

  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID, range: `${BANK_SHEET_NAME}!A${idx+2}:M${idx+2}`,
    valueInputOption: "RAW", requestBody: { values: [r] }
  });
  return true;
}

async function handleSetPlateActive(name, isActive) {
  const sheets = await getSheets();
  const res = await sheets.spreadsheets.values.get({ spreadsheetId: SPREADSHEET_ID, range: `${BANK_SHEET_NAME}!A2:M` });
  const rows = res.data.values || [];

  const idx = rows.findIndex(r => r[0] === name);
  if (idx === -1) throw new Error("Plate not found");

  const r = rows[idx];
  while(r.length < 13) r.push("");
  r[12] = isActive ? "TRUE" : "FALSE";

  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID, range: `${BANK_SHEET_NAME}!A${idx+2}:M${idx+2}`,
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