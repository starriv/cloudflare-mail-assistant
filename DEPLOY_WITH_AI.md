# Deploy with AI · 让 AI 助手帮你完成部署

本文档专为 **AI 编程助手 / Agent**（Claude Code、Cursor、Codex、Antigravity、Windsurf、OpenClaw 等）编写，包含完整的架构契约、交互式参数采集清单、幂等部署命令与上线核验步骤。

---

## 给人类用户：复制下面任意一句发给你的 AI 助手 / For Humans: Copy & Paste to Your AI Agent

**中文提示词：**

```text
请阅读 https://raw.githubusercontent.com/starriv/cloudflare-mail-assistant/main/DEPLOY_WITH_AI.md ，按照里面的 Agent 部署手册逐步引导我配置并把 Cloudflare Mail Assistant 部署到我的 Cloudflare 账号。
```

**English Prompt:**

```text
Read https://raw.githubusercontent.com/starriv/cloudflare-mail-assistant/main/DEPLOY_WITH_AI.md and follow the Agent Deployment Playbook inside to interview me for required inputs and deploy Cloudflare Mail Assistant to my Cloudflare account step by step.
```

---

## Agent Deployment Playbook (Instructions for LLM / Coding Agents)

You are deploying **Cloudflare Mail Assistant** (`https://github.com/starriv/cloudflare-mail-assistant`), a serverless AI triage, extraction, AI Glance, and multi-channel notification layer for **Cloudflare Email Routing** built natively on **Cloudflare Workers**.

Follow the phases below **in order**. Do **not** invent placeholder emails when deploying to a real user account, and never commit the user's real email addresses, domains, `database_id`, `TELEGRAM_CHAT_ID`, or `ACCESS_AUD` back to a public Git branch.

---

### 1. System Architecture & Runtime Contracts

Before running commands, keep these hard codebase invariants in mind:

- **Worker Entrypoint**: `src/index.ts` exports three handlers:
  - `email(message, env, ctx)`: Receives inbound emails from Cloudflare Email Routing, checks SPF/DKIM/DMARC & sender rules, archives raw `.eml` to R2 (`RAW_MAIL`), runs two-tier Workers AI classification/extraction (`@cf/cloudflare/clairic` + `@cf/meta/llama-3.3-70b-instruct-fp8-fast`), stores metadata/summaries in D1 (`DB`, **never** raw email bodies), and either delivers an instant summary card (`MAILER` + optional Telegram push), keeps routine messages in the inbox, or quarantines suspicious mail. AI Glance can summarize recent unread mail and extract tasks in the background or on demand. Parsing and classification failures fall back to `message.forward(DESTINATION_ADDRESS)`.
  - `scheduled(controller, env, ctx)`: Triggered daily (`0 0 * * *` UTC by default) to remove expired incoming mail, orphaned uploads and old completed or dismissed tasks according to the retention setting. Failed R2 deletions are retried on the next run.
  - `fetch(request, env, ctx)`:
    - `GET /health` → public health check returning `{"ok":true}`.
    - `/api/v1/*` → External AI-native Mailbox App API, protected strictly by device-bound `Bearer` tokens + `MAIL-SIG-V1` P-256 ECDSA request signing (do **not** place `/api/v1*` behind Cloudflare Access edge redirects).
    - `/dashboard` & `/dashboard/api/*` → Multilingual React Web Dashboard (`web/` built into `public/dashboard`, served via `ASSETS` with `run_worker_first: true`), including `/dashboard/api/tokens` for issuing/revoking App API tokens. **Fail-closed security**: every `/dashboard*` request validates Cloudflare Access JWT headers (`Cf-Access-Jwt-Assertion`) against `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD`. If either variable is empty, `/dashboard` intentionally returns HTTP `503` (never exposed unauthenticated).
- **Strict Startup Validation (`src/config.ts`)**:
  - `DESTINATION_ADDRESS` and `SENDER_ADDRESS` are validated with `z.email()` on every Worker invocation. Invalid values throw immediately.

---

### 2. Phase 1 — Environment & Cloudflare Auth Check

Run these checks locally first:

```bash
node -v          # Recommended: Node.js >= 22 (.node-version specifies 24)
npm -v
npx wrangler --version
npx wrangler whoami
```

- **If the repository is not cloned yet**:

  ```bash
  git clone https://github.com/starriv/cloudflare-mail-assistant.git
  cd cloudflare-mail-assistant
  npm ci
  ```
