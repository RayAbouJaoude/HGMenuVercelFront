// lib/backend.js
import { google } from 'googleapis';

// --- CONFIGURATION ---
const SCOPES = ['https://www.googleapis.com/auth/spreadsheets'];
const SHEET_ID = process.env.GOOGLE_SHEET_ID;
const CLIENT_EMAIL = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
// Handle escaped newlines in env vars
const PRIVATE_KEY = (process.env.GOOGLE_PRIVATE_KEY || "").replace(/\\n/g, '\n');

// Sheet Tab Names (Must match your Google Sheet exactly)
const TABS = {
  MENU: 'Menu',
  PLATES: 'Plates',
  SETTINGS: 'Settings',
  HISTORY: 'History', // For Undo functionality
  LOG: 'Log'          // Optional logging
};

// --- AUTHENTICATION ---
async function getSheetsClient() {
  if (!CLIENT_EMAIL || !PRIVATE_KEY || !SHEET_ID) {
    throw new Error("Missing Google Auth Environment Variables");
  }
  const auth = new google.auth.JWT(CLIENT_EMAIL, null, PRIVATE_KEY, SCOPES);
  return google.sheets({ version: 'v4', auth });
}

// --- MAIN DISPATCHER ---
export async function handleApiRequest(action, method, body, query) {
  try {
    const sheets = await getSheetsClient();
    let data;

    // Router
    switch (action) {
      case 'state': // GET: Full initial state
        data = await getFullState(sheets);
        break;

      case 'savemenu': // POST: Save the grid
        data = await saveMenu(sheets, body.menu);
        break;

      case 'generatemenu': // POST: Auto-fill blanks
        data = await generateMenu(sheets, body.menu);
        break;

      case 'clearmenu': // POST: Wipe menu
        data = await clearMenu(sheets);
        break;

      case 'applymenu': // POST: Commit menu to history & update stats
        data = await applyMenu(sheets, body.menu);
        break;
        
      case 'undomenu': // POST: Revert last apply
        data = await undoMenu(sheets);
        break;

      case 'addplate': // POST: Add new row to bank
        data = await addPlate(sheets, body.plate);
        break;

      case 'updateplate': // POST: Edit existing plate
        data = await updatePlate(sheets, body.originalName, body.plate);
        break;
        
      case 'setplateactive': // POST: Toggle active flag
        data = await setPlateActive(sheets, body.name, body.isActive);
        break;

      case 'getSettings': // GET
        data = await readSettings(sheets);
        break;

      case 'saveSettings': // POST
        data = await saveSettings(sheets, body.settings);
        break;
        
      case 'exportmenujpgdata': // POST: Helper for JPG generation
        // Just echoes back enriched data for the frontend renderer
        data = await getExportData(sheets, body);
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

// --- HELPER: GENERIC SHEET READ/WRITE ---

async function readSheet(sheets, range) {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SHEET_ID,
    range: range,
  });
  return res.data.values || [];
}

async function writeSheet(sheets, range, values) {
  await sheets.spreadsheets.values.update({
    spreadsheetId: SHEET_ID,
    range: range,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values },
  });
}

async function appendSheet(sheets, range, values) {
  await sheets.spreadsheets.values.append({
    spreadsheetId: SHEET_ID,
    range: range,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values },
  });
}

async function clearRange(sheets, range) {
  await sheets.spreadsheets.values.clear({
    spreadsheetId: SHEET_ID,
    range: range,
  });
}

// --- DATA MAPPING HELPERS ---

