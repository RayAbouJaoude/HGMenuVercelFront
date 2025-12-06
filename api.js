// api.js - Supabase Adapter

// --- CONFIGURATION ---
// TODO: Replace these with your actual Supabase Project URL and Anon Key
const SUPABASE_URL = "wtphmprdxoteopctkhym";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Ind0cGhtcHJkeG90ZW9wY3RraHltIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjUwMjY2MTgsImV4cCI6MjA4MDYwMjYxOH0.AZBKGTh46urNf20FkmyHGyD19Rbm9xuO8XHyTWhOe3A";

// Initialize Client
const { createClient } = supabase;
const db = createClient(SUPABASE_URL, SUPABASE_KEY);

// --- INTERNAL LOGIC ---

async function fetchState() {
  // Fetch everything in parallel
  const [platesRes, stateRes] = await Promise.all([
    db.from("plates").select("*").order("name"),
    db.from("app_state").select("*"),
  ]);

  if (platesRes.error) throw platesRes.error;
  if (stateRes.error) throw stateRes.error;

  const plates = platesRes.data;
  
  // Convert state rows (key/value) into an object map
  const stateMap = {};
  stateRes.data.forEach((row) => {
    stateMap[row.key] = row.value;
  });

  const settings = stateMap.settings || {}; // Logic to use defaults happens in UI if empty
  const menu = stateMap.menu || [];
  const undo = stateMap.undo || null;

  // Calc current week
  let maxSeen = 0;
  plates.forEach((p) => {
    const w = Number(p.last_seen) || 0;
    if (w > maxSeen) maxSeen = w;
  });
  const currentWeek = maxSeen + 1;

  // normalize plates to match old schema (camelCase vs snake_case)
  const normPlates = plates.map(p => ({
    name: p.name,
    base: p.base,
    family: p.family,
    protein: p.protein,
    carb: p.carb,
    mealRegular: p.meal_regular,
    hipMeal: p.meal_hip,
    vegetarian: p.vegetarian,
    lastSeen: p.last_seen,
    occurrence: p.occurrence,
    costTier: p.cost_tier,
    complexity: p.complexity,
    active: p.active
  }));

  return { settings, plates: normPlates, currentWeek, menu, hasUndo: !!undo };
}

async function saveSettings(settings) {
  const { error } = await db.from("app_state").upsert({ key: "settings", value: settings });
  if (error) throw error;
  return settings;
}

async function saveMenu(menu) {
  const { error } = await db.from("app_state").upsert({ key: "menu", value: menu });
  if (error) throw error;
  return true;
}

async function clearMenu() {
  // Clear menu
  // We don't delete the row, just empty the array
  // Also delete undo
  const { error: err1 } = await db.from("app_state").upsert({ key: "menu", value: [] });
  const { error: err2 } = await db.from("app_state").delete().eq("key", "undo");
  
  if (err1) throw err1;
  if (err2 && err2.code !== 'PGRST116') throw err2; // Ignore not found error
  
  return [];
}

async function applyMenu(menu) {
  // 1. Get current plates state for Undo
  const state = await fetchState();
  const currentWeek = state.currentWeek;
  const plates = state.plates;
  const plateMap = {};
  plates.forEach(p => plateMap[p.name] = p);

  // 2. Identify unique dishes used
  const dishes = new Set();
  menu.forEach(row => {
    if (!row.isOff) {
      if (row.regularPlateName) dishes.add(row.regularPlateName);
      if (row.hipPlateName) dishes.add(row.hipPlateName);
    }
  });

  const updates = [];
  const undoLog = [];

  dishes.forEach(name => {
    const p = plateMap[name];
    if (p) {
      undoLog.push({ name: p.name, lastSeen: p.lastSeen, occurrence: p.occurrence });
      updates.push({
        name: p.name,
        last_seen: currentWeek,
        occurrence: (Number(p.occurrence) || 0) + 1
      });
    }
  });

  // 3. Update DB (Sequential updates or upsert)
  // Upsert is safer/faster for batch
  if (updates.length > 0) {
    const { error } = await db.from("plates").upsert(updates, { onConflict: 'name' });
    if (error) throw error;
  }

  // 4. Save Undo
  const undoObj = { week: currentWeek, updates: undoLog };
  await db.from("app_state").upsert({ key: "undo", value: undoObj });

  return { currentWeek, updatedCount: updates.length };
}

