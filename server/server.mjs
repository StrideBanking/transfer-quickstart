import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { loadStore, recalculateBills, saveStore } from "./store.mjs";
import { BASE_URL, ensureToken, obRequest } from "./openbanking.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, "../public");
const PORT = Number(process.env.SERVER_PORT || 8000);
const WEBHOOK_URL = process.env.WEBHOOK_URL || "http://localhost:8001/server/receive_webhook";

function sendJson(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
  });
  res.end(JSON.stringify(payload));
}

async function readJson(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

function serveStatic(res, filePath) {
  if (!fs.existsSync(filePath)) return false;
  const ext = path.extname(filePath);
  const types = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
  };
  res.writeHead(200, { "Content-Type": types[ext] || "application/octet-stream" });
  res.end(fs.readFileSync(filePath));
  return true;
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") return sendJson(res, 204, {});
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const route = url.pathname;
  const store = loadStore();

  try {
    // Static UI pages
    if (req.method === "GET" && !route.startsWith("/api/")) {
      const target = route === "/" ? "index.html" : route.replace(/^\/+/, "");
      if (serveStatic(res, path.join(PUBLIC_DIR, target))) return;
    }

    // Users & Bank Linking
    if (req.method === "GET" && route === "/api/users") {
      return sendJson(res, 200, { users: store.users, baseUrl: BASE_URL });
    }
    if (req.method === "POST" && route === "/api/tokens/create") {
      const { userId } = await readJson(req);
      const token = await ensureToken();
      const link = await obRequest("/v1/link/tokens", {
        method: "POST",
        token,
        body: {
          clientName: "Pay My Bills (StrideBanking Transfer)",
          products: ["auth", "transfers"],
          language: "en",
          countryCode: "EG",
          clientUserId: userId,
        },
      });
      return sendJson(res, 200, { link_token: link.linkToken, base_url: BASE_URL });
    }
    if (req.method === "POST" && route === "/api/banks/exchange") {
      const { userId, consentId, providerId = "NBE" } = await readJson(req);
      const user = store.users.find((u) => u.id === userId);
      if (!user) return sendJson(res, 404, { error: "User not found" });
      user.consentId = consentId;
      user.providerId = providerId;
      saveStore(store);
      return sendJson(res, 200, { user });
    }
    if (req.method === "POST" && route === "/api/banks/sandbox") {
      const { userId } = await readJson(req);
      const user = store.users.find((u) => u.id === userId);
      if (!user) return sendJson(res, 404, { error: "User not found" });
      const token = await ensureToken();
      const qs = await obRequest("/v1/sandbox/quickstart/run", {
        method: "POST",
        token,
        body: { username: "user_good", password: "pass_good", bankCode: "NBE", profileKey: "starter_salaried_egp" },
      });
      const ex = await obRequest("/v1/link/public-token/exchange", {
        method: "POST",
        token,
        body: { publicToken: qs.publicToken },
      });
      user.consentId = ex.consentId || qs.consentId;
      user.providerId = ex.providerId || "NBE";
      saveStore(store);
      return sendJson(res, 200, { user });
    }

    // Bills & Payments (Two Flows: Transfer Intent UI vs Manual Auth -> Transfer)
    if (req.method === "GET" && route === "/api/bills") {
      const userId = url.searchParams.get("userId");
      recalculateBills(store, userId);
      saveStore(store);
      return sendJson(res, 200, {
        bills: store.bills.filter((b) => !userId || b.userId === userId),
        payments: store.payments.filter((p) => !userId || p.userId === userId),
        activeTestClockId: store.activeTestClockId,
      });
    }
    if (req.method === "POST" && route === "/api/payments/intent") {
      const { userId, billId, amount } = await readJson(req);
      const user = store.users.find((u) => u.id === userId);
      if (!user?.consentId) return sendJson(res, 400, { error: "Link a bank account first" });
      const token = await ensureToken();
      const intent = await obRequest("/v1/transfers/intents", {
        method: "POST",
        token,
        body: {
          consentId: user.consentId,
          amount: Number(amount),
          currency: "EGP",
          description: `Bill ${billId}`,
          mode: "PAYMENT",
        },
      });
      const payment = {
        id: randomUUID(),
        userId,
        billId,
        transferId: intent.transferId || intent.intentId || intent.id,
        flow: "TRANSFER_INTENT",
        amount: Number(amount),
        currency: "EGP",
        status: "PENDING",
        createdAt: new Date().toISOString(),
      };
      store.payments.unshift(payment);
      recalculateBills(store, userId);
      saveStore(store);
      return sendJson(res, 201, { payment, intent });
    }
    if (req.method === "POST" && route === "/api/payments/manual") {
      const { userId, billId, amount } = await readJson(req);
      const user = store.users.find((u) => u.id === userId);
      if (!user?.consentId) return sendJson(res, 400, { error: "Link a bank account first" });
      const token = await ensureToken();

      const authz = await obRequest("/v1/transfers/authorizations", {
        method: "POST",
        token,
        body: { consentId: user.consentId, amount: Number(amount), currency: "EGP", type: "debit", network: "INSTAPAY" },
      });
      const transfer = await obRequest("/v1/transfers", {
        method: "POST",
        token,
        body: {
          authorizationId: authz.authorizationId || authz.id,
          consentId: user.consentId,
          amount: Number(amount),
          currency: "EGP",
        },
      });
      const payment = {
        id: randomUUID(),
        userId,
        billId,
        transferId: transfer.transferId || transfer.id,
        flow: "MANUAL_AUTH_TRANSFER",
        amount: Number(amount),
        currency: "EGP",
        status: (transfer.status || "PENDING").toUpperCase(),
        createdAt: new Date().toISOString(),
      };
      store.payments.unshift(payment);
      recalculateBills(store, userId);
      saveStore(store);
      return sendJson(res, 201, { payment, transfer });
    }

    // Ledger & Sync
    if (req.method === "GET" && route === "/api/ledger") {
      const token = await ensureToken();
      const ledger = await obRequest("/v1/transfers/ledger", { token }).catch(() => ({ availableBalance: 0 }));
      return sendJson(res, 200, ledger);
    }
    if (req.method === "POST" && route === "/api/transfers/sync") {
      const token = await ensureToken();
      const list = await obRequest("/v1/transfers", { token }).catch(() => ({ transfers: [] }));
      return sendJson(res, 200, { synced: true, count: (list.transfers || []).length, webhookEvents: store.webhookEvents.slice(0, 10) });
    }

    // Debug / Sandbox Tools
    if (req.method === "POST" && route === "/api/debug/test-clocks") {
      const token = await ensureToken();
      const clock = await obRequest("/v1/sandbox/transfers/test-clocks", {
        method: "POST",
        token,
        body: { virtualTimeUtc: new Date().toISOString() },
      });
      store.activeTestClockId = clock.testClockId;
      saveStore(store);
      return sendJson(res, 200, clock);
    }
    if (req.method === "POST" && route === "/api/debug/test-clocks/advance") {
      const { advanceDays = 2 } = await readJson(req);
      if (!store.activeTestClockId) return sendJson(res, 400, { error: "Create a Test Clock first" });
      const token = await ensureToken();
      const adv = await obRequest(`/v1/sandbox/transfers/test-clocks/${store.activeTestClockId}/advance`, {
        method: "POST",
        token,
        body: { advanceDays: Number(advanceDays) },
      });
      return sendJson(res, 200, adv);
    }
    if (req.method === "POST" && route === "/api/debug/simulate") {
      const { paymentId, eventType = "settled" } = await readJson(req);
      const payment = store.payments.find((p) => p.id === paymentId);
      if (!payment) return sendJson(res, 404, { error: "Payment not found" });
      const token = await ensureToken();
      const sim = await obRequest("/v1/sandbox/transfers/simulate", {
        method: "POST",
        token,
        body: { transferId: payment.transferId, eventType },
      }).catch(() => ({ simulatedLocally: true }));
      payment.status = eventType.toUpperCase();
      recalculateBills(store, payment.userId);
      saveStore(store);
      return sendJson(res, 200, { payment, sim });
    }
    if (req.method === "POST" && route === "/api/debug/fire-webhook") {
      const token = await ensureToken();
      const fired = await obRequest("/v1/sandbox/transfers/fire-webhook", {
        method: "POST",
        token,
        body: { webhookUrl: WEBHOOK_URL },
      });
      return sendJson(res, 200, fired);
    }

    sendJson(res, 404, { error: `Unknown route: ${route}` });
  } catch (err) {
    sendJson(res, err.status || 500, { error: err.message || "Server error" });
  }
});

server.listen(PORT, () => {
  console.log(`Transfer Quickstart (Pay My Bills) running on http://localhost:${PORT}`);
  console.log(`Target StrideBanking API: ${BASE_URL}`);
});
