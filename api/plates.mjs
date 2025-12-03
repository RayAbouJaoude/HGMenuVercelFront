// api/plates.mjs
import { getSheetsClient, SPREADSHEET_ID } from "../lib/googleSheets.mjs";

// Adjust "PlateBank!A2:Z" to match your actual tab name & columns.
const PLATE_BANK_RANGE = "PlateBank!A2:Z";

export default async function handler(req, res) {
  // Vercel passes (req, res) like Node.
  // Netlify is slightly different, but logic is the same.

  // Allow CORS + JSON
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.statusCode = 200;
    res.end();
    return;
  }

  try {
    const sheets = await getSheetsClient();

    if (req.method === "GET") {
      // READ plates
      const result = await sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID,
        range: PLATE_BANK_RANGE,
      });

      const rows = result.data.values || [];

      // TODO: map rows -> plate objects based on your column order.
      // Example assuming columns:
      // Name | Base | Family | Protein | Carb | Vegetarian | CostTier | Complexity | MealRegular | HipMeal | Active | LastSeen | Occurrence
      const plates = rows.map((row, i) => ({
        index: i, // row index relative to A2
        name: row[0] || "",
        base: row[1] || "",
        family: row[2] || "",
        protein: row[3] || "",
        carb: row[4] || "",
        vegetarian: row[5] === "TRUE" || row[5] === "Yes",
        costTier: row[6] || "",
        complexity: row[7] || "",
        mealRegular: row[8] || "",
        hipMeal: row[9] || "",
        active: row[10] !== "FALSE", // treat blank as true
        lastSeen: row[11] || "",
        occurrence: Number(row[12] || 0),
      }));

      res.statusCode = 200;
      res.end(JSON.stringify({ ok: true, plates }));
      return;
    }

    if (req.method === "POST") {
      // ADD a new plate
      const body = await getBody(req);
      const plate = body.plate;

      if (!plate || !plate.name) {
        res.statusCode = 400;
        res.end(JSON.stringify({ ok: false, error: "Missing plate.name" }));
        return;
      }

      const values = [
        [
          plate.name || "",
          plate.base || "",
          plate.family || "",
          plate.protein || "",
          plate.carb || "",
          plate.vegetarian ? "TRUE" : "FALSE",
          plate.costTier || "",
          plate.complexity || "",
          plate.mealRegular || "",
          plate.hipMeal || "",
          plate.active ? "TRUE" : "FALSE",
          plate.lastSeen || "",
          plate.occurrence != null ? String(plate.occurrence) : "0",
        ],
      ];

      await sheets.spreadsheets.values.append({
        spreadsheetId: SPREADSHEET_ID,
        range: PLATE_BANK_RANGE,
        valueInputOption: "USER_ENTERED",
        requestBody: { values },
      });

      res.statusCode = 200;
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    // For now, only GET + POST implemented
    res.statusCode = 405;
    res.end(JSON.stringify({ ok: false, error: "Method not allowed" }));
  } catch (err) {
    console.error(err);
    res.statusCode = 500;
    res.end(JSON.stringify({ ok: false, error: "Server error" }));
  }
}

// Helper to read JSON body in a Vercel function
function getBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
    });
    req.on("end", () => {
      try {
        const json = data ? JSON.parse(data) : {};
        resolve(json);
      } catch (e) {
        reject(e);
      }
    });
    req.on("error", (e) => reject(e));
  });
}
