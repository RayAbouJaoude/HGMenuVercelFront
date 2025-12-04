// api.js
// Shared helpers for talking to the Apps Script backend.

// === CONFIG: your Apps Script backend URL ===
const APPS_SCRIPT_BASE =
  "https://script.google.com/macros/s/AKfycby78vKub9Nkod6A9zCLwcvpW_VuqhuzM0w4MGFsfjjiPBZcHGLPlA75hBXdE2m3iSc/exec";

// Simple GET: ?action=... (+ optional params)
async function apiGet(action, params) {
  const url = new URL(APPS_SCRIPT_BASE);
  url.searchParams.set("action", action);

  if (params && typeof params === "object") {
    Object.entries(params).forEach(([key, value]) => {
      url.searchParams.set(key, String(value));
    });
  }

  let res;
  try {
    res = await fetch(url.toString(), { method: "GET" });
  } catch (err) {
    console.error("Network error calling backend (GET)", err);
    throw new Error("Failed to reach backend (GET).");
  }

  const text = await res.text();

  let json;
  try {
    json = JSON.parse(text);
  } catch (e) {
    console.error("Non-JSON response from backend (GET):", text);
    throw new Error("Invalid JSON from backend: " + text.slice(0, 200));
  }

  if (!json.ok) {
    throw new Error(json.error || "Unknown error from backend");
  }

  return json.data;
}

// Simple POST: ?action=... with JSON body (no custom headers to avoid CORS preflight)
async function apiPost(action, body) {
  const url = `${APPS_SCRIPT_BASE}?action=${encodeURIComponent(action)}`;

  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      // IMPORTANT: no custom headers here, so the request is a "simple" POST
      body: JSON.stringify(body || {}),
    });
  } catch (err) {
    console.error("Network error calling backend (POST)", err);
    throw new Error("Failed to reach backend (POST).");
  }

  const text = await res.text();

  let json;
  try {
    json = JSON.parse(text);
  } catch (e) {
    console.error("Non-JSON response from backend (POST):", text);
    throw new Error("Invalid JSON from backend: " + text.slice(0, 200));
  }

  if (!json.ok) {
    throw new Error(json.error || "Unknown error from backend");
  }

  return json.data;
}