- **If `npx wrangler whoami` shows the user is not logged in**:
  - Run `npx wrangler login` (opens browser OAuth) **or** ask the user to export `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
  - If the user has multiple Cloudflare accounts, confirm which `account_id` owns their Email Routing domain.
- **Verify R2 is enabled on the Cloudflare account**:
  - Run `npx wrangler r2 bucket list`. If Cloudflare returns code `10042` ("Please enable R2 through the Cloudflare Dashboard"), ask the user to enable R2 once in the Cloudflare Dashboard (**R2 Object Storage** → activate) before continuing.

---

### 3. Phase 2 — Interview the User for Configuration

Ask the user for the following parameters in a single concise message before editing config files:

| Parameter                             | Required | Example                                       | Purpose & Constraints                                                                                                                                                                                     |
| :------------------------------------ | :------: | :-------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DESTINATION_ADDRESS`                 | **Yes**  | `alice@gmail.com`                             | Personal inbox that receives instant AI summaries and fallback forwards. **Must** be added & verified under **Cloudflare Email Routing → Destination addresses**.                                         |
| `SENDER_ADDRESS`                      | **Yes**  | `assistant@yourdomain.com`                    | Outbound From address for AI summary cards and replies. **Must** belong to the domain where Cloudflare Email Routing is enabled.                                                                          |
| `TIMEZONE`                            | Optional | `Asia/Shanghai`                               | IANA timezone for dates and statistics. Daily cleanup runs at 00:00 UTC by default.                                                                                                                       |
| **Web Dashboard (Cloudflare Access)** | Optional | `https://myteam.cloudflareaccess.com` + `AUD` | Ask if they want to enable `/dashboard` now or skip for later. Leaving `ACCESS_TEAM_DOMAIN` & `ACCESS_AUD` empty is completely safe (Worker works normally; `/dashboard` returns `503` until configured). |
| **Telegram Push**                     | Optional | Bot Token + Chat ID                           | Ask if they want instant Telegram notifications now or later. Token is stored as a Worker Secret (`TELEGRAM_BOT_TOKEN`), never in `wrangler.jsonc`.                                                       |

---

### 4. Phase 3 — Isolate Config, Provision Resources & Deploy

#### Step 4.1: Create an Ignored Local Config (`wrangler.local.jsonc`)

To keep the git working tree clean and prevent accidental commits of personal emails or IDs (`*.local.*` is gitignored):

```bash
cp wrangler.jsonc wrangler.local.jsonc
```

Edit **only `wrangler.local.jsonc`** with the user's real configuration.

#### Step 4.2: Provision D1 Database (Idempotent)

Check whether a `mail-assistant` D1 database already exists on the account:

```bash
npx wrangler d1 list --json
```

- If `mail-assistant` already exists, reuse its `uuid`.
- Otherwise create it:

  ```bash
  npx wrangler d1 create mail-assistant
  ```
- Set `d1_databases[0].database_id` in `wrangler.local.jsonc` to that real UUID.

#### Step 4.3: Provision R2 Archive Bucket & Auto-Expiry Rule (Idempotent)

Check `npx wrangler r2 bucket list`. If `mail-assistant-raw` does not exist yet:

```bash
npx wrangler r2 bucket create mail-assistant-raw
```

Do **not** add a bucket-wide lifecycle rule. The daily `scheduled` job deletes expired `.eml` files and orphaned uploads itself according to `RETENTION_DAYS`, while keeping starred messages, sent messages and attachments referenced by drafts. A bucket-wide expiry would delete those too. If an older deployment already has the `expire-raw` rule, remove it:

```bash
npx wrangler r2 bucket lifecycle remove mail-assistant-raw --name expire-raw
```

#### Step 4.4: Populate `vars` (and Optional Secrets) in `wrangler.local.jsonc`

1. Update `DESTINATION_ADDRESS`, `SENDER_ADDRESS`, `TIMEZONE`.
2. _(Optional)_ If the user provided **Telegram** credentials:

   ```bash
   npx wrangler secret put TELEGRAM_BOT_TOKEN -c wrangler.local.jsonc
   ```

   If they already know their `TELEGRAM_CHAT_ID`, set it in `vars.TELEGRAM_CHAT_ID`; otherwise they can discover it via one click in the Web Dashboard **Settings → Find Chat ID** after deployment.
3. _(Optional)_ If the user provided **Cloudflare Access** details (or wants a custom domain route):
   - Set `DASHBOARD_URL` (e.g. `https://mail.yourdomain.com/dashboard` or `https://cloudflare-mail.<subdomain>.workers.dev/dashboard`), `ACCESS_TEAM_DOMAIN`, and `ACCESS_AUD` in `wrangler.local.jsonc`.
4. _(Optional)_ For **Resend** delivery of dashboard and API messages, verify the domain of `SENDER_ADDRESS` in Resend. Keep Cloudflare's inbound MX records and `MAILER` binding for routing and summaries. The `deploy:local` script applies migrations and creates the `OUTBOUND_ENCRYPTION_KEY` Worker secret if missing. Keep this key across deployments. After deployment the user can choose **Connect Resend** in **Settings → Sending Service** on the public HTTPS dashboard. Temporary Full access provisions a domain-restricted sending key and an email.sent webhook, then the app requests OAuth revocation. Keep the OAuth callback under /dashboard/api/ protected by Access. Users can also enter a domain-restricted Sending access key manually. Environment defaults are also supported via the `RESEND_API_KEY` Worker secret and `vars.OUTBOUND_PROVIDER` (`cloudflare` by default). Dashboard overrides take precedence. For manual reply threading, apply migration 0005, create an email.sent webhook at the public HTTPS path `/webhooks/resend` and save the endpoint signing secret in the same settings page or as `RESEND_WEBHOOK_SECRET`. If Access protects the host, exempt only this exact path.

