// lib/backend.js
import { google } from 'googleapis';

// --- CONFIGURATION ---
const SCOPES = ['https://www.googleapis.com/auth/spreadsheets'];

// IMPORTANT: These must match your Google Sheet Tab names EXACTLY (Case sensitive)
const TABS = {
  MENU: 'Menu',
  PLATES: 'Plates',
  SETTINGS: 'Settings',
  HISTORY: 'History',
  LOG: 'Log'
};

// --- AUTHENTICATION ---
async function getSheetsClient() {
  // Auto-detect email variable name
  const CLIENT_EMAIL = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || 
                       process.env.GOOGLE_CLIENT_EMAIL || 
                       process.env.SERVICE_ACCOUNT_EMAIL;

  const SHEET_ID = process.env.GOOGLE_SHEET_ID;

  // Fix Private Key formatting
  let rawKey = process.env.GOOGLE_PRIVATE_KEY || process.env.PRIVATE_KEY;
  if (rawKey && rawKey.startsWith('"') && rawKey.endsWith('"')) {
    rawKey = rawKey.slice(1, -1);
  }
  const PRIVATE_KEY = rawKey ? rawKey.replace(/\\n/g, '\n') : "";

  // Validation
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
      case 'state': 
        data = await getFullState(sheets, sheetId);
        break;

      case 'savemenu': 
        data = await saveMenu(sheets, sheetId, body.menu);
        break;

      case 'generatemenu': 
        data = await generateMenu(sheets, sheetId, body.menu);
        break;

      case 'clearmenu': 
        data = await clearMenu(sheets, sheetId);
        break;

      case 'applymenu': 
        data = await applyMenu(sheets, sheetId, body.menu);
        break;
        
      case 'undomenu': 
        data = await undoMenu(sheets, sheetId);
        break;

      case 'addplate': 
        data = await addPlate(sheets, sheetId, body.plate);
        break;

      case 'updateplate': 
        data = await updatePlate(sheets, sheetId, body.originalName, body.plate);
        break;
        
      case 'setplateactive': 
        data = await setPlateActive(sheets, sheetId, body.name, body.isActive);
        break;

      case 'getSettings': 
        data = await readSettings(sheets, sheetId);
        break;

      case 'saveSettings': 
        data = await saveSettings(sheets, sheetId, body.settings);
        break;
        
      case 'exportmenujpgdata': 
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

// --- SMART SHEET ACCESS ---

async function getSheetTabs(sheets, sheetId) {
  try {
    const meta = await sheets.spreadsheets.get({ spreadsheetId: sheetId });
    return meta.data.sheets.map(s => s.properties.title);
  } catch (e) {
    return ["(Could not fetch tabs)"];
  }
}

async function readSheet(sheets, sheetId, range) {
  try {
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: sheetId,
      range: range,
    });
    return res.data.values || [];
  } catch (err) {
    // SMART ERROR HANDLING
    if (err.message && err.message.includes("Unable to parse range")) {
      const tabName = range.split("!")[0];
      const actualTabs = await getSheetTabs(sheets, sheetId);
      
      console.error(`❌ TAB ERROR: Code looked for '${tabName}' but it wasn't found.`);
      console.error(`✅ AVAILABLE TABS: ${actualTabs.map(t => `'${t}'`).join(", ")}`);
      
      throw new Error(`Database Error: Tab '${tabName}' missing. Available: ${actualTabs.join(", ")}`);
    }
    throw err;
  }
}

async function writeSheet(sheets, sheetId, range, values) {
  // Write needs to be robust too
  try {
    await sheets.spreadsheets.values.update({
      spreadsheetId: sheetId,
      range: range,
      valueInputOption: 'USER_ENTERED',
      requestBody: { values },
    });
  } catch (err) {
    if (err.message && err.message.includes("Unable to parse range")) {
      const tabName = range.split("!")[0];
      const actualTabs = await getSheetTabs(sheets, sheetId);
      throw new Error(`Database Error: Tab '${tabName}' missing. Available: ${actualTabs.join(", ")}`);
    }
    throw err;
  }
}

async function appendSheet(sheets, sheetId, range, values) {
  await sheets.spreadsheets.values.append({
    spreadsheetId: sheetId,
    range: range,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values },
  });
}

