// api/menu.js
import { handleApiRequest } from '../lib/backend';

export default async function handler(req, res) {
  // Parse body safely (Vercel sometimes gives string, sometimes object)
  let body = req.body || {};
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) {}
  }

  // Use req.query.action
  const result = await handleApiRequest(req.query.action, body, req.query);

  res.status(result.statusCode).json(result.body);
}