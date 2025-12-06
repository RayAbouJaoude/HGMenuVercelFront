// lib/backend.js
import { google } from 'googleapis';

// --- CONFIGURATION ---
const SCOPES = ['https://www.googleapis.com/auth/spreadsheets'];

// ADAPTER: Matching your EXISTING Sheet Structure
const TABS = {
  PLATES: 'Bank',   // Your existing plate database
  STATE: 'State'    // Your Key-Value store (Menu, Settings, History)
};

// --- AUTHENTICATION ---
async function getSheetsClient() {
  const CLIENT_EMAIL = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || 
                       process.env.GOOGLE_CLIENT_EMAIL || 
                       process.env.SERVICE_ACCOUNT_EMAIL;
  const SHEET_ID = process.env.GOOGLE_SHEET_ID;
  
  let rawKey = process.env.GOOGLE_PRIVATE_KEY || process.env.PRIVATE_KEY;
  if (rawKey && rawKey.startsWith('"') && rawKey.endsWith('"')) rawKey = rawKey.slice(1, -1);
  const PRIVATE_KEY = rawKey ? rawKey.replace(/\\n/g, '\n') : "";

  const missing = [];
  if (!SHEET_ID) missing.push("GOOGLE_SHEET_ID");
  if (!CLIENT_EMAIL) missing.push("GOOGLE_CLIENT_EMAIL");
  if (!PRIVATE_KEY || PRIVATE_KEY.length < 50) missing.push("GOOGLE_PRIVATE_KEY");

  if (missing.length > 0) {
    console.error("❌ CRITICAL CONFIG ERROR");
    console.error("Missing:", missing.join(", "));
    throw new Error(`Server Config Error: Missing ${missing.join(", ")}`);
  }

  const auth = new google.auth.JWT(CLIENT_EMAIL, null, PRIVATE_KEY, SCOPES);
  return google.sheets({ version: 'v4', auth });
}

// --- MAIN DISPATCHER ---
export async function handleApiRequest(action, method, body, query) {
  try {
    const sheets = await getSheetsClient();
    const sheetId = process.env.GOOGLE_SHEET_ID; 

    let data;

    switch (action) {
      case 'state': // GET Full State
        data = await getFullState(sheets, sheetId);
        break;

      case 'savemenu': // POST
        data = await saveMenu(sheets, sheetId, body.menu);
        break;

      case 'generatemenu': // POST
        data = await generateMenu(sheets, sheetId, body.menu);
        break;

      case 'clearmenu': // POST
        data = await clearMenu(sheets, sheetId);
        break;

      case 'applymenu': // POST
        data = await applyMenu(sheets, sheetId, body.menu);
        break;
        
      case 'undomenu': // POST
        data = await undoMenu(sheets, sheetId);
        break;

      case 'addplate': // POST
        data = await addPlate(sheets, sheetId, body.plate);
        break;

      case 'updateplate': // POST
        data = await updatePlate(sheets, sheetId, body.originalName, body.plate);
        break;
        
      case 'setplateactive': // POST
        data = await setPlateActive(sheets, sheetId, body.name, body.isActive);
        break;

      case 'getSettings': // GET
        data = await getSettings(sheets, sheetId);
        break;

      case 'saveSettings': // POST
        data = await saveSettings(sheets, sheetId, body.settings);
        break;
        
      case 'exportmenujpgdata': // POST
        data = await getExportData(sheets, sheetId, body);
        break;

      default:
        return {
          statusCode: 400,
          body: { ok: false, error: `Unknown action: ${action}` }
        };
    }

    return {
      statusCode: 200,
      body: { ok: true, data }
    };

  } catch (err) {
    console.error(`Backend Error [${action}]:`, err);
    return {
      statusCode: 500,
      body: { ok: false, error: err.message || "Internal Server Error" }
    };
  }
}

// --- SMART SHEET HELPERS ---

async function getSheetTabs(sheets, sheetId) {
  try {
    const meta = await sheets.spreadsheets.get({ spreadsheetId: sheetId });
    return meta.data.sheets.map(s => s.properties.title);
  } catch (e) { return []; }
}

