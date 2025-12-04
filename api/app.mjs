// /api/app.mjs
//
// Main router for the HG Menu Planner backend.
// Works on Vercel/Netlify. Pure Node (no Apps Script).
//

import { getSheetsClient, SPREADSHEET_ID } from "../lib/googleSheets.mjs";

// Engine modules (downloaded zip will contain these)
import { loadSettings, saveSettings } from "./engine/loadSettings.js";
import { loadPlates, addPlate, updatePlate, setPlateActive } from "./engine/loadPlates.js";
import { generateMenu } from "./engine/generateMenu.js";
import { buildEligibleMap } from "./engine/eligibleMap.js";
import { applyMenu, undoApply } from "./engine/applyMenu.js";
import { validateMenu } from "./engine/validateMenu.js";

// --- Utility to read JSON body ---
async function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", chunk => (data += chunk));
    req.on("end", () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (err) {
        reject(err);
      }
    });
  });
}

export default async function handler(req, res) {
  // CORS + JSON Headers
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.statusCode = 200;
    return res.end();
  }

  // Extract action
  const url = new URL(req.url, `http://${req.headers.host}`);
  const action = (url.searchParams.get("action") || "").toLowerCase();

  let payload = {};
  if (req.method === "POST") {
    try {
      payload = await readBody(req);
    } catch (err) {
      res.statusCode = 400;
      return res.end(JSON.stringify({ ok: false, error: "Invalid JSON body" }));
    }
  }

  try {
    // Sheets client
    const sheets = await getSheetsClient();

    // --- ROUTING TABLE ---
    switch (action) {
      case "":
      case "state": {
        const settings = await loadSettings(sheets);
        const plates = await loadPlates(sheets);
        const currentWeek = plates.currentWeek; // Provided by loadPlates internally
        const menu = [];  // UI retrieves separately
        const hasUndo = false;

        return res.end(
          JSON.stringify({
            ok: true,
            data: { settings, plates: plates.raw, currentWeek, menu, hasUndo },
          })
        );
      }

      case "getsettings": {
        const settings = await loadSettings(sheets);
        return res.end(JSON.stringify({ ok: true, data: settings }));
      }

      case "savesettings": {
        const out = await saveSettings(sheets, payload.settings || {});
        return res.end(JSON.stringify({ ok: true, data: out }));
      }

      case "generatemenu": {
        const menuFromUi = payload.menu || [];
        const out = await generateMenu(sheets, menuFromUi);
        return res.end(JSON.stringify({ ok: true, data: out }));
      }

      case "eligiblemap": {
        const menuFromUi = payload.menu || [];
        const out = await buildEligibleMap(sheets, menuFromUi);
        return res.end(JSON.stringify({ ok: true, data: out }));
      }

      case "savemenu": {
        // In Set2, menus are NOT stored permanently (front-end holds it)
        // You can implement persistence if needed. For now we mimic Set1's behavior: acknowledge.
        return res.end(JSON.stringify({ ok: true, data: true }));
      }

      case "clearmenu": {
        return res.end(JSON.stringify({ ok: true, data: true }));
      }

      case "applymenu": {
        const menu = payload.menu || [];
        const out = await applyMenu(sheets, menu);
        return res.end(JSON.stringify({ ok: true, data: out }));
      }

      case "undomenu": {
        const out = await undoApply(sheets);
        return res.end(JSON.stringify({ ok: true, data: out }));
      }

      case "addplate": {
        const out = await addPlate(sheets, payload.plate || payload);
        return res.end(JSON.stringify({ ok: true, data: out }));
      }

      case "updateplate": {
        const out = await updatePlate(
          sheets,
          payload.originalName || "",
          payload.plate || payload
        );
        return res.end(JSON.stringify({ ok: true, data: out }));
      }

      case "setplateactive": {
        const out = await setPlateActive(
          sheets,
          payload.name || "",
          payload.isActive
        );
        return res.end(JSON.stringify({ ok: true, data: out }));
      }

      case "exportmenujpgdata": {
        // NEW BEHAVIOR: Done on front-end using html2canvas.
        // Set1 provided background + metadata. We replicate minimal structure.
        const menu = payload.menu || [];
        const title = payload.title || "";
        const subtitle = payload.subtitle || "";
        const program = payload.program || "REG";

        await validateMenu(sheets, menu);

        return res.end(
          JSON.stringify({
            ok: true,
            data: {
              title,
              subtitle,
              program,
              menu,
              backgroundUrl: "", // Front-end now provides canvas data
            },
          })
        );
      }

      default:
        throw new Error("Unknown action: " + action);
    }
  } catch (err) {
    console.error("API ERROR:", err);
    res.statusCode = 500;
    return res.end(
      JSON.stringify({ ok: false, error: err.message || "Server error" })
    );
  }
}
