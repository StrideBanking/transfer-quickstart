import { randomUUID } from "node:crypto";

export const BASE_URL = (process.env.STRIDEBANKING_BASE_URL || "http://localhost:5080").replace(/\/+$/, "");
const CLIENT_ID = process.env.STRIDEBANKING_CLIENT_ID || "ob_sbx_demo";
const CLIENT_SECRET = process.env.STRIDEBANKING_CLIENT_SECRET || "sbx_secret_01";

let cachedToken = null;

export async function obRequest(apiPath, { method = "GET", body, token } = {}) {
  const res = await fetch(`${BASE_URL}${apiPath}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "x-fapi-interaction-id": randomUUID(),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    const err = new Error(json?.detail || json?.title || json?.message || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return json;
}

export async function ensureToken() {
  if (cachedToken) return cachedToken;
  const res = await obRequest("/v1/oauth/token", {
    method: "POST",
    body: { clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, grantType: "client_credentials" },
  });
  cachedToken = res.accessToken;
  return cachedToken;
}