async function readSheet(sheets, sheetId, range) {
  try {
    const res = await sheets.spreadsheets.values.get({ spreadsheetId: sheetId, range });
    return res.data.values || [];
  } catch (err) {
    if (err.message && err.message.includes("Unable to parse range")) {
      const tabName = range.split("!")[0];
      const actualTabs = await getSheetTabs(sheets, sheetId);
      throw new Error(`Database Error: Tab '${tabName}' missing. Available: ${actualTabs.join(", ")}`);
    }
    throw err;
  }
}

async function writeSheet(sheets, sheetId, range, values) {
  await sheets.spreadsheets.values.update({
    spreadsheetId: sheetId, range, valueInputOption: 'USER_ENTERED', requestBody: { values }
  });
}

async function appendSheet(sheets, sheetId, range, values) {
  await sheets.spreadsheets.values.append({
    spreadsheetId: sheetId, range, valueInputOption: 'USER_ENTERED', requestBody: { values }
  });
}

// --- STATE MANAGEMENT (KEY-VALUE STORE) ---
// This assumes 'State' tab has Col A (Key) and Col B (Value - usually JSON)

async function fetchStateMap(sheets, sheetId) {
  const rows = await readSheet(sheets, sheetId, `${TABS.STATE}!A:B`);
  const map = new Map();
  // Row 0 might be headers, but we scan all
  rows.forEach((r, index) => {
    if (r[0]) map.set(r[0], { value: r[1], rowIndex: index + 1 });
  });
  return map;
}

async function saveStateKey(sheets, sheetId, key, valueObj) {
  const map = await fetchStateMap(sheets, sheetId);
  const stringValue = JSON.stringify(valueObj);
  
  if (map.has(key)) {
    // Update existing row
    const rowIndex = map.get(key).rowIndex;
    await writeSheet(sheets, sheetId, `${TABS.STATE}!B${rowIndex}`, [[stringValue]]);
  } else {
    // Append new row
    await appendSheet(sheets, sheetId, `${TABS.STATE}!A:B`, [[key, stringValue]]);
  }
}

// --- DATA MAPPERS (BANK) ---

function rowToPlate(row) {
  // Mapping Bank Columns: 0:Name, 1:Base, 2:Family, 3:Protein, 4:Carb, 5:MealReg, 6:HipMeal, 7:Veg, 8:Cost, 9:Complex, 10:Active, 11:LastSeen, 12:Occ
  return {
    name: row[0] || "",
    base: row[1] || "",
    family: row[2] || "",
    protein: row[3] || "",
    carb: row[4] || "",
    mealRegular: row[5] || "",
    hipMeal: row[6] || "",
    vegetarian: (row[7] || "").toLowerCase() === 'true',
    costTier: row[8] || "",
    complexity: row[9] || "",
    active: (row[10] || "").toLowerCase() === 'true',
    lastSeen: parseInt(row[11] || "0"),
    occurrence: parseInt(row[12] || "0"),
  };
}

function plateToRow(p) {
  return [
    p.name, p.base, p.family, p.protein, p.carb, p.mealRegular, p.hipMeal,
    p.vegetarian, p.costTier, p.complexity, p.active, p.lastSeen, p.occurrence
  ];
}

// --- BUSINESS LOGIC ---

async function getFullState(sheets, sheetId) {
  const [plateRows, stateMap] = await Promise.all([
    readSheet(sheets, sheetId, `${TABS.PLATES}!A2:M1000`),
    fetchStateMap(sheets, sheetId)
  ]);

  const plates = plateRows.map(rowToPlate);

  // Parse JSON from State tab
  const menuJson = stateMap.get('menu')?.value;
  const menu = menuJson ? JSON.parse(menuJson) : [];
  
  const settingsJson = stateMap.get('settings')?.value;
  const settings = settingsJson ? JSON.parse(settingsJson) : { days: 6, currentWeek: 1 };
  
  const historyJson = stateMap.get('history')?.value;
  const hasUndo = !!(historyJson && historyJson !== 'null');

  return {
    menu,
    plates,
    settings,
    currentWeek: parseInt(settings.currentWeek || 0),
    hasUndo
  };
}

