// api.js

/**
 * CONFIGURATION
 * We use a relative path. 
 * On Vercel, this maps naturally to api/menu.js.
 * On Netlify, we will use netlify.toml to rewrite this to /.netlify/functions/menu.
 */
const API_BASE_URL = "/api/menu";

/**
 * Standardized API Fetcher
 */
async function _fetchApi(action, method = "GET", payload = null) {
  // 1. Build URL with query params
  const url = new URL(API_BASE_URL, window.location.origin);
  
  // We keep the 'action' pattern as it acts like a router for your monolithic backend
  if (action) {
    url.searchParams.append("action", action);
  }

  // Cache buster for GET to prevent aggressive browser caching
  if (method === "GET") {
    url.searchParams.append("_t", Date.now());
  }

  // 2. Prepare Options
  const options = {
    method: method,
    headers: {
      // MODERN STANDARD: We tell the server we are sending and accepting JSON.
      // Vercel and Netlify functions handle this natively.
      "Content-Type": "application/json",
      "Accept": "application/json",
    },
  };

  if (payload) {
    options.body = JSON.stringify(payload);
  }

  // 3. Execute
  try {
    const response = await fetch(url, options);

    // 4. Handle HTTP Errors (4xx, 5xx)
    if (!response.ok) {
      let errorMessage = response.statusText;
      try {
        // Try to parse a detailed error message from the backend JSON
        const errorBody = await response.json();
        if (errorBody.error) errorMessage = errorBody.error;
      } catch (e) {
        // Fallback to generic status text if JSON parse fails
      }
      throw new Error(`Server Error (${response.status}): ${errorMessage}`);
    }

    // 5. Success
    const json = await response.json();
    // Return .data if your backend wraps it, otherwise return the whole object
    return json.data !== undefined ? json.data : json;

  } catch (err) {
    console.error(`API Error [${action}]:`, err);
    throw err;
  }
}

// Public wrappers exposed to your other scripts
window.apiGet = (action, params = {}) => {
  // If you need to append extra params to the URL, you could extend _fetchApi
  // For now, we just pass the action.
  return _fetchApi(action, "GET");
};

window.apiPost = (action, body) => {
  return _fetchApi(action, "POST", body);
};