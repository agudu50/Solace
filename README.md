# Solace 🛡️

**AI security auditing for Stellar Soroban smart contracts.**

Solace reviews Rust / Soroban contract code with several independent AI models, merges their findings into one consensus report, and walks you through each important function the way an attacker would read it. Audits are paid with prepaid XLM credit bundles, sign-in is a Stellar wallet signature (no passwords), and you can optionally publish a report so its fingerprint is recorded on the Stellar ledger, signed by Solace as the auditor.

**Who it is for:** developers and small teams building on Soroban who want a fast security review before (or after) deploying, and who cannot yet justify a paid manual audit.

> Status: running on **Stellar Testnet**. AI reports are advisory and not a substitute for a professional manual audit (see the in-app Terms).

---

## Contents

- [Features](#-features)
- [How it works](#-how-it-works)
- [Network & contract](#-network--contract)
- [Repository layout](#-repository-layout)
- [How to run](#-how-to-run)
- [Unfinished and mocked parts](#-unfinished-and-mocked-parts)
- [Configuration](#-configuration)
- [Fees & costs](#-fees--costs)
- [API reference](#-api-reference)
- [Smart contract reference](#-smart-contract-reference)
- [Security notes](#-security-notes)
- [Deployment](#-deployment)
- [More documentation](#-more-documentation)

---

## ✨ Features

### Auditing
- **Multi-model consensus.** Each audit runs Google Gemini, OpenAI, Anthropic and a dedicated OpenRouter model in parallel. Findings are grouped by concept (authorization, host panics, storage TTL, arithmetic…), tagged with how many models agree, and averaged into one risk score (0–100, higher is riskier; ≤ 30 counts as secure). In the current configuration only Gemini and OpenRouter run; the OpenAI and Anthropic slots are off until they have keys or credit. Engines without a key or credits are skipped and shown as "not run"; nothing is simulated.
- **Function attack-surface walkthrough.** For every important function: what it does, why an attacker would target it, the concrete clues in the code, a realistic exploit path, the guards already present, and how to harden it. A built-in static scan fills this in if no model returns one.
- **Pre- and post-deployment modes**, a smart-contract input check (rejects HTML, JSON, prose…), and a CLI runner (`npm run audit`).

### Accounts, credits & payments
- **Wallet sign-in** with Freighter: the server issues a one-time challenge, the wallet signs it (SEP-53), and an HTTP-only session cookie is set. Email/password accounts are also supported; they must confirm a wallet before using the app, and from then on sign in with that wallet. Credits can only be bought with the account's own wallet, and the server checks the payment's sender, recipient and amount before granting them.
- **Prepaid credit bundles** paid in XLM from the user's wallet: Starter 3 / 30 XLM, Growth 6 / 60 XLM, Professional 9 / 90 XLM. One credit = one audit; re-auditing the same code hash is free; credits never expire.
- **Live balance.** Purchases, audits and admin grants are pushed to every open tab over Server-Sent Events, with a toast when an admin adds credits.
- **Credit history** (`/credits`): balance-over-time chart, credit flow, monthly ledger with running balance, CSV export, and a detail panel per transaction. Failed and cancelled purchases are recorded too and can be reported to admins in one click.

### Publishing (optional)
- Owners can publish a report's public summary at `/reports/public/<digest>`. A SHA-256 fingerprint of the report is written to the Solace contract via `record_audit`.
- **The user's wallet pays the Stellar network fee** (shown before signing); Solace co-signs only the auditor authorization, so the record still proves Solace produced it. See [Fees & costs](#-fees--costs).

### Support, notifications & compliance
- **Report a problem** from anywhere (bug, payment, audit result, account). Each report gets a unique ticket ID (e.g. `SOL-7K2QXP`) and an optional email for updates.
- **Notifications:** a navbar bell shows status changes on your reports in real time; resolved reports are also emailed (when SMTP is configured). Users follow their reports at `/support`.
- **Terms & Conditions** (`/terms`) that every signed-in user must accept, versioned so changes require re-acceptance.
- **Page tips:** new users get a short tour of each main page that highlights one control at a time, with Next and Skip; a Page tips button replays it.
- **Cookie consent** with Essential / Preferences / Analytics categories that are actually enforced, plus a policy page at `/cookies`.



---

## 🧭 How it works

```text
Browser (Next.js 14)                        API (Express, port 5000)                   External
──────────────────────                      ─────────────────────────                 ──────────────────────────
Freighter wallet ── sign challenge ───────▶ /api/auth/challenge|verify ─────────────▶ Neon Postgres (or JSON files)
Audit Studio ───── POST /api/audit ───────▶ input check → credit check
                                            → Gemini + OpenAI + Anthropic + OpenRouter ─▶ AI providers
                                            → consensus + attack surface
                                            → deduct 1 credit, save report
Buy credits ────── build → sign → submit ─▶ /api/credits/*  (XLM payment) ──────────▶ Stellar Horizon
Live balance ◀──── SSE /api/credits/stream  (balance + notification pings)
Publish report ─── prepare → sign → submit▶ /api/audit/:id/publish/* ─────────────▶ Soroban RPC → Solace contract
                   (user pays fee)          (auditor co-signs auth, verifies tx)        record_audit(digest, …)
```

**Storage.** The server uses Neon PostgreSQL when `DATABASE_URL` is set and falls back to JSON files in `server/data/db/` otherwise. Credit balances are stored in the database too (table `credit_accounts`, imported once from `server/data/credits.json`); the file is used only without `DATABASE_URL`. Your audit history is also cached in the browser (localStorage) so reports survive a refresh.

---

## 🌐 Network & contract

| | |
|---|---|
| Network | Stellar Testnet (`https://soroban-testnet.stellar.org`, protocol 30 at time of writing) |
| Contract ID | [`CAFCTIKQNGYL4MQII4BGLD527DDY7SYGKEHPGLKURDVCJQFT6CUEJJG3`](https://stellar.expert/explorer/testnet/contract/CAFCTIKQNGYL4MQII4BGLD527DDY7SYGKEHPGLKURDVCJQFT6CUEJJG3) |
| Contract deploy transaction | [`220624ba…7d3c`](https://stellar.expert/explorer/testnet/tx/220624ba04f5c5831b8fb7c65287604709aab7939e4acf45bb9e67dd05797d3c) |
| Auditor signer | [`GB3TQNXSS5YQ6MHACXCOM4VG225F3YG7PIEOIOLGQ4SUSHCBI66GN2FA`](https://stellar.expert/explorer/testnet/account/GB3TQNXSS5YQ6MHACXCOM4VG225F3YG7PIEOIOLGQ4SUSHCBI66GN2FA) |
| Treasury | [`GABQOWDBI5MX6QYKP4JLB3PWJKVI7IXTQCNESBVSUK3SUUR2S3AEKAJX`](https://stellar.expert/explorer/testnet/account/GABQOWDBI5MX6QYKP4JLB3PWJKVI7IXTQCNESBVSUK3SUUR2S3AEKAJX) |

Solace was started during the **Stellar 14 Build Days (5–17 October 2026)** and has been developed since.

---

## 🏗️ Repository layout

```text
Solace/
├── contract/                    Soroban smart contract (Rust)
│   └── src/lib.rs               credits, audit fee, record_audit / get_audit
├── server/                      Express API
│   ├── src/
│   │   ├── controllers/         auth, audit & publishing, admin, public reports
│   │   ├── routes/              /api/auth, /api/admin, /api (audit, credits, contract, issues, notifications)
│   │   ├── services/            multi-model auditor, prompts, Soroban, credits, issues,
│   │   │                        notifications, mail, sessions, challenges, telemetry
│   │   ├── middleware/          session authentication & admin authorization
│   │   ├── db/db.js             Neon Postgres schema + JSON-file fallback
│   │   └── scripts/             runAudit.js (CLI) and maintenance scripts
│   ├── test/                    wallet auth & report publishing tests
│   └── .env.example
├── client/                      Next.js 14 (App Router, TypeScript, Tailwind)
│   ├── app/                     pages (see below)
│   ├── components/              layout, dashboard, audit studio, pricing, auth, landing
│   ├── context/                 WalletContext (session, live credits), ToastContext
│   ├── lib/                     terms, cookie consent, constants
│   └── utils/                   solaceService (Stellar/Freighter), opsService (issues, notifications)
├── docs/                        WALLET_AUTHENTICATION.md and internal guides
├── render.yaml                  API deployment (Render)
├── netlify.toml                 client deployment (Netlify)
└── package.json                 workspace scripts
```

**Client pages:** `/` landing · `/login` `/signup` `/forgot-password` · `/dashboard` · `/audit` (Audit Studio) · `/reports` and `/reports/public/[digest]` · `/credits` · `/support` · `/terms` · `/cookies` · `/admin`.

---

## 🚀 How to run

```bash
npm run setup                          # once: installs server and client
cp server/.env.example server/.env     # once: add your AI key(s) and a JWT_SECRET
npm run dev                            # starts the API (:5000) and web app (:3000)
```

Then open http://localhost:3000, connect Freighter (Testnet, funded with Friendbot), and buy a Starter bundle (30 testnet XLM) to run audits. Details below.

### Prerequisites
- Node.js 20
- [Freighter](https://www.freighter.app/) browser extension, set to **Testnet**, with a funded testnet account ([Friendbot](https://friendbot.stellar.org))
- At least one AI key: a [Gemini API key](https://aistudio.google.com/) and/or an [OpenRouter](https://openrouter.ai/) key
- Optional: a Neon / PostgreSQL database, Rust + [Stellar CLI](https://developers.stellar.org/docs/tools/developer-tools/cli/stellar-cli) for contract work

### Environment variables

`server/.env.example` already contains the testnet contract ID, auditor address and treasury address. You only need to fill in `GEMINI_API_KEY` and/or `OPENROUTER_API_KEY`, plus `JWT_SECRET`. Add `DATABASE_URL` to use Postgres. See [Configuration](#-configuration).

Optionally create `client/.env.local`:

```env
NEXT_PUBLIC_API_URL=http://localhost:5000
NEXT_PUBLIC_SOLACE_CONTRACT_ID=CAFCTIKQNGYL4MQII4BGLD527DDY7SYGKEHPGLKURDVCJQFT6CUEJJG3
```

To run the two halves separately, use `npm run server:dev` and `npm run client:dev`. The first start creates the database schema automatically when `DATABASE_URL` is set; otherwise JSON files are used.

### CLI audits & tests

```bash
npm run audit                                   # audit contract/src/lib.rs
npm run audit -- --post-deployment              # post-deployment mode
npm run audit -- path/to/contract.rs            # any file

cd server && node --test test/walletAuth.test.js test/auditReportPublishing.test.js
```

### Building the contract

```bash
cd contract
stellar contract build        # or: cargo build --target wasm32-unknown-unknown --release
```

---

## 🚧 Unfinished and mocked parts

- **`POST /api/contract/pay-fee` is mocked.** It moves no funds, yet returns `CONFIRMED` with a randomly generated transaction hash. The web app's purchase flow does not use it.
- **Credit balances are off-chain.** Bundles are paid with a real XLM payment, but the server keeps the balance; the contract's `purchase_credits` / `consume_credit` are not yet used by the app.
- **OpenAI and Anthropic engines** are supported but not currently enabled.
- **Publishing from your own clone** needs your own contract deployment, because only the configured auditor key can write records.
- **Testnet only.** Records on the earlier contract deployment are not carried over to the current one.

---

## ⚙️ Configuration

All server settings live in `server/.env` ([`server/.env.example`](server/.env.example) lists them with comments).

| Variable | Required | Purpose |
|---|---|---|
| `PORT` | no | API port (default `5000`) |
| `NODE_ENV` | no | `production` enables secure cookies |
| `DATABASE_URL` | recommended | Neon / PostgreSQL connection string. Without it, JSON files in `server/data/db/` are used |
| `JWT_SECRET` | **yes in production** | Signs session tokens. The code has a development fallback; never deploy without your own |
| `APP_DOMAIN`, `APP_URL` | no | Domain bound into sign-in challenges; base URL used in emails |
| `GEMINI_API_KEY`, `GEMINI_MODELS`, `GEMINI_MODEL` | one AI key required | Gemini engine and its fallback model list |
| `OPENROUTER_API_KEY` | optional | Enables the OpenRouter engine and lets the OpenAI / Anthropic / Gemini engines run through OpenRouter when their own keys are missing |
| `OPENROUTER_MODEL`, `OPENROUTER_OPENAI_MODEL`, `OPENROUTER_ANTHROPIC_MODEL`, `OPENROUTER_GEMINI_MODEL` | optional | Model IDs used through OpenRouter |
| `OPENROUTER_MAX_TOKENS`, `OPENROUTER_TIMEOUT_MS`, `OPENROUTER_SITE_URL` | optional | Output cap (default 3500, keeps requests affordable on small balances), timeout, referer |
| `OPENAI_API_KEY`, `OPENAI_MODEL` | optional | Direct OpenAI engine |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | optional | Direct Anthropic engine |
| `STELLAR_RPC_URL`, `STELLAR_NETWORK_PASSPHRASE` | yes | Soroban RPC endpoint and network passphrase |
| `SOLACE_CONTRACT_ID` | yes | Deployed Solace contract |
| `AUDITOR_SECRET_KEY` | yes | Auditor key that co-signs published reports (keep secret) |
| `AUDITOR_ADDRESS`, `TREASURY_ADDRESS` | optional | Auditor public key / where credit payments go |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | optional | Emails reporters when an issue is resolved. Without `SMTP_HOST`, emails are skipped and the admin console says so |

Client: `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SOLACE_CONTRACT_ID`.

---

## 💸 Fees & costs

| What | Who pays | Amount |
|---|---|---|
| An audit | user, with 1 prepaid credit | bundles of 3 / 6 / 9 credits for 30 / 60 / 90 XLM |
| Re-auditing the same code | nobody | free (credit already used for that hash) |
| AI model usage | Solace (your API keys) | per provider pricing |
| Publishing a report on Stellar (optional) | **user's wallet**, to the network | ≈ **0.16 XLM** on Testnet (simulated Dec 2026), mostly storage rent; the exact fee is shown before signing |

Publishing details: Solace builds a `record_audit` transaction with the **user as the source account** (fee payer) and signs only the contract-level auditor authorization. That signature binds the report digest, score, verdict and audit type, so the user cannot alter them, and the server re-checks the signed transaction before submitting it.

The contract extends the TTL of a published record to about 120 days when it is written. After that it can be archived and must be restored (for a fee) to read again.

---

## 📡 API reference

Base URL `http://localhost:5000`. "Auth" means a signed-in session (cookie or `Authorization: Bearer <token>`).

### Auth `/api/auth`
| Method & path | Auth | Description |
|---|---|---|
| `POST /challenge` | – | One-time wallet sign-in challenge |
| `POST /verify` | – | Verify the signed challenge, start a session (`action: solace-admin-login` for admins) |
| `POST /register`, `/login`, `/forgot-password`, `/reset-password` | – | Email accounts |
| `GET /me` · `POST /logout` · `POST /link-wallet` | Auth | Session user, sign out, link a wallet |
| `GET /terms` · `POST /terms/accept` | Auth | Terms acceptance status / accept current version |

### Audits & publishing
| Method & path | Auth | Description |
|---|---|---|
| `POST /api/audit` | Auth | Run a multi-model audit (uses 1 credit) |
| `POST /api/audit/:auditId/publish/prepare` | Auth (owner) | Build the publish transaction; returns XDR and the fee the wallet will pay |
| `POST /api/audit/:auditId/publish/submit` | Auth (owner) | Submit the wallet-signed transaction `{ signedXdr }` |
| `GET /api/public/audits/:digest` | – | Public published report, verified against its digest |

### Credits
| Method & path | Auth | Description |
|---|---|---|
| `GET /api/credits/packages` | – | Bundle definitions |
| `GET /api/credits/balance/:address` · `GET /api/credits/history/:address` | – | Balance; purchases, audits, admin adjustments, failed purchases |
| `GET /api/credits/stream/:address` | – | SSE: `balance` events and content-free `notify` pings |
| `POST /api/credits/build-purchase-tx` · `POST /api/credits/submit-purchase-tx` | Auth | Build / submit an XLM bundle payment |
| `POST /api/credits/purchase-attempt` | Auth | Record a failed or cancelled purchase |

### Support & notifications
| Method & path | Auth | Description |
|---|---|---|
| `POST /api/issues` | optional | Report a problem `{ title, kind, description, email }` → `{ id, ticket }` |
| `GET /api/issues/mine` | Auth | Your reports with status and resolution |
| `GET /api/notifications` · `POST /api/notifications/read` | Auth | List / mark read |

### Contract
| Method & path | Auth | Description |
|---|---|---|
| `GET /api/contract/info` · `GET /api/contract/fee` | – | Contract metadata, audit fee |
| `GET /api/contract/audit/:hash` | – | Read a record from the contract |
| `GET /api/contract/telemetry/:contractId` | – | Ledger, TTL and RPC health |
| `POST /api/contract/record` | **Admin** | Platform-paid direct record (users publish via the endpoints above) |

### Admin `/api/admin` (admin role required)
`GET /stats` · `GET /users` · `POST /users/:address/status` · `POST /users/:address/role` · `GET /audits` · `GET /purchases` · `POST /credits/adjust` · `POST /wallet/prepare` · `POST /wallet/confirm` · `GET /logs` · `GET /issues` · `PATCH /issues/:id` · `GET /presence` · `GET /metrics`

### Misc
`GET /api/health` · `POST /api/presence` (analytics heartbeat, only sent with consent) · `GET /api/community-stats`

---

## 📜 Smart contract reference

Source: [`contract/src/lib.rs`](contract/src/lib.rs).

```rust
#[contracttype]
pub struct AuditReport {
    pub contract_hash: String,   // for published reports: SHA-256 of the canonical public report
    pub risk_score: u32,
    pub is_secure: bool,
    pub audit_type: String,      // "PRE_DEPLOYMENT" | "POST_DEPLOYMENT"
    pub auditor: Address,
}
```

| Area | Functions |
|---|---|
| Setup (constructor, runs at deploy) | `__constructor(admin, treasury, fee_token, auditor, audit_fee)` |
| Admin | `set_audit_fee`, `set_treasury`, `set_fee_token`, `set_auditor`, `propose_admin` / `accept_admin` (two-step transfer), `upgrade`, `get_admin`, `get_auditor` |
| Credits | `get_package_info`, `purchase_credits`, `consume_credit`, `get_user_credits`, `has_credits`, `get_user_purchase_count`, `get_user_purchase`, `get_credit_consumption`, `get_credit_stats` |
| Per-audit fee (legacy) | `pay_audit_fee`, `is_fee_paid(user, hash)`, `get_fee_payment(user, hash)`, `get_audit_fee`, `get_treasury`, `get_fee_token`, `get_fee_stats` |
| Audit records | `record_audit` (only the configured auditor), `get_audit` |
| Maintenance | `extend_ttl` (anyone can keep the instance live) |

Payments are tracked per user and contract hash, so one user's payment never covers another's. Errors are returned as typed `Error` codes. Deploy with constructor arguments:

```bash
stellar contract deploy --wasm target/wasm32v1-none/release/solace_core.wasm --source <admin> --network testnet \
  -- --admin <ADMIN> --treasury <TREASURY> --fee_token <XLM_SAC> --auditor <AUDITOR_ADDRESS> --audit_fee 10000000
```

The web app currently sells credits through a direct XLM payment to the treasury and tracks balances off-chain; the on-chain credit functions are available for a fully on-chain flow.

---

## 🔐 Security notes

- **No passwords for wallets**: sign-in is an Ed25519 signature over a one-time, domain- and action-bound challenge; challenges are single-use.
- **Admin access** cannot be requested or bought in the app, and every `/api/admin` request is re-checked on the server.
- **Publishing** never trusts client-supplied scores: the report comes from the server's saved audit, only its owner can publish, and the signed transaction is validated before submission.
- **Secrets**: never commit `server/.env`. Set your own `JWT_SECRET` in production. Users are told not to paste secrets into submitted code, because code is sent to third-party AI providers.
- **Data**: see `/terms` (what is stored) and `/cookies` (browser storage and consent).

---

## ☁️ Deployment

- **API → Render**: [`render.yaml`](render.yaml) (`rootDir: server`, health check `/api/health`). Add the secrets from [Configuration](#-configuration) in the Render dashboard.
- **Client → Netlify**: [`netlify.toml`](netlify.toml) (`base: client`). Set `NEXT_PUBLIC_API_URL` to your API URL.

---

## 📚 More documentation

- [docs/WALLET_AUTHENTICATION.md](docs/WALLET_AUTHENTICATION.md): the wallet sign-in protocol
- [PLAN.md](PLAN.md), [SCOPE.md](SCOPE.md), [BUSINESS_PLAN.md](BUSINESS_PLAN.md): roadmap, grant scope, business plan

## 🎨 Theme

The accent colour is the CSS variable `--e-global-color-accent` (currently `#fdda24`) in [`client/app/globals.css`](client/app/globals.css); keep `--e-global-color-accent-rgb` in sync.

## 🛡️ License

[MIT](LICENSE)
