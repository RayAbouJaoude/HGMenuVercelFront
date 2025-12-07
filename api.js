// api.js
import { API_BASE_URL, CACHE_DURATION } from './config.js';

// In-memory cache for GET requests
const apiCache = new Map();

/**
 * Helper: Sleep for X milliseconds
 */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Clears the API cache. 
 * Useful when a write operation invalidates data.
 */
export function clearApiCache() {
  console.log("[API] Cache cleared");
  apiCache.clear();
}

/**
 * Standardized API Fetcher with Retry & Caching
 */
async function _fetchApi(action, method = "GET", payload = null, retries = 3) {
  // 1. Check Cache for GET
  if (method === "GET") {
    const cacheKey = JSON.stringify({ action, payload });
    if (apiCache.has(cacheKey)) {
      const cached = apiCache.get(cacheKey);
      if (Date.now() - cached.timestamp < CACHE_DURATION) {
        console.log(`[API] Serving '${action}' from cache`);
        return cached.data;
      }
    }
  }

  // 2. Build URL
  const url = new URL(API_BASE_URL, window.location.origin);
  if (action) {
    url.searchParams.append("action", action);
  }
  // We do NOT append timestamp (_t) here to allow browser caching if desired,
  // or relying on our internal cache.

  // 3. Prepare Options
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

  // 4. Execute with Retry
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const response = await fetch(url, options);

      // Success
      if (response.ok) {
        const json = await response.json();
        const data = json.data !== undefined ? json.data : json;

        // Update Cache on Success (GET only)
        if (method === "GET") {
          const cacheKey = JSON.stringify({ action, payload });
          apiCache.set(cacheKey, { timestamp: Date.now(), data });
        } else {
          // If we wrote data (POST), clear cache to ensure freshness next time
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

// Public wrappers
export function apiGet(action, params = {}) {
  // Pass params in URL search string if needed, or if backend expects body for GET (unusual but possible).
  // Our backend largely uses action query param.
  return _fetchApi(action, "GET");
};

export function apiPost(action, body) {
  return _fetchApi(action, "POST", body);
};