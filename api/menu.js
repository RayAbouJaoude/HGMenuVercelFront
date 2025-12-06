// api/menu.js
import { handleApiRequest } from '../lib/backend';

export default async function handler(req, res) {
  const { action } = req.query;
  const method = req.method;
  const body = req.body || {};
  const query = req.query;

  // Delegate to core library
  const result = await handleApiRequest(action, method, body, query);

  res.status(result.statusCode).json(result.body);
}