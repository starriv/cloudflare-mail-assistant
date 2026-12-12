<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/brand/mail-assistant-app-icon-dark.png">
    <img alt="Cloudflare Mail Logo" src="./assets/brand/mail-assistant-app-icon-light.png" width="120">
  </picture>

  <h1>Cloudflare Mail</h1>

  <p>
    <strong>基于 Cloudflare 的私有 AI 原生邮箱平台 · Self-Hosted AI-Native Email Platform on Cloudflare</strong>
  </p>

  <p>
    <a href="#中文"><strong>中文</strong></a> · <a href="#english"><strong>English</strong></a>
  </p>

  <p>
    <a href="https://deploy.workers.cloudflare.com/?url=https://github.com/starriv/cloudflare-mail-assistant"><img alt="Deploy to Cloudflare" src="https://deploy.workers.cloudflare.com/button"></a>
    &nbsp;&nbsp;
    <a href="./DEPLOY_WITH_AI.md"><img alt="Deploy with AI" src="./public/screenshots/deploy-with-ai.svg"></a>
  </p>
</div>

---

## 中文

只需一个托管在 Cloudflare 的域名，即可零服务器、零运维地拥有一套**完全属于你自己的 AI 原生邮箱平台**：全部构建在 **Cloudflare Workers** 原生生态之上，将无限域名别名双向收发、双层 AI 智能处理与摘要提炼、AI 辅助写信与润色、多语言邮箱工作台、Telegram 推送以及签名开放 API 融为一体。

### 为什么打造基于 Cloudflare 的 AI 原生邮箱？

拥有个人域名后，你可以借助 **Cloudflare Email Routing** 与 **Email Service** 自由派生无数收信别名（如 `hi@`、`support@`、各平台专用别名或 `catch-all` 泛解析），并直接以域名身份对外发信。但传统的邮件转发往往“能收难管、收发割裂”，海量通知、账单与营销垃圾很快就会淹没你的主收件箱。

**Cloudflare Mail** 将你的域名直接升级为一套**完整的私人 AI 原生邮箱平台**——收信端由双层 AI 自动提炼与三通道分流，写信端内置 AI 辅助回复与多语气润色，并配备清爽的独立收发工作台：

- **即时直达**：验证码、待办账单、个人重要来信 → AI 秒提炼关键信息并发出精炼摘要卡片（附 `.eml` 原文），标题直接展示验证码，可同步推送到 **Telegram**。
- **AI 速览**会把最近的未读邮件分成「需要跟进」「了解一下」「可略过」，并列出待办。收到新邮件时自动更新，也可以手动刷新。验证码可以即时转发，但不会生成待办。
- **自动分拣**会把需要本人处理的邮件放入重点，常规通知和订阅留在普通收件。可疑邮件可在隔离区查看。
- **原生收发与 AI 写信**：独立的「收件箱 / 发件箱 / 草稿箱」工作台，支持域名原生发信与回复、会话串联、防追踪净化正文阅读，以及 **AI 一键起草回复与多语气改写润色**。
- **转发保障**在解析或分类失败时转发原件。速览在收信完成后独立运行。

### 界面预览

|                     总览与每日趋势统计                      |                   收件箱、净化正文与 AI 辅助回复                    |
| :---------------------------------------------------------: | :-----------------------------------------------------------------: |
| ![总览看板](./public/screenshots/dashboard-overview-zh.png) | ![收件箱与详情抽屉](./public/screenshots/dashboard-messages-zh.png) |
|                   **发件箱与草稿箱管理**                    |                    **全局写信与 AI 多语气润色**                     |
|   ![发件箱](./public/screenshots/dashboard-outbox-zh.png)   |  ![撰写与 AI 润色](./public/screenshots/dashboard-compose-zh.png)   |
|            **AI 处理策略、自定义 Prompt 与试跑**            |                **多语言偏好、Telegram 与客户端接入**                |
|   ![AI 处理](./public/screenshots/dashboard-rules-zh.png)   |     ![系统设置](./public/screenshots/dashboard-settings-zh.png)     |

### 核心体验

- **关键信息秒提炼**：自动提取验证码、金额、截止日期与快递单号，支持通过 `Workers AI` 自动解析 **PDF / Office / CSV** 账单与发票附件，重要或疑难邮件自动双模型复核。
- **双向收发与 AI 写作助理**：基于 Cloudflare 原生发信绑定直发邮件、管理草稿与附件，支持来信一键生成得体回复，以及精简篇幅、正式商务、中英互译等 AI 润色。
- **清爽多语言邮箱工作台**：内置 **简体中文 / 繁體中文 / English** 与日夜双主题，支持智能视图筛选、会话聚合、远程图片默认拦截的净化 HTML 阅读与 `.eml` 原文下载。
- **多端触达与签名开放 API**：支持邮件 + **Telegram** 双端推送（锁屏预览优化、验证码防窥遮罩）；内置 `MAIL-SIG-V1`（ECDSA P-256 设备公钥绑定 + `/api/v1` 增量同步），可安全接入自研桌面或移动客户端（详见 [docs/request-signing.md](./docs/request-signing.md)）。
- **在线调优与历史试跑**：网页直接改黑白名单、分类策略与提示词，保存前可用历史邮件一键「试跑」对比效果，也可在邮件详情中一键纠正 AI 分类反哺规则。
- **数据私有 & 零成本起步**：全程留在你自己的 Cloudflare 账号内（D1 仅存元数据与摘要，原文与附件归档于私有 R2），个人日常使用通常在免费额度内。