async function clearRange(sheets, sheetId, range) {
  try {
    await sheets.spreadsheets.values.clear({
      spreadsheetId: sheetId,
      range: range,
    });
  } catch (err) {
    // If clearing a non-existent sheet, we can probably ignore it, but safe to throw
    console.warn(`Warning: Could not clear range ${range}: ${err.message}`);
  }
}

// --- DATA MAPPERS ---

function rowToPlate(row) {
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
    p.name,
    p.base,
    p.family,
    p.protein,
    p.carb,
    p.meal, 
    p.hipMeal,
    p.vegetarian,
    p.costTier,
    p.complexity,
    p.active,
    p.lastSeen,
    p.occurrence
  ];
}

// --- BUSINESS LOGIC ---

async function getFullState(sheets, sheetId) {
  // We read them sequentially now to catch specific tab errors better
  const menuRows = await readSheet(sheets, sheetId, `${TABS.MENU}!A2:F20`);
  const plateRows = await readSheet(sheets, sheetId, `${TABS.PLATES}!A2:M1000`);
  const settingsRaw = await readSheet(sheets, sheetId, `${TABS.SETTINGS}!A:B`);

  const menu = menuRows.map(r => ({
    dayIndex: parseInt(r[0] || 1),
    slot: r[1] || "",
    regularPlateName: r[2] || "",
    hipPlateName: r[3] || "",
    isOff: (r[4] || "").toLowerCase() === 'true'
  }));

  const plates = plateRows.map(rowToPlate);
  const settings = parseSettings(settingsRaw);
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
  
  return {
    days: parseInt(s['days'] || 6),
    allowMeatInLunchB: s['allowMeatInLunchB'] === 'true',
    hipAllowMeatInLunchB: s['hipAllowMeatInLunchB'] === 'true',
    currentWeek: parseInt(s['currentWeek'] || 1),
    meta_has_undo: s['meta_has_undo'],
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

async function readSettings(sheets, sheetId) {
  const rows = await readSheet(sheets, sheetId, `${TABS.SETTINGS}!A:B`);
  return parseSettings(rows);
}

async function saveSettings(sheets, sheetId, newSettings) {
  const rows = [];
  rows.push(['days', newSettings.days]);
  rows.push(['allowMeatInLunchB', newSettings.allowMeatInLunchB]);
  rows.push(['hipAllowMeatInLunchB', newSettings.hipAllowMeatInLunchB]);
  
  rows.push(['limit_lunchA_enabled', newSettings.lunchAProteinLimits?.enabled]);
  rows.push(['limit_lunchA_chicken', newSettings.lunchAProteinLimits?.chicken]);
  rows.push(['limit_lunchA_beef', newSettings.lunchAProteinLimits?.beef]);
  rows.push(['limit_lunchA_fish', newSettings.lunchAProteinLimits?.fish]);
  
  const pm = newSettings.perMeal || {};
  ['breakfast', 'lunch', 'dinner', 'snack2'].forEach(k => {
    const cfg = pm[k] || {};
    rows.push([`pm_${k}_cd`, cfg.cooldownWeeks]);
    rows.push([`pm_${k}_rot`, cfg.rotateByBase]);
    rows.push([`pm_${k}_uniq`, cfg.uniqueByBaseInWeek]);
  });

  const current = await readSettings(sheets, sheetId);
  rows.push(['currentWeek', current.currentWeek]);
  rows.push(['meta_has_undo', current.meta_has_undo]);

  await clearRange(sheets, sheetId, `${TABS.SETTINGS}!A:B`);
  await writeSheet(sheets, sheetId, `${TABS.SETTINGS}!A1`, rows);
  
  return parseSettings(rows);
}

async function saveMenu(sheets, sheetId, menu) {
  const rows = menu.map(m => [
    m.dayIndex,
    m.slot,
    m.regularPlateName,
    m.hipPlateName,
    m.isOff
  ]);
  
  await clearRange(sheets, sheetId, `${TABS.MENU}!A2:F50`);
  if (rows.length > 0) {
    await writeSheet(sheets, sheetId, `${TABS.MENU}!A2`, rows);
  }
  return menu;
}

async function clearMenu(sheets, sheetId) {
  await clearRange(sheets, sheetId, `${TABS.MENU}!A2:F50`);
  return [];
}

async function generateMenu(sheets, sheetId, currentMenu) {
  const state = await getFullState(sheets, sheetId);
  const plates = state.plates.filter(p => p.active);
  const settings = state.settings;
  
  let menu = currentMenu && currentMenu.length ? currentMenu : buildEmptyWeek(settings.days);

  for (let row of menu) {
    if (row.isOff) continue;
    
    if (!row.regularPlateName) {
      const eligible = getEligiblePlates(plates, 'REG', row.slot, settings, state.currentWeek);
      if (eligible.length > 0) {
        const pick = eligible[Math.floor(Math.random() * eligible.length)];
        row.regularPlateName = pick.name;
      }
    }
    
    if (!row.hipPlateName) {
      const eligible = getEligiblePlates(plates, 'HIP', row.slot, settings, state.currentWeek);
      if (eligible.length > 0) {
        const pick = eligible[Math.floor(Math.random() * eligible.length)];
        row.hipPlateName = pick.name;
      }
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
    
    if (!typeMatch) return false;

    // Use logic matching frontend for cooldowns
    return true; 
  });
}

async function applyMenu(sheets, sheetId, menu) {
  const state = await getFullState(sheets, sheetId);
  const currentWeek = state.currentWeek;
  
  const usedCounts = {}; 
  menu.forEach(row => {
    if (row.isOff) return;
    if (row.regularPlateName) usedCounts[row.regularPlateName] = (usedCounts[row.regularPlateName]||0) + 1;
    if (row.hipPlateName) usedCounts[row.hipPlateName] = (usedCounts[row.hipPlateName]||0) + 1;
  });

  const backupData = state.plates.map(p => [p.name, p.lastSeen, p.occurrence]);
  await clearRange(sheets, sheetId, `${TABS.HISTORY}!A:C`);
  await writeSheet(sheets, sheetId, `${TABS.HISTORY}!A1`, backupData);
  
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

  await updateSetting(sheets, sheetId, 'currentWeek', currentWeek + 1);
  await updateSetting(sheets, sheetId, 'meta_has_undo', 'true');

  await clearMenu(sheets, sheetId);

  return {
    updatedCount: Object.keys(usedCounts).length,
    currentWeek: currentWeek + 1
  };
}

async function undoMenu(sheets, sheetId) {
  const backupRows = await readSheet(sheets, sheetId, `${TABS.HISTORY}!A:C`);
  if (!backupRows.length) throw new Error("No undo history available.");

  const plateRows = await readSheet(sheets, sheetId, `${TABS.PLATES}!A2:M1000`);
  const plates = plateRows.map(rowToPlate);
  
  const backupMap = new Map(); 
  backupRows.forEach(r => backupMap.set(r[0], { lastSeen: r[1], occ: r[2] }));

  plates.forEach(p => {
    if (backupMap.has(p.name)) {
      const b = backupMap.get(p.name);
      p.lastSeen = b.lastSeen;
      p.occurrence = b.occ;
    }
  });

  const newPlateRows = plates.map(plateToRow);
  await writeSheet(sheets, sheetId, `${TABS.PLATES}!A2`, newPlateRows);

  const s = await readSettings(sheets, sheetId);
  const cur = parseInt(s.currentWeek || 1);
  await updateSetting(sheets, sheetId, 'currentWeek', Math.max(0, cur - 1));
  await updateSetting(sheets, sheetId, 'meta_has_undo', 'false');
  await clearRange(sheets, sheetId, `${TABS.HISTORY}!A:C`);

  return { restoredCount: backupRows.length, currentWeek: Math.max(0, cur - 1) };
}

async function updateSetting(sheets, sheetId, key, value) {
  const fullObj = await getFullState(sheets, sheetId); 
  const settings = fullObj.settings;
  settings[key] = String(value);
  await saveSettings(sheets, sheetId, settings);
}

async function addPlate(sheets, sheetId, plateData) {
  plateData.active = true;
  plateData.lastSeen = 0;
  plateData.occurrence = 0;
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
  
  plates[index] = plateData; 
  
  const newRows = plates.map(plateToRow);
  await writeSheet(sheets, sheetId, `${TABS.PLATES}!A2`, newRows);
  return { success: true };
}

async function setPlateActive(sheets, sheetId, name, isActive) {
  const plateRows = await readSheet(sheets, sheetId, `${TABS.PLATES}!A2:M1000`);
  let found = false;
  
  const newRows = plateRows.map(r => {
    if (r[0] === name) {
      r[10] = String(isActive); 
      found = true;
    }
    return r;
  });

  if (!found) throw new Error("Plate not found");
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