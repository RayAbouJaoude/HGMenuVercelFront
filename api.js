// api.js
// Shared helpers for talking to the Node backend instead of Apps Script.

// === CONFIG: your Node backend URL ===
// In Vercel / Netlify this is just /api/app
const API_BASE = "/api/app";

async function handleJsonResponse(res, context) {
  const text = await res.text();

  let json;
  try {
    json = JSON.parse(text);
  } catch (e) {
    console.error(`Non-JSON response from backend (${context}):`, text);
    throw new Error(`"${text}" is not valid JSON`);
  }

  if (!json.ok) {
    throw new Error(json.error || "Unknown error from backend");
  }

  return json.data;
}

// Simple GET: ?action=... (+ optional params)
export async function apiGet(action, params) {
  const url = new URL(API_BASE, window.location.origin);
  url.searchParams.set("action", action);

  if (params && typeof params === "object") {
    Object.entries(params).forEach(([key, value]) => {
      url.searchParams.set(key, String(value));
    });
  }

  let res;
  try {
    res = await fetch(url.toString(), {
      method: "GET",
      credentials: "same-origin",
    });
  } catch (err) {
    console.error("Network error calling backend (GET)", err);
    throw new Error("Failed to reach backend (GET).");
  }

  return handleJsonResponse(res, `GET ${action}`);
}

// Simple POST: ?action=... (+ JSON body)
export async function apiPost(action, body) {
  const url = new URL(API_BASE, window.location.origin);
  url.searchParams.set("action", action);

  let res;
  try {
    res = await fetch(url.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "same-origin",
      body: JSON.stringify(body || {}),
    });
  } catch (err) {
    console.error("Network error calling backend (POST)", err);
    throw new Error("Failed to reach backend (POST).");
  }

  return handleJsonResponse(res, `POST ${action}`);
}