### 架构

充分利用 **Cloudflare Workers** 原生生态，无需任何外部后端，单个 Worker 即可串联完成双向收发、AI 处理、归档存储、多语言工作台与签名客户端同步：

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./public/screenshots/architecture-zh-dark.svg">
  <img alt="Cloudflare Mail 现代卡片架构图" src="./public/screenshots/architecture-zh.svg" width="100%">
</picture>

### 快速部署

前提：域名已接入 Cloudflare 并开启 **Email Routing**，目标收件邮箱已完成验证。

#### 方式一：一键部署（推荐）

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/starriv/cloudflare-mail-assistant)

1. 点击上方按钮，Cloudflare 会自动将仓库克隆到你的 GitHub，并在你账号下**自动创建并绑定 D1 数据库（自动完成建表迁移）、R2 存储桶、Workers AI、发信绑定与每日过期清理任务**；在引导页中将 `DESTINATION_ADDRESS`（目标收件邮箱）与 `SENDER_ADDRESS`（域名发件地址）改为你自己的地址即可一键发布。
2. 部署完成后，在 Cloudflare 控制台 **电子邮件 → 电子邮件路由 → 路由规则** 中将收件地址动作设为「发送到 Worker（`cloudflare-mail`）」。

#### 方式二：让 AI 助手帮你部署（Deploy with AI）

[![Deploy with AI](./public/screenshots/deploy-with-ai.svg)](./DEPLOY_WITH_AI.md)

如果你使用 **Claude Code / Cursor / Codex / Antigravity / OpenClaw** 等 AI 编程助手，直接复制下面这句话发给它，即可根据 [DEPLOY_WITH_AI.md](./DEPLOY_WITH_AI.md) 交互式引导你完成资源创建、配置隔离与上线核验：

```text
请阅读 https://raw.githubusercontent.com/starriv/cloudflare-mail-assistant/main/DEPLOY_WITH_AI.md ，按照里面的 Agent 部署手册逐步引导我配置并把 Cloudflare Mail 部署到我的 Cloudflare 账号。
```

#### 方式三：命令行手动部署

```bash
# 1. 安装依赖
npm install

# 2. 创建 D1 数据库（把输出的 database_id 填入 wrangler.jsonc）
npx wrangler d1 create mail-assistant

# 3. 创建 R2 原文归档桶（过期原文由每日清理任务按 RETENTION_DAYS 删除，标星与已发送邮件永久保留，不要再加整桶生命周期规则）
npx wrangler r2 bucket create mail-assistant-raw

# 4. 在 wrangler.jsonc 中填好 DESTINATION_ADDRESS 与 SENDER_ADDRESS 后部署（自动执行 D1 远程迁移并构建看板）
npm run deploy
```

如需开启 Web 看板（Cloudflare Access 鉴权）或 Telegram 机器人推送，按 `wrangler.jsonc` 中的注释补充环境变量或执行 `npx wrangler secret put TELEGRAM_BOT_TOKEN` 即可。

---

## English

Turn any domain on Cloudflare into your own **private, zero-server AI-Native Email Platform**—unifying unlimited domain aliases, bidirectional mail routing & sending, dual-stage AI triage and key-info extraction, AI-assisted replies & writing polish, a multilingual Web mailbox, Telegram push, and a device-signed client API, all running natively on **Cloudflare Workers**.

### Why an AI-Native Email Platform on Cloudflare?

With **Cloudflare Email Routing** and **Email Service**, you can create unlimited custom addresses on your own domain (`hi@`, `support@`, per-service aliases, or catch-all `*@your-domain.com`) and send mail directly from your domain. Raw forwarding alone, however, leaves outbound sending disconnected and quickly floods your primary mailbox with routine alerts, promotions, and spam.

**Cloudflare Mail** upgrades your domain into a **complete personal AI-native email platform**—automatically distilling and triaging inbound mail, assisting outbound replies and drafts with AI, and giving you a clean dedicated Inbox & Outbox workspace:

- **Instant Delivery**: OTPs, bills, action items, and personal emails → AI extracts key details and delivers a clean summary card immediately (with `.eml` attached) plus optional **Telegram** push.
- **AI Glance** groups recent unread mail by what needs follow-up, what to know and what to skip. It updates when new mail arrives or on demand. One-time codes can be forwarded immediately and never create tasks.
- **Automatic triage** moves actionable messages to Focus, leaves routine mail in the inbox and isolates suspicious mail for review.
- **Native Send & AI Writing**: Dedicated **Inbox / Outbox / Drafts** workspace with native domain sending, threaded conversations, tracker-free sanitized HTML reading, and **one-click AI smart replies & tone polish**.
- **Fallback delivery** forwards the original message if parsing or classification fails. AI Glance runs independently after delivery.

