// api.js
// Shared helpers for talking to the new Vercel/Netlify backend.
// We keep the same apiGet/apiPost(action, ...) interface that your
// existing script.js / bank.js / settings.js already use.

const API_BASE = ""; // relative to current origin

// Simple GET: /api/app?action=...&param=...
async function apiGet(action, params) {
  const url = new URL("/api/app", window.location.origin);
  if (action) {
    url.searchParams.set("action", String(action));
  }

  if (params && typeof params === "object") {
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null) {
        url.searchParams.set(key, String(value));
      }
    });
  }

  const res = await fetch(url.toString(), {
    method: "GET",
    headers: {
      "Accept": "application/json",
    },
  });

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

// Simple POST: /api/app?action=... with JSON body
async function apiPost(action, body) {
  const url = new URL("/api/app", window.location.origin);
  if (action) {
    url.searchParams.set("action", String(action));
  }

  const res = await fetch(url.toString(), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Accept": "application/json",
    },
    body: JSON.stringify(body || {}),
  });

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
