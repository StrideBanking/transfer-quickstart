# StrideBanking — Transfer Quickstart (Pay My Bills)

Full-stack **Pay My Bills** reference application inspired by `plaid/transfer-quickstart` and powered by StrideBanking (`/v1/transfers/*`).

## Architecture
- **`public/`**: Zero-build HTML/JS UI (`index.html`, `bills.html`, `bill-details.html`)
- **`server/server.mjs`**: Zero-dependency Node.js HTTP server (port `8000`) with local store (`server/.data/transfer-store.json`)
- **`server/webhookServer.mjs`**: Dedicated Webhook Receiver (port `8001` at `/server/receive_webhook`)

## Key Capabilities
1. **Two Transfer Flows**:
   - **Transfer Intent**: `POST /v1/transfers/intents`
   - **Manual Auth + Transfer**: `POST /v1/transfers/authorizations` -> `POST /v1/transfers`
2. **Sandbox Debug Tools**:
   - Create & advance **Test Clocks** (`POST /v1/sandbox/transfers/test-clocks`)
   - Simulate **Settlement / Return** (`POST /v1/sandbox/transfers/simulate`)
   - Fire **Transfer Webhooks** (`POST /v1/sandbox/transfers/fire-webhook`)

## Run
```bash
cd StrideBanking/transfer-quickstart
cp .env.example .env
npm run server    # Terminal 1 (http://localhost:8000)
npm run webhook   # Terminal 2 (http://localhost:8001/server/receive_webhook)
```

### CLI Smoke Test (Optional)
```bash
npm start
```