async function undoMenu() {
  // 1. Get Undo data
  const { data, error } = await db.from("app_state").select("value").eq("key", "undo").single();
  if (error || !data) throw new Error("No undo available");
  
  const undo = data.value;
  const updates = undo.updates.map(u => ({
    name: u.name,
    last_seen: u.lastSeen,
    occurrence: u.occurrence
  }));

  // 2. Restore plates
  if (updates.length > 0) {
    const { error: upErr } = await db.from("plates").upsert(updates, { onConflict: 'name' });
    if (upErr) throw upErr;
  }

  // 3. Delete Undo key
  await db.from("app_state").delete().eq("key", "undo");

  // Recalculate week just for return value
  const state = await fetchState();
  return { currentWeek: state.currentWeek, restoredCount: updates.length };
}

async function addPlate(plate) {
  // Map back to snake_case
  const row = {
    name: plate.name,
    base: plate.base,
    family: plate.family,
    protein: plate.protein,
    carb: plate.carb,
    meal_regular: plate.meal,
    meal_hip: plate.hipMeal,
    vegetarian: plate.vegetarian,
    cost_tier: plate.costTier,
    complexity: plate.complexity,
    active: true,
    last_seen: 0,
    occurrence: 0
  };
  const { error } = await db.from("plates").insert(row);
  if (error) throw error;
  return true;
}

async function updatePlate(originalName, plate) {
  // Update logic: we match by name. 
  // NOTE: If you change the NAME, we need to handle ID. 
  // Ideally we use ID, but for now we rely on Name as unique key in logic.
  
  // If name changed, we really should use ID, but assuming name is key for now:
  const row = {
    name: plate.name, // If name changes, upsert might create new. Ideally we use ID.
    base: plate.base,
    family: plate.family,
    protein: plate.protein,
    carb: plate.carb,
    meal_regular: plate.meal,
    meal_hip: plate.hipMeal,
    vegetarian: plate.vegetarian,
    cost_tier: plate.costTier,
    complexity: plate.complexity
  };

  // If originalName !== plate.name, we technically need to update the row with originalName
  // But Supabase update requires a WHERE.
  const { error } = await db.from("plates")
    .update(row)
    .eq("name", originalName);
    
  if (error) throw error;
  return true;
}

async function setPlateActive(name, isActive) {
  const { error } = await db.from("plates").update({ active: isActive }).eq("name", name);
  if (error) throw error;
  return true;
}

// --- PUBLIC ROUTER ---
// Maps the old string actions to the new DB functions

const ACTIONS = {
  state: fetchState,
  getSettings: async () => (await fetchState()).settings,
  saveSettings: (body) => saveSettings(body.settings),
  saveMenu: (body) => saveMenu(body.menu),
  clearMenu: clearMenu,
  applyMenu: (body) => applyMenu(body.menu),
  undoMenu: undoMenu,
  addPlate: (body) => addPlate(body.plate || body),
  updatePlate: (body) => updatePlate(body.originalName, body.plate || body),
  setPlateActive: (body) => setPlateActive(body.name, body.isActive),
};

async function _dispatch(action, body) {
  const act = String(action || "").toLowerCase();
  // Find case-insensitive match
  const key = Object.keys(ACTIONS).find(k => k.toLowerCase() === act);
  
  if (!key) throw new Error("Unknown action: " + action);
  
  try {
    const result = await ACTIONS[key](body);
    return result; // Direct return, no { data: ... } wrapper needed for internal logic, but wrapper maintained below
  } catch (err) {
    console.error(err);
    throw err;
  }
}

// Global Wrappers
window.apiGet = async (action) => {
  return await _dispatch(action, null);
};

window.apiPost = async (action, body) => {
  return await _dispatch(action, body);
};