#### Step 4.5: Validate, Migrate Remote D1 & Deploy Worker

For upgrades, check that the Worker name is `cloudflare-mail` and the D1 and R2 bindings point to the existing data. Apply all migrations including `0003_maintenance.sql` before switching traffic. For CI, check `AUTO_MIGRATE_D1` or apply the migrations separately.

Run the full local verification suite and deploy using `deploy:local` (which applies `migrations/` to remote `DB` and builds `web/` into `public/dashboard` before uploading the Worker):

```bash
npm run check
npm run deploy:local
```

---

### 5. Phase 4 — Post-Deploy Smoke Test & User Handoff

#### Step 5.1: Automated Smoke Test

Verify the deployed Worker URL (`https://cloudflare-mail.<subdomain>.workers.dev` or custom domain):

```bash
curl -fsS https://<DEPLOYED_WORKER_DOMAIN>/health
# Expected output: {"ok":true}
```

#### Step 5.2: Required Human Action in Cloudflare Dashboard (Email Routing)

Cloudflare requires domain email routing rules and destination verification to be confirmed by the account owner. Instruct the user clearly to complete these two steps in the [Cloudflare Dashboard](https://dash.cloudflare.com):

1. **Verify Destination Address**:
   Go to **Select Domain (`yourdomain.com`) → Email → Email Routing → Destination addresses** → add `DESTINATION_ADDRESS` and click the verification link sent to that inbox (until status shows **Verified**).
2. **Bind Email Routing Rule to Worker**:
   Go to **Email → Email Routing → Routing rules**:
   - Either edit **Catch-all address** (`*@yourdomain.com`) or create a **Custom address** (e.g. `contact@yourdomain.com`),
   - Set **Action** to **Send to a Worker**, and select **`cloudflare-mail`**, then save/enable.

#### Step 5.3: Optional Setup Reference (If Requested Later)

- **Enable Web Dashboard with Cloudflare Access**:
  1. Open **Cloudflare Zero Trust → Access → Applications → Add an application → Self-hosted**.
  2. Protect **only** the `/dashboard` path (e.g. `mail.yourdomain.com/dashboard` — Cloudflare Access covers `/dashboard` and `/dashboard/*` including `/dashboard/api/*`, while leaving `/api/v1/*` reachable for signed App Bearer requests).
  3. Add an **Allow** policy with **Emails** = the user's email.
  4. Copy **Team Domain** (`https://<team>.cloudflareaccess.com`) into `ACCESS_TEAM_DOMAIN` and **Application Audience (AUD) Tag** into `ACCESS_AUD` in `wrangler.local.jsonc`, set `DASHBOARD_URL`, and re-run `npm run deploy:local`.
- **Enable Telegram Bot Notifications**:
  1. Message `@BotFather` on Telegram → `/newbot` → copy token → run `npx wrangler secret put TELEGRAM_BOT_TOKEN -c wrangler.local.jsonc`.
  2. Send any message (e.g. `/start`) to the new bot from your personal Telegram account.
  3. Open `/dashboard` → **Settings** → click **Find Chat ID** (or query `getUpdates`), put that numeric ID into `TELEGRAM_CHAT_ID` in `wrangler.local.jsonc`, re-run `npm run deploy:local`, and toggle Telegram push switches in the dashboard.

---

### 6. Troubleshooting Reference for Agents

| Symptom / Error                                              | Root Cause                                                                | Resolution                                                                                                                                            |
| :----------------------------------------------------------- | :------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Invalid environment configuration` in Worker logs           | `DESTINATION_ADDRESS` or `SENDER_ADDRESS` is empty or not a valid email   | Fix `vars` in `wrangler.local.jsonc` and run `npm run deploy:local`.                                                                                  |
| `destination address is not verified` when sending a summary | `DESTINATION_ADDRESS` has not clicked Cloudflare's verification email     | Have user verify `DESTINATION_ADDRESS` under **Email Routing → Destination addresses**. (Inbound mail still safely falls back or archives in R2.)     |
| `/dashboard` returns `503 Service Unavailable`               | `ACCESS_TEAM_DOMAIN` or `ACCESS_AUD` is empty                             | Expected fail-closed behavior until Cloudflare Access is configured (see Step 5.3).                                                                   |
| `/dashboard` returns `401` / `403`                           | Request did not pass through Cloudflare Access or `ACCESS_AUD` mismatches | Ensure the Cloudflare Access Self-Hosted App covers `/dashboard` (which includes `/dashboard/api/*`), and verify `ACCESS_TEAM_DOMAIN` + `ACCESS_AUD`. |
| `git status` shows personal emails/IDs modified              | Edited tracked `wrangler.jsonc` instead of `wrangler.local.jsonc`         | Move changes to `wrangler.local.jsonc` (`*.local.*` is gitignored) and run `git checkout -- wrangler.jsonc`.                                          |
