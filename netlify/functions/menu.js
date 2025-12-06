// netlify/functions/menu.js
import { handleApiRequest } from '../../lib/backend';

export const handler = async (event, context) => {
  const query = event.queryStringParameters || {};
  const action = query.action;
  
  let body = {};
  if (event.body) {
    try { body = JSON.parse(event.body); } catch (e) {}
  }

  const result = await handleApiRequest(action, body, query);

  return {
    statusCode: result.statusCode,
    body: JSON.stringify(result.body),
    headers: { "Content-Type": "application/json" }
  };
};