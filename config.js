// config.js

/**
 * API Configuration
 * Works for both Vercel (/api/menu) and Netlify (redirects /api/* -> functions)
 */
export const API_BASE_URL = "/api/menu";

/**
 * Caching duration for GET requests in milliseconds.
 * Helps avoid hitting Google Sheets Read Quotas (60/min).
 */
export const CACHE_DURATION = 30 * 1000; // 30 seconds