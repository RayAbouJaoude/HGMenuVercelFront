// api.js
import { API_BASE_URL, CACHE_DURATION_MS } from './config.js';

// Simple in-memory cache: "Key" -> { timestamp, data }
const apiCache = new Map();

/**
 * Helper: Sleep for X milliseconds
 */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Clears the cache. Useful after a write operation (POST).
 */
export function clearApiCache() {
  apiCache.clear();
  console.log("API Cache cleared.");
}

/**
 * Standardized API Fetcher with Retry Logic & Caching
 */
async function _fetchApi(action, method = "GET", payload = null, retries = 3) {
  // --- 1. CACHE CHECK (GET Only) ---
  const cacheKey = method === "GET" ? JSON.stringify({ action, payload }) : null;
  
  if (method === "GET" && cacheKey && apiCache.has(cacheKey)) {
    const cached = apiCache.get(cacheKey);
    const age = Date.now() - cached.timestamp;
    if (age < CACHE_DURATION_MS) {
      // console.log(`[API Cache] Serving ${action}`); // Uncomment for debugging
      return cached.data;
    } else {
      apiCache.delete(cacheKey); // Expired
    }
  }

  // --- 2. Build URL ---
  const url = new URL(API_BASE_URL, window.location.origin);
  if (action) {
    url.searchParams.append("action", action);
  }
  
  // Note: We removed the `_t` timestamp parameter to allow browser-level caching if desired,
  // though our in-memory cache handles the immediate load reduction.

  // --- 3. Prepare Options ---
  const options = {
    method: method,
    headers: {
      "Content-Type": "application/json",
      "Accept": "application/json",
    },
  };

  if (payload) {
    options.body = JSON.stringify(payload);
  }

  // --- 4. Execute with Retry ---
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const response = await fetch(url, options);

      // Success
      if (response.ok) {
        const json = await response.json();
        const data = json.data !== undefined ? json.data : json;

        // --- 5. CACHE SAVE (GET Only) ---
        if (method === "GET" && cacheKey) {
          apiCache.set(cacheKey, { timestamp: Date.now(), data });
        }
        
        // If we just modified data (POST), clear cache to ensure freshness next time
        if (method === "POST") {
          clearApiCache();
        }

        return data;
      }

      // Handle HTTP Errors
      if (response.status >= 400 && response.status < 500) {
        let errorMessage = response.statusText;
        try {
          const errorBody = await response.json();
          if (errorBody.error) errorMessage = errorBody.error;
        } catch (e) {}
        throw new Error(`Client Error (${response.status}): ${errorMessage}`);
      }

      throw new Error(`Server Error (${response.status})`);

    } catch (err) {
      const isLastAttempt = attempt === retries - 1;
      
      if (err.message.startsWith("Client Error")) {
        console.error(`API Error [${action}]:`, err);
        throw err;
      }

      if (isLastAttempt) {
        console.error(`API Failed after ${retries} attempts [${action}]:`, err);
        throw err;
      }

      const delay = 1000 * Math.pow(2, attempt);
      console.warn(`API Attempt ${attempt + 1} failed. Retrying in ${delay}ms...`);
      await wait(delay);
    }
  }
}

// Public exports
export function apiGet(action, params = {}) {
  // For GET, we pass params usually via query strings, but our backend doesn't heavily use separate query params 
  // aside from 'action'. If 'params' contains extra data intended for body, GET usually ignores body.
  // However, existing usage in bank.js was: apiGet("state") or apiGet("action", {...}).
  // We'll treat `params` as part of the cache key if provided, though strictly GET shouldn't have a body.
  return _fetchApi(action, "GET", Object.keys(params).length ? params : null);
}

export function apiPost(action, body) {
  return _fetchApi(action, "POST", body);
}