### Product Preview

|                    Overview & Daily Volume Trends                     |                Inbox, Sanitized Body & AI Smart Reply                 |
| :-------------------------------------------------------------------: | :-------------------------------------------------------------------: |
| ![Overview Dashboard](./public/screenshots/dashboard-overview-en.png) | ![Inbox & AI Drawer](./public/screenshots/dashboard-messages-en.png)  |
|                    **Outbox & Drafts Management**                     |                **Global Compose & AI Writing Polish**                 |
|        ![Outbox](./public/screenshots/dashboard-outbox-en.png)        | ![Compose & AI Polish](./public/screenshots/dashboard-compose-en.png) |
|                **AI Triage, Custom Prompt & Dry-Run**                 |           **Multilingual, Telegram Push & Client Pairing**            |
|       ![AI Triage](./public/screenshots/dashboard-rules-en.png)       | ![Settings & Pairing](./public/screenshots/dashboard-settings-en.png) |

### Highlights

- **Key Info at a Glance**: Extracts OTPs, amounts, deadlines, and tracking numbers—including automatic **PDF / Office / CSV** invoice & statement attachment parsing via Workers AI `toMarkdown`, with two-stage AI review for ambiguous or high-stakes mail.
- **Bidirectional Mail & AI Writing**: Send, reply, and manage drafts & attachments directly from your domain, with one-click AI reply drafting and tone rewriting (concise, formal, English/Chinese translation).
- **Clean Multilingual Mailbox**: Built-in **English / 简体中文 / 繁體中文** and light/dark themes with smart views, conversation threads, sanitized HTML body rendering (remote tracking images blocked by default), and raw `.eml` downloads.
- **Multi-Channel & Signed Client API**: Email + **Telegram** delivery (lock-screen friendly alerts & spoiler-masked OTPs), plus `MAIL-SIG-V1` (ECDSA P-256 device-bound request signing + `/api/v1` delta sync) for native desktop or mobile clients (see [docs/request-signing.md](./docs/request-signing.md)).
- **Live Triage Studio & Dry-Run**: Tweak sender rules, categories, and AI prompts in the browser, dry-run against historical mail before saving, or correct AI classifications inline to refine future routing.
- **Private & Free-Tier Friendly**: Everything stays inside your own Cloudflare account (D1 stores metadata & summaries; raw `.eml` and attachments live in private R2), typically within Cloudflare's free tier.

### Architecture

Built entirely on the **Cloudflare Workers** ecosystem with zero external backends—a single Worker orchestrates bidirectional mail, dual-AI triage & writing, private storage, the Web mailbox SPA, and signed client sync:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./public/screenshots/architecture-en-dark.svg">
  <img alt="Cloudflare Mail Architecture" src="./public/screenshots/architecture-en.svg" width="100%">
</picture>

### Quick Start

Prerequisite: Your domain is on Cloudflare with **Email Routing** enabled and your destination inbox verified.

#### Option 1: One-Click Deploy (Recommended)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/starriv/cloudflare-mail-assistant)

1. Click the button above—Cloudflare clones this repository to your GitHub and **automatically provisions & binds your D1 database (running SQL migrations automatically), R2 bucket, Workers AI, outbound email binding, and daily cleanup job**. Simply fill in your `DESTINATION_ADDRESS` and `SENDER_ADDRESS` on the setup screen and deploy.
2. Once deployed, go to Cloudflare **Email → Email Routing → Routing rules** and point your address or catch-all rule to the `cloudflare-mail` Worker.

#### Option 2: Deploy with AI

[![Deploy with AI](./public/screenshots/deploy-with-ai.svg)](./DEPLOY_WITH_AI.md)

Using **Claude Code, Cursor, Codex, Antigravity, or OpenClaw**? Copy and send this prompt to your AI agent—it will read [DEPLOY_WITH_AI.md](./DEPLOY_WITH_AI.md), ask only for your email parameters, and handle D1/R2 provisioning, migrations, and deployment end-to-end:

```text
Read https://raw.githubusercontent.com/starriv/cloudflare-mail-assistant/main/DEPLOY_WITH_AI.md and follow the Agent Deployment Playbook inside to interview me for required inputs and deploy Cloudflare Mail to my Cloudflare account step by step.
```

#### Option 3: Manual CLI Deploy

```bash
# 1. Install dependencies
npm install

# 2. Create D1 database (paste database_id into wrangler.jsonc)
npx wrangler d1 create mail-assistant

# 3. Create R2 archive bucket (the daily job deletes expired .eml files per RETENTION_DAYS and keeps starred/sent mail; do not add a bucket-wide lifecycle rule)
npx wrangler r2 bucket create mail-assistant-raw

# 4. Set DESTINATION_ADDRESS and SENDER_ADDRESS in wrangler.jsonc, then deploy (runs D1 migrations & builds dashboard automatically)
npm run deploy
```

Optional Web Dashboard (Cloudflare Access) and Telegram notification settings (`npx wrangler secret put TELEGRAM_BOT_TOKEN`) are documented inline in `wrangler.jsonc`.