// GET Settings specifically
async function getSettings(sheets, sheetId) {
  const map = await fetchStateMap(sheets, sheetId);
  const json = map.get('settings')?.value;
  return json ? JSON.parse(json) : { days: 6 };
}

// SAVE Settings
async function saveSettings(sheets, sheetId, settings) {
  // Preserve currentWeek if it exists in DB but not in payload
  const current = await getSettings(sheets, sheetId);
  if (settings.currentWeek === undefined && current.currentWeek !== undefined) {
    settings.currentWeek = current.currentWeek;
  }
  await saveStateKey(sheets, sheetId, 'settings', settings);
  return settings;
}

// SAVE Menu
async function saveMenu(sheets, sheetId, menu) {
  await saveStateKey(sheets, sheetId, 'menu', menu);
  return menu;
}

// CLEAR Menu
async function clearMenu(sheets, sheetId) {
  await saveStateKey(sheets, sheetId, 'menu', []);
  return [];
}

// GENERATE
async function generateMenu(sheets, sheetId, currentMenu) {
  const state = await getFullState(sheets, sheetId);
  const plates = state.plates.filter(p => p.active);
  const settings = state.settings;
  
  let menu = currentMenu && currentMenu.length ? currentMenu : buildEmptyWeek(settings.days);

  for (let row of menu) {
    if (row.isOff) continue;
    if (!row.regularPlateName) {
      const eligible = getEligiblePlates(plates, 'REG', row.slot, settings, state.currentWeek);
      if (eligible.length > 0) row.regularPlateName = eligible[Math.floor(Math.random() * eligible.length)].name;
    }
    if (!row.hipPlateName) {
      const eligible = getEligiblePlates(plates, 'HIP', row.slot, settings, state.currentWeek);
      if (eligible.length > 0) row.hipPlateName = eligible[Math.floor(Math.random() * eligible.length)].name;
    }
  }

  await saveMenu(sheets, sheetId, menu);
  return menu;
}

function buildEmptyWeek(days) {
  const slots = ["Breakfast", "Lunch A", "Lunch B", "Dinner", "Snack1", "Snack2"];
  const menu = [];
  for (let d = 1; d <= days; d++) {
    slots.forEach(slot => {
      menu.push({ dayIndex: d, slot, regularPlateName:"", hipPlateName:"", isOff: false });
    });
  }
  return menu;
}

function getEligiblePlates(allPlates, program, slot, settings, currentWeek) {
  return allPlates.filter(p => {
    const mealStr = program === 'HIP' ? p.hipMeal : p.mealRegular;
    if (!mealStr) return false;
    const slotLower = slot.toLowerCase();
    const mealLower = mealStr.toLowerCase();
    let typeMatch = false;
    if (slotLower.includes('lunch')) typeMatch = mealLower.includes('lunch');
    else if (slotLower.includes('dinner')) typeMatch = mealLower.includes('dinner');
    else if (slotLower.includes('breakfast')) typeMatch = mealLower.includes('breakfast');
    else if (slotLower.includes('snack')) typeMatch = mealLower.includes('snack');
    return typeMatch;
  });
}

// APPLY
async function applyMenu(sheets, sheetId, menu) {
  const state = await getFullState(sheets, sheetId);
  const currentWeek = state.currentWeek;
  
  const usedCounts = {}; 
  menu.forEach(row => {
    if (row.isOff) return;
    if (row.regularPlateName) usedCounts[row.regularPlateName] = (usedCounts[row.regularPlateName]||0) + 1;
    if (row.hipPlateName) usedCounts[row.hipPlateName] = (usedCounts[row.hipPlateName]||0) + 1;
  });

  // Backup History to State key 'history'
  // We store a simplified map: { plateName: { lastSeen, occ } }
  const backupMap = {};
  state.plates.forEach(p => {
    if (usedCounts[p.name]) {
      backupMap[p.name] = { lastSeen: p.lastSeen, occ: p.occurrence };
    }
  });
  await saveStateKey(sheets, sheetId, 'history', backupMap);

  // Update Plates
  const plateMap = new Map();
  state.plates.forEach(p => plateMap.set(p.name, p));

  Object.keys(usedCounts).forEach(name => {
    const p = plateMap.get(name);
    if (p) {
      p.lastSeen = currentWeek;
      p.occurrence += usedCounts[name];
    }
  });

  const newPlateRows = state.plates.map(plateToRow);
  await writeSheet(sheets, sheetId, `${TABS.PLATES}!A2`, newPlateRows);

  // Update Week
  state.settings.currentWeek = currentWeek + 1;
  await saveSettings(sheets, sheetId, state.settings);

  await clearMenu(sheets, sheetId);

  return { updatedCount: Object.keys(usedCounts).length, currentWeek: currentWeek + 1 };
}

