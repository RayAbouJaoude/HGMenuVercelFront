// netlify/functions/menu.js
import { handleApiRequest } from '../../lib/backend';

export const handler = async (event, context) => {
  const query = event.queryStringParameters || {};
  const action = query.action;
  const method = event.httpMethod;
  
  let body = {};
  if (event.body) {
    try {
      body = JSON.parse(event.body);
    } catch (e) {
      // Body might be null for GET requests
    }
  }

  const result = await handleApiRequest(action, method, body, query);

  return {
    statusCode: result.statusCode,
    body: JSON.stringify(result.body),
    headers: {
      "Content-Type": "application/json"
    }
  };
};