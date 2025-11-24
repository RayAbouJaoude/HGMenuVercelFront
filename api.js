// api.js
// Shared Apps Script backend client for all pages

// === CONFIG: your Apps Script backend URL ===
const APPS_SCRIPT_BASE =
  "https://script.google.com/macros/s/AKfycbwFydMflgAKhz01uHKQxMj1IW5f9CDxAWY4mT1xD6QBXI0cUrOTn_TJ1W46lEA_Xvs/exec";

// Simple GET action wrapper (uses ?action=...)
async function apiGet(action) {
  const url = `${APPS_SCRIPT_BASE}?action=${encodeURIComponent(action)}`;
  const res = await fetch(url);
  const json = await res.json();
  if (!json.ok) throw new Error(json.error || "Unknown error from backend");
  return json.data;
}

// Simple POST action wrapper (uses ?action=... with JSON body)
async function apiPost(action, body) {
  const url = `${APPS_SCRIPT_BASE}?action=${encodeURIComponent(action)}`;

  const res = await fetch(url, {
    method: "POST",
    // IMPORTANT: no custom headers here → avoids CORS preflight
    body: JSON.stringify(body || {}),
  });

  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch (e) {
    throw new Error("Invalid JSON from backend: " + text.slice(0, 200));
  }

  if (!json.ok) throw new Error(json.error || "Unknown error from backend");
  return json.data;
}