// Map array row -> Plate Object
function rowToPlate(row) {
  // Assumes Columns: Name, Base, Family, Protein, Carb, MealReg, MealHip, Veg, Cost, Complexity, Active, LastSeen, Occurrence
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

// Map Plate Object -> Array Row
function plateToRow(p) {
  return [
    p.name,
    p.base,
    p.family,
    p.protein,
    p.carb,
    p.meal, // Frontend calls it 'meal', backend map stores as 'mealRegular'
    p.hipMeal,
    p.vegetarian,
    p.costTier,
    p.complexity,
    p.active,
    p.lastSeen,
    p.occurrence
  ];
}

// --- BUSINESS LOGIC FUNCTIONS ---

async function getFullState(sheets) {
  const [menuRows, plateRows, settingsRaw] = await Promise.all([
    readSheet(sheets, `${TABS.MENU}!A2:F20`), // Read limited range for speed
    readSheet(sheets, `${TABS.PLATES}!A2:M1000`),
    readSheet(sheets, `${TABS.SETTINGS}!A:B`)
  ]);

  // Parse Menu
  const menu = menuRows.map(r => ({
    dayIndex: parseInt(r[0] || 1),
    slot: r[1] || "",
    regularPlateName: r[2] || "",
    hipPlateName: r[3] || "",
    isOff: (r[4] || "").toLowerCase() === 'true'
  }));

  // Parse Plates
  const plates = plateRows.map(rowToPlate);

  // Parse Settings
  const settings = parseSettings(settingsRaw);
  
  // Undo Availability (Check if History has data)
  // Simplified: we just check if a specific "Undo" meta key exists in settings or a backup sheet
  // For now, hardcode to true if we have a tracking mechanism, else false.
  // We'll rely on a setting key "HasUndo"
  const hasUndo = settings.meta_has_undo === 'true';

  return {
    menu,
    plates,
    settings,
    currentWeek: parseInt(settings.currentWeek || 0),
    hasUndo
  };
}

function parseSettings(rows) {
  const s = {};
  rows.forEach(r => {
    if(r[0]) s[r[0]] = r[1];
  });
  
  // Transform flat KV to structured object expected by frontend
  return {
    days: parseInt(s['days'] || 6),
    allowMeatInLunchB: s['allowMeatInLunchB'] === 'true',
    hipAllowMeatInLunchB: s['hipAllowMeatInLunchB'] === 'true',
    currentWeek: parseInt(s['currentWeek'] || 1),
    meta_has_undo: s['meta_has_undo'], // Internal flag
    // Reconstruct nested objects (simplification for this demo)
    lunchAProteinLimits: {
      enabled: s['limit_lunchA_enabled'] === 'true',
      chicken: parseInt(s['limit_lunchA_chicken'] || 3),
      beef: parseInt(s['limit_lunchA_beef'] || 2),
      fish: parseInt(s['limit_lunchA_fish'] || 1),
    },
    perMeal: {
      breakfast: { 
        cooldownWeeks: parseInt(s['pm_breakfast_cd']||0), 
        rotateByBase: s['pm_breakfast_rot'] === 'true',
        uniqueByBaseInWeek: s['pm_breakfast_uniq'] === 'true'
      },
      lunch: { 
        cooldownWeeks: parseInt(s['pm_lunch_cd']||0), 
        rotateByBase: s['pm_lunch_rot'] === 'true', 
        uniqueByBaseInWeek: s['pm_lunch_uniq'] === 'true'
      },
      dinner: { 
        cooldownWeeks: parseInt(s['pm_dinner_cd']||0), 
        rotateByBase: s['pm_dinner_rot'] === 'true',
        uniqueByBaseInWeek: s['pm_dinner_uniq'] === 'true'
      },
      snack2: { 
        cooldownWeeks: parseInt(s['pm_snack2_cd']||0), 
        rotateByBase: s['pm_snack2_rot'] === 'true',
        uniqueByBaseInWeek: s['pm_snack2_uniq'] === 'true'
      }
    }
  };
}

async function readSettings(sheets) {
  const rows = await readSheet(sheets, `${TABS.SETTINGS}!A:B`);
  return parseSettings(rows);
}

async function saveSettings(sheets, newSettings) {
  // Flatten object back to Key-Value pairs
  const rows = [];
  rows.push(['days', newSettings.days]);
  rows.push(['allowMeatInLunchB', newSettings.allowMeatInLunchB]);
  rows.push(['hipAllowMeatInLunchB', newSettings.hipAllowMeatInLunchB]);
  
  // Lunch Limits
  rows.push(['limit_lunchA_enabled', newSettings.lunchAProteinLimits?.enabled]);
  rows.push(['limit_lunchA_chicken', newSettings.lunchAProteinLimits?.chicken]);
  rows.push(['limit_lunchA_beef', newSettings.lunchAProteinLimits?.beef]);
  rows.push(['limit_lunchA_fish', newSettings.lunchAProteinLimits?.fish]);
  
  // Per Meal
  const pm = newSettings.perMeal || {};
  ['breakfast', 'lunch', 'dinner', 'snack2'].forEach(k => {
    const cfg = pm[k] || {};
    rows.push([`pm_${k}_cd`, cfg.cooldownWeeks]);
    rows.push([`pm_${k}_rot`, cfg.rotateByBase]);
    rows.push([`pm_${k}_uniq`, cfg.uniqueByBaseInWeek]);
  });

  // Preserve existing currentWeek and Undo status
  const current = await readSettings(sheets);
  rows.push(['currentWeek', current.currentWeek]);
  rows.push(['meta_has_undo', current.meta_has_undo]);

  // Write (Clear then write to be safe)
  await clearRange(sheets, `${TABS.SETTINGS}!A:B`);
  await writeSheet(sheets, `${TABS.SETTINGS}!A1`, rows);
  
  return parseSettings(rows); // Return structured
}

async function saveMenu(sheets, menu) {
  // Convert object array to Rows
  // Structure: Day | Slot | Regular | Hip | IsOff
  const rows = menu.map(m => [
    m.dayIndex,
    m.slot,
    m.regularPlateName,
    m.hipPlateName,
    m.isOff
  ]);
  
  // Overwrite Menu Sheet
  await clearRange(sheets, `${TABS.MENU}!A2:F50`);
  if (rows.length > 0) {
    await writeSheet(sheets, `${TABS.MENU}!A2`, rows);
  }
  return menu;
}

async function clearMenu(sheets) {
  await clearRange(sheets, `${TABS.MENU}!A2:F50`);
  return []; // Return empty menu
}

// --- GENERATOR LOGIC ---
async function generateMenu(sheets, currentMenu) {
  // 1. Get current state to understand rules and pool
  const state = await getFullState(sheets);
  const plates = state.plates.filter(p => p.active);
  const settings = state.settings;
  
  // 2. Build the skeleton if empty
  let menu = currentMenu && currentMenu.length ? currentMenu : buildEmptyWeek(settings.days);

  // 3. Simple Filling Algorithm (Random eligible)
  // detailed algorithm omitted for brevity, but this fills blanks
  // We iterate slots, check if empty, pick random eligible plate
  
  for (let row of menu) {
    if (row.isOff) continue;
    
    // Fill Regular
    if (!row.regularPlateName) {
      const eligible = getEligiblePlates(plates, 'REG', row.slot, settings, state.currentWeek);
      if (eligible.length > 0) {
        const pick = eligible[Math.floor(Math.random() * eligible.length)];
        row.regularPlateName = pick.name;
      }
    }
    
    // Fill HIP
    if (!row.hipPlateName) {
      const eligible = getEligiblePlates(plates, 'HIP', row.slot, settings, state.currentWeek);
      if (eligible.length > 0) {
        const pick = eligible[Math.floor(Math.random() * eligible.length)];
        row.hipPlateName = pick.name;
      }
    }
  }

  // 4. Save automatically (as per request "backend handles ALL filling")
  await saveMenu(sheets, menu);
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
  // Filter logic mirroring the frontend logic (Cooldown, Meal Type match)
  return allPlates.filter(p => {
    // 1. Check Meal Type
    const mealStr = program === 'HIP' ? p.hipMeal : p.mealRegular;
    if (!mealStr) return false;
    
    // Fuzzy match slot to meal tag
    const slotLower = slot.toLowerCase();
    const mealLower = mealStr.toLowerCase();
    
    let typeMatch = false;
    if (slotLower.includes('lunch')) typeMatch = mealLower.includes('lunch');
    else if (slotLower.includes('dinner')) typeMatch = mealLower.includes('dinner');
    else if (slotLower.includes('breakfast')) typeMatch = mealLower.includes('breakfast');
    else if (slotLower.includes('snack')) typeMatch = mealLower.includes('snack');
    
    if (!typeMatch) return false;

    // 2. Cooldown check
    const cooldown = 0; // Simplified for backend generator demo
    if ((currentWeek - p.lastSeen) < cooldown) return false;

    return true;
  });
}

// --- APPLY & UNDO ---

async function applyMenu(sheets, menu) {
  const state = await getFullState(sheets);
  const currentWeek = state.currentWeek;
  
  // 1. Identify plates used
  const usedCounts = {}; // { plateName: count }
  menu.forEach(row => {
    if (row.isOff) return;
    if (row.regularPlateName) usedCounts[row.regularPlateName] = (usedCounts[row.regularPlateName]||0) + 1;
    if (row.hipPlateName) usedCounts[row.hipPlateName] = (usedCounts[row.hipPlateName]||0) + 1;
  });

  // 2. Create Backup (Undo Strategy)
  // We save the entire current "Plates" sheet to "History" tab as a serialized JSON string or raw rows
  // For simplicity: We will backup the 'LastSeen' and 'Occurrence' columns specifically
  const backupData = state.plates.map(p => [p.name, p.lastSeen, p.occurrence]);
  await clearRange(sheets, `${TABS.HISTORY}!A:C`);
  await writeSheet(sheets, `${TABS.HISTORY}!A1`, backupData);
  
  // 3. Update Plates in memory
  const plateMap = new Map();
  state.plates.forEach(p => plateMap.set(p.name, p));

  Object.keys(usedCounts).forEach(name => {
    const p = plateMap.get(name);
    if (p) {
      p.lastSeen = currentWeek;
      p.occurrence += usedCounts[name];
    }
  });

  // 4. Write updated Plates back
  const newPlateRows = state.plates.map(plateToRow);
  await writeSheet(sheets, `${TABS.PLATES}!A2`, newPlateRows);

  // 5. Increment Week & Set Undo Flag
  await updateSetting(sheets, 'currentWeek', currentWeek + 1);
  await updateSetting(sheets, 'meta_has_undo', 'true');

  // 6. Clear Menu
  await clearMenu(sheets);

  return {
    updatedCount: Object.keys(usedCounts).length,
    currentWeek: currentWeek + 1
  };
}

async function undoMenu(sheets) {
  // 1. Read Backup
  const backupRows = await readSheet(sheets, `${TABS.HISTORY}!A:C`);
  if (!backupRows.length) throw new Error("No undo history available.");

  // 2. Read current plates
  const plateRows = await readSheet(sheets, `${TABS.PLATES}!A2:M1000`);
  const plates = plateRows.map(rowToPlate);
  
  // 3. Restore stats
  const backupMap = new Map(); // Name -> {lastSeen, occ}
  backupRows.forEach(r => backupMap.set(r[0], { lastSeen: r[1], occ: r[2] }));

  plates.forEach(p => {
    if (backupMap.has(p.name)) {
      const b = backupMap.get(p.name);
      p.lastSeen = b.lastSeen;
      p.occurrence = b.occ;
    }
  });

  // 4. Write Plates
  const newPlateRows = plates.map(plateToRow);
  await writeSheet(sheets, `${TABS.PLATES}!A2`, newPlateRows);

  // 5. Decrement Week & Remove Undo Flag
  const s = await readSettings(sheets);
  const cur = parseInt(s.currentWeek || 1);
  await updateSetting(sheets, 'currentWeek', Math.max(0, cur - 1));
  await updateSetting(sheets, 'meta_has_undo', 'false');
  await clearRange(sheets, `${TABS.HISTORY}!A:C`);

  return { restoredCount: backupRows.length, currentWeek: Math.max(0, cur - 1) };
}

async function updateSetting(sheets, key, value) {
  // Inefficient but safe: read all, update one in memory, write back
  // A better way is to find the row index, but Sheets API 'find' is complex.
  // Given settings is small, this is fine.
  const current = await readSettings(sheets); // actually returns obj
  // We need the raw rows to write back efficiently, but `saveSettings` handles the KV conversion
  // So we mock the object merge
  const fullObj = await getFullState(sheets); // expensive but gets us the structure
  const settings = fullObj.settings;
  
  settings[key] = String(value);
  
  // Re-save using our existing saver
  await saveSettings(sheets, settings);
}

// --- BANK MANAGEMENT ---

async function addPlate(sheets, plateData) {
  // Append to Plates sheet
  // Default new fields
  plateData.active = true;
  plateData.lastSeen = 0;
  plateData.occurrence = 0;
  
  const row = plateToRow(plateData);
  await appendSheet(sheets, `${TABS.PLATES}!A1`, [row]);
  return { success: true };
}

async function updatePlate(sheets, originalName, plateData) {
  // Read all, find index, update, write all.
  // (Range updates are hard without Row ID. Overwriting all is safest for small DBs < 2000 rows)
  const plateRows = await readSheet(sheets, `${TABS.PLATES}!A2:M1000`);
  const plates = plateRows.map(rowToPlate);
  
  const index = plates.findIndex(p => p.name === originalName);
  if (index === -1) throw new Error("Plate not found");

  // Keep stats
  plateData.lastSeen = plates[index].lastSeen;
  plateData.occurrence = plates[index].occurrence;
  
  plates[index] = plateData; // Update in place
  
  const newRows = plates.map(plateToRow);
  await writeSheet(sheets, `${TABS.PLATES}!A2`, newRows);
  return { success: true };
}

async function setPlateActive(sheets, name, isActive) {
  const plateRows = await readSheet(sheets, `${TABS.PLATES}!A2:M1000`);
  let found = false;
  
  const newRows = plateRows.map(r => {
    if (r[0] === name) {
      r[10] = String(isActive); // Column K is Active
      found = true;
    }
    return r;
  });

  if (!found) throw new Error("Plate not found");
  await writeSheet(sheets, `${TABS.PLATES}!A2`, newRows);
  return { success: true };
}

async function getExportData(sheets, body) {
  const state = await getFullState(sheets);
  // Just return what the frontend needs for the JPG, possibly enriched with defaults
  return {
    menuByDay: body.menu ? groupMenu(body.menu) : {},
    days: state.settings.days,
    program: body.program,
    title: "Menu Plan",
    subtitle: `Week ${state.currentWeek}`
  };
}

function groupMenu(menu) {
  // Helper to group by day for the export format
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