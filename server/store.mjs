import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, ".data");
const STORE_PATH = path.join(DATA_DIR, "transfer-store.json");

function defaultData() {
  const userId = randomUUID();
  return {
    users: [{ id: userId, username: "demo_customer", consentId: null, providerId: null }],
    bills: [
      { id: "bill_elec_01", userId, title: "Cairo Electricity Bill — Nov", amountDue: 850, paidAmount: 0, status: "UNPAID" },
      { id: "bill_net_02", userId, title: "WE Fiber Home Internet", amountDue: 420, paidAmount: 0, status: "UNPAID" },
      { id: "bill_water_03", userId, title: "Giza Water Utility", amountDue: 190, paidAmount: 0, status: "UNPAID" },
    ],
    payments: [],
    webhookEvents: [],
    activeTestClockId: null,
  };
}

export function loadStore() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(STORE_PATH)) {
    const initial = defaultData();
    fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2));
    return initial;
  }
  return JSON.parse(fs.readFileSync(STORE_PATH, "utf8"));
}

export function saveStore(data) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(STORE_PATH, JSON.stringify(data, null, 2));
}

export function recalculateBills(store, userId) {
  for (const bill of store.bills.filter((b) => b.userId === userId)) {
    const settledSum = store.payments
      .filter((p) => p.billId === bill.id && (p.status === "SETTLED" || p.status === "POSTED" || p.status === "PENDING"))
      .reduce((sum, p) => sum + Number(p.amount || 0), 0);
    bill.paidAmount = settledSum;
    if (settledSum >= bill.amountDue) bill.status = "PAID";
    else if (settledSum > 0) bill.status = "PARTIAL";
    else bill.status = "UNPAID";
  }
}