// UNDO
async function undoMenu(sheets, sheetId) {
  const map = await fetchStateMap(sheets, sheetId);
  const historyJson = map.get('history')?.value;
  if (!historyJson) throw new Error("No undo history available.");

  const backupMap = JSON.parse(historyJson);
  const plateRows = await readSheet(sheets, sheetId, `${TABS.PLATES}!A2:M1000`);
  const plates = plateRows.map(rowToPlate);

  // Restore
  let restoredCount = 0;
  plates.forEach(p => {
    if (backupMap[p.name]) {
      p.lastSeen = backupMap[p.name].lastSeen;
      p.occurrence = backupMap[p.name].occ;
      restoredCount++;
    }
  });

  const newPlateRows = plates.map(plateToRow);
  await writeSheet(sheets, sheetId, `${TABS.PLATES}!A2`, newPlateRows);

  // Revert Week
  const settings = await getSettings(sheets, sheetId);
  settings.currentWeek = Math.max(0, (settings.currentWeek || 1) - 1);
  await saveSettings(sheets, sheetId, settings);

  // Clear History
  await saveStateKey(sheets, sheetId, 'history', null);

  return { restoredCount, currentWeek: settings.currentWeek };
}

// BANK OPS
async function addPlate(sheets, sheetId, plateData) {
  plateData.active = true;
  plateData.lastSeen = 0;
  plateData.occurrence = 0;
  plateData.mealRegular = plateData.meal; // Fix naming mismatch
  const row = plateToRow(plateData);
  await appendSheet(sheets, sheetId, `${TABS.PLATES}!A1`, [row]);
  return { success: true };
}

async function updatePlate(sheets, sheetId, originalName, plateData) {
  const plateRows = await readSheet(sheets, sheetId, `${TABS.PLATES}!A2:M1000`);
  const plates = plateRows.map(rowToPlate);
  const index = plates.findIndex(p => p.name === originalName);
  if (index === -1) throw new Error("Plate not found");

  plateData.lastSeen = plates[index].lastSeen;
  plateData.occurrence = plates[index].occurrence;
  plateData.mealRegular = plateData.meal; // Fix naming mismatch
  plates[index] = plateData; 
  
  const newRows = plates.map(plateToRow);
  await writeSheet(sheets, sheetId, `${TABS.PLATES}!A2`, newRows);
  return { success: true };
}

async function setPlateActive(sheets, sheetId, name, isActive) {
  const plateRows = await readSheet(sheets, sheetId, `${TABS.PLATES}!A2:M1000`);
  const newRows = plateRows.map(r => {
    if (r[0] === name) r[10] = String(isActive); 
    return r;
  });
  await writeSheet(sheets, sheetId, `${TABS.PLATES}!A2`, newRows);
  return { success: true };
}

async function getExportData(sheets, sheetId, body) {
  const state = await getFullState(sheets, sheetId);
  return {
    menuByDay: body.menu ? groupMenu(body.menu) : {},
    days: state.settings.days,
    program: body.program,
    title: "Menu Plan",
    subtitle: `Week ${state.currentWeek}`
  };
}

function groupMenu(menu) {
  const byDay = {};
  menu.forEach(r => {
    if(!byDay[r.dayIndex]) byDay[r.dayIndex] = [];
    byDay[r.dayIndex].push({
      slot: r.slot,
      plateName: r.program === 'HIP' ? r.hipPlateName : r.regularPlateName
    });
  });
  return byDay;
}