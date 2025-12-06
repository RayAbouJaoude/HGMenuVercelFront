// api.js

/**
 * CONFIGURATION
 * Relative path maps to api/menu.js on Vercel
 * or /.netlify/functions/menu on Netlify (via redirects)
 */
const API_BASE_URL = "/api/menu";

/**
 * Helper: Sleep for X milliseconds
 */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Standardized API Fetcher with Retry Logic
 * Retries 5xx errors or network failures up to 3 times.
 */
async function _fetchApi(action, method = "GET", payload = null, retries = 3) {
  // 1. Build URL
  const url = new URL(API_BASE_URL, window.location.origin);
  if (action) {
    url.searchParams.append("action", action);
  }
  if (method === "GET") {
    url.searchParams.append("_t", Date.now()); // Cache buster
  }

  // 2. Prepare Options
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

  // 3. Execute with Retry
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const response = await fetch(url, options);

      // Success
      if (response.ok) {
        const json = await response.json();
        return json.data !== undefined ? json.data : json;
      }

      // Handle HTTP Errors
      // If 4xx (Client Error), do not retry. Throw immediately.
      if (response.status >= 400 && response.status < 500) {
        let errorMessage = response.statusText;
        try {
          const errorBody = await response.json();
          if (errorBody.error) errorMessage = errorBody.error;
        } catch (e) {}
        throw new Error(`Client Error (${response.status}): ${errorMessage}`);
      }

      // If 5xx (Server Error), throw to trigger catch block and retry
      throw new Error(`Server Error (${response.status})`);

    } catch (err) {
      const isLastAttempt = attempt === retries - 1;
      
      // If it's a client error (logic above), rethrow immediately
      if (err.message.startsWith("Client Error")) {
        console.error(`API Error [${action}]:`, err);
        throw err;
      }

      // If we used up retries, or if it's a network error
      if (isLastAttempt) {
        console.error(`API Failed after ${retries} attempts [${action}]:`, err);
        throw err;
      }

      // Wait before retrying (Exponential backoff: 1s, 2s, 4s...)
      const delay = 1000 * Math.pow(2, attempt);
      console.warn(`API Attempt ${attempt + 1} failed. Retrying in ${delay}ms...`);
      await wait(delay);
    }
  }
}

// Public wrappers
window.apiGet = (action, params = {}) => {
  return _fetchApi(action, "GET");
};

window.apiPost = (action, body) => {
  return _fetchApi(action, "POST", body);
};