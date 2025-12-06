// api.js - Supabase Adapter

// --- CONFIGURATION ---
// TODO: Replace these with your actual Supabase Project URL and Anon Key
const SUPABASE_URL = "https://wtphmprdxoteopctkhym.supabase.co";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Ind0cGhtcHJkeG90ZW9wY3RraHltIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjUwMjY2MTgsImV4cCI6MjA4MDYwMjYxOH0.AZBKGTh46urNf20FkmyHGyD19Rbm9xuO8XHyTWhOe3A";

const DEFAULT_SETTINGS = {
  days: 6,
  slots: ["Breakfast", "Lunch A", "Lunch B", "Dinner", "Snack1", "Snack2"],
  allowMeatInLunchB: false,
  hipAllowMeatInLunchB: true,
  lunchAProteinLimits: {
    enabled: false,
    chicken: 3,
    beef: 2,
    fish: 1
  },
  perMeal: {
    breakfast: { cooldownWeeks: 4, rotateByBase: false, uniqueByBaseInWeek: true },
    lunch: { cooldownWeeks: 5, rotateByBase: true, uniqueByBaseInWeek: true },
    dinner: { cooldownWeeks: 6, rotateByBase: false, uniqueByBaseInWeek: true },
    snack2: { cooldownWeeks: 3, rotateByBase: false, uniqueByBaseInWeek: true },
  },
};

// --- INITIALIZATION ---
let db = null;

function initSupabase() {
  if (typeof supabase === 'undefined') {
    console.error("CRITICAL ERROR: Supabase SDK is not loaded. Check your HTML file.");
    alert("System Error: Supabase SDK missing. See console.");
    return null;
  }
  
  if (!db) {
    try {
      const { createClient } = supabase;
      db = createClient(SUPABASE_URL, SUPABASE_KEY);
    } catch (err) {
      console.error("Failed to initialize Supabase client:", err);
      alert("Database connection failed. Check API Keys in api.js");
    }
  }
  return db;
}

// --- INTERNAL LOGIC ---

async function fetchState() {
  const client = initSupabase();
  if (!client) throw new Error("Database not initialized");

  // Fetch everything in parallel
  const [platesRes, stateRes] = await Promise.all([
    client.from("plates").select("*").order("name"),
    client.from("app_state").select("*"),
  ]);

  if (platesRes.error) throw platesRes.error;
  if (stateRes.error) throw stateRes.error;

  const plates = platesRes.data;
  
  // Convert state rows (key/value) into an object map
  const stateMap = {};
  stateRes.data.forEach((row) => {
    stateMap[row.key] = row.value;
  });

  const rawSettings = stateMap.settings || {};
  
  // Deep-ish merge to ensure critical structures like perMeal exist
  const settings = {
    ...DEFAULT_SETTINGS,
    ...rawSettings,
    lunchAProteinLimits: {
      ...DEFAULT_SETTINGS.lunchAProteinLimits,
      ...(rawSettings.lunchAProteinLimits || {})
    },
    perMeal: {
      ...DEFAULT_SETTINGS.perMeal,
      ...(rawSettings.perMeal || {})
    }
  };
  
  // Ensure slots is a valid array
  if (!Array.isArray(settings.slots) || settings.slots.length === 0) {
    settings.slots = DEFAULT_SETTINGS.slots;
  }

  let menu = stateMap.menu || [];
  const undo = stateMap.undo || null;

  // Build Skeleton if Menu is Empty
  if (!menu.length) {
    const days = Number(settings.days) || DEFAULT_SETTINGS.days;
    const slots = settings.slots;
    
    for (let dayIndex = 1; dayIndex <= days; dayIndex++) {
      const dayLabel = "Day " + dayIndex;
      for (let s = 0; s < slots.length; s++) {
        menu.push({ 
          dayIndex, 
          dayLabel, 
          slot: slots[s], 
          regularPlateName: "", 
          hipPlateName: "", 
          isOff: false 
        });
      }
    }
  }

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
  const client = initSupabase();
  const { error } = await client.from("app_state").upsert({ key: "settings", value: settings });
  if (error) throw error;
  return settings;
}

async function saveMenu(menu) {
  const client = initSupabase();
  const { error } = await client.from("app_state").upsert({ key: "menu", value: menu });
  if (error) throw error;
  return true;
}

async function clearMenu() {
  const client = initSupabase();
  // We explicitly save an empty array to DB, but handleSkeleton logic in fetchState 
  // will effectively regenerate the blank grid on next reload.
  // We return the blank grid immediately here.
  
  const { error: err1 } = await client.from("app_state").upsert({ key: "menu", value: [] });
  const { error: err2 } = await client.from("app_state").delete().eq("key", "undo");
  
  if (err1) throw err1;
  if (err2 && err2.code !== 'PGRST116') throw err2; 
  
  // Fetch fresh state to generate the clean skeleton
  const state = await fetchState();
  return state.menu;
}

async function applyMenu(menu) {
  const state = await fetchState(); 
  const client = initSupabase();
  
  const currentWeek = state.currentWeek;
  const plates = state.plates;
  const plateMap = {};
  plates.forEach(p => plateMap[p.name] = p);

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

  if (updates.length > 0) {
    const { error } = await client.from("plates").upsert(updates, { onConflict: 'name' });
    if (error) throw error;
  }

  const undoObj = { week: currentWeek, updates: undoLog };
  await client.from("app_state").upsert({ key: "undo", value: undoObj });

  return { currentWeek, updatedCount: updates.length };
}

async function undoMenu() {
  const client = initSupabase();
  const { data, error } = await client.from("app_state").select("value").eq("key", "undo").single();
  if (error || !data) throw new Error("No undo available");
  
  const undo = data.value;
  const updates = undo.updates.map(u => ({
    name: u.name,
    last_seen: u.lastSeen,
    occurrence: u.occurrence
  }));

  if (updates.length > 0) {
    const { error: upErr } = await client.from("plates").upsert(updates, { onConflict: 'name' });
    if (upErr) throw upErr;
  }

  await client.from("app_state").delete().eq("key", "undo");

  const state = await fetchState();
  return { currentWeek: state.currentWeek, restoredCount: updates.length };
}

async function addPlate(plate) {
  const client = initSupabase();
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
  const { error } = await client.from("plates").insert(row);
  if (error) throw error;
  return true;
}

async function updatePlate(originalName, plate) {
  const client = initSupabase();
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
    complexity: plate.complexity
  };

  const { error } = await client.from("plates")
    .update(row)
    .eq("name", originalName);
    
  if (error) throw error;
  return true;
}

async function setPlateActive(name, isActive) {
  const client = initSupabase();
  const { error } = await client.from("plates").update({ active: isActive }).eq("name", name);
  if (error) throw error;
  return true;
}

// --- PUBLIC ROUTER ---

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
  const key = Object.keys(ACTIONS).find(k => k.toLowerCase() === act);
  
  if (!key) throw new Error("Unknown action: " + action);
  
  try {
    return await ACTIONS[key](body);
  } catch (err) {
    console.error(err);
    throw err;
  }
}

// --- GLOBAL EXPORTS ---

window.apiGet = async (action) => {
  return await _dispatch(action, null);
};

window.apiPost = async (action, body) => {
  return await _dispatch(action, body);
};