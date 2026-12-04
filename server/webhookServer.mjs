import http from "node:http";
import { randomUUID } from "node:crypto";
import { loadStore, saveStore } from "./store.mjs";

const WEBHOOK_PORT = Number(process.env.WEBHOOK_PORT || 8001);
const SERVER_PORT = Number(process.env.SERVER_PORT || 8000);

http
  .createServer(async (req, res) => {
    if (req.method === "POST" && req.url === "/server/receive_webhook") {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const raw = Buffer.concat(chunks).toString("utf8");
      const payload = raw ? JSON.parse(raw) : {};

      const store = loadStore();
      store.webhookEvents.unshift({
        id: randomUUID(),
        receivedAt: new Date().toISOString(),
        payload,
      });
      saveStore(store);

      // Notify main server to sync transfer events
      fetch(`http://127.0.0.1:${SERVER_PORT}/api/transfers/sync`, { method: "POST" }).catch(() => {});

      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ received: true }));
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  })
  .listen(WEBHOOK_PORT, () => {
    console.log(`Transfer Webhook Receiver listening on http://localhost:${WEBHOOK_PORT}/server/receive_webhook`);
  });
