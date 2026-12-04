import { randomUUID } from "node:crypto";

const baseUrl = (process.env.STRIDEBANKING_BASE_URL ?? "http://localhost:5080").replace(/\/+$/, "");

async function post(path, body, token) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-fapi-interaction-id": randomUUID(),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${path} -> ${res.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}

const { accessToken } = await post("/v1/oauth/token", {
  clientId: process.env.STRIDEBANKING_CLIENT_ID ?? "ob_sbx_demo",
  clientSecret: process.env.STRIDEBANKING_CLIENT_SECRET ?? "sbx_secret_01",
  grantType: "client_credentials",
});

const clock = await post("/v1/sandbox/transfers/test-clocks", { virtualTimeUtc: new Date().toISOString() }, accessToken);
const advanced = await post(`/v1/sandbox/transfers/test-clocks/${clock.testClockId}/advance`, { advanceDays: 2 }, accessToken);
const ledgerDeposit = await post("/v1/sandbox/transfers/ledger/deposit/simulate", { amount: 15000, currency: "EGP" }, accessToken);

const qs = await post("/v1/sandbox/quickstart/run", {
  username: "user_good",
  password: "pass_good",
  bankCode: "NBE",
  profileKey: "starter_salaried_egp",
}, accessToken);

const authz = await post("/v1/transfers/authorizations", {
  consentId: qs.consentId,
  amount: 450.0,
  currency: "EGP",
  type: "debit",
  network: "INSTAPAY",
}, accessToken);

const transfer = await post("/v1/transfers", {
  authorizationId: authz.authorizationId || authz.id,
  consentId: qs.consentId,
  amount: 450.0,
  currency: "EGP",
}, accessToken);

const transferId = transfer.transferId || transfer.id;
const simulated = await post("/v1/sandbox/transfers/simulate", {
  transferId,
  eventType: "settled",
}, accessToken).catch((err) => ({ skipped: true, reason: err.message }));

console.log(JSON.stringify({ testClockId: clock.testClockId, advanced, ledgerDeposit, transferId, simulated }, null, 2));
