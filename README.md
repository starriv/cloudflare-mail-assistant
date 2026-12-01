# Cloudflare Mail Assistant

**为 Cloudflare 邮件路由打造的 AI 助手，帮你轻松管理域名邮箱 · AI Assistant Built for Cloudflare Email Routing to Effortlessly Manage Your Domain Inbox**

[**中文**](#中文) · [**English**](#english)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/starriv/cloudflare-mail-assistant)&nbsp;&nbsp;[![Deploy with AI](./public/screenshots/deploy-with-ai.svg)](./DEPLOY_WITH_AI.md)

---

## 中文

为你的 Cloudflare 邮件路由提供智能 AI 分类、摘要提炼与多端推送，完全运行在 **Cloudflare Workers** 原生生态之上，无需自备服务器。

### 使用场景

作为独立开发者或个人域名用户，我们常通过 **Cloudflare Email Routing** 对外公开多个邮箱（例如产品的 `support@`、`contact@`、各平台注册专用别名，或 `catch-all` 泛解析地址）。如果全部直接原样转发，海量系统通知、营销推广和垃圾邮件会瞬间淹没你的私人主邮箱。

**Cloudflare Mail Assistant** 在邮件抵达私人邮箱前增加了一道 **AI 智能分拣与聚合层**：优先提炼并即时送达重要来信，将非紧急邮件汇总为每日早报，避免原始邮件洪流直接冲击你的个人收件箱：

- **即时直达**：验证码、待办账单、个人重要来信 → 秒发精炼摘要卡片（附 `.eml` 原文），标题直接展示验证码，可同步推送到 **Telegram**。
- **每日早报**：订阅周刊、促销广告、常规通知 → 白天免打扰，每天早上汇总成一封分类早报，每封一句话摘要。
- **静默隔离**：黑名单、伪造发件人、垃圾钓鱼 → 拦截不进收件箱，仅在早报末尾备案，原文留存 R2 到期自动清理。
- **永不丢信**：AI 只分流不删信；任何环节出错都会自动退回**原样转发**。

### 界面预览

|                    总览与每日趋势统计                    |                 收信检索与 AI 摘要 / 关键信息抽屉                  |
| :------------------------------------------------------: | :----------------------------------------------------------------: |
| ![总览看板](./public/screenshots/dashboard-overview.png) | ![收信记录与详情抽屉](./public/screenshots/dashboard-messages.png) |
|          **AI 分类策略、自定义 Prompt 与试跑**           |               **多语言偏好、Telegram 与双引擎配置**                |
| ![AI 分流规则](./public/screenshots/dashboard-rules.png) | ![设置与 AI 模型配置](./public/screenshots/dashboard-settings.png) |

### 核心体验

- **关键信息秒提炼**：自动提取验证码、金额、截止日期与快递单号，支持通过 `Workers AI` 自动解析 **PDF / Office / CSV** 账单与发票附件，重要或疑难邮件自动双模型复核。
- **邮件 + Telegram 双端**：支持锁屏预览优化、验证码防窥遮罩、一键复制与非紧急通知静音。
- **清爽多语言 Web 看板**：内置 **简体中文 / 繁體中文 / English** 与日夜双主题，随时查看趋势统计、检索邮件并下载 `.eml` 原文。
- **在线调优与历史试跑**：网页直接改黑白名单、分类策略与提示词，保存前可用历史邮件一键「试跑」对比效果。
- **数据私有 & 零成本起步**：全程留在你自己的 Cloudflare 账号内（数据库只存摘要不存正文），个人日常收信通常在免费额度内。

### 架构

充分利用 **Cloudflare Worker** 生态，无需任何外部后端，直接串联 Cloudflare 原生服务完成收信、AI 提炼、存储与看板托管：

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./public/screenshots/architecture-zh-dark.svg">
  <img alt="Mail Assistant 现代卡片架构图" src="./public/screenshots/architecture-zh.svg" width="100%">
</picture>

### 快速部署

前提：域名已接入 Cloudflare 并开启 **Email Routing**，目标收件邮箱已完成验证。

#### 方式一：一键部署（推荐）

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/starriv/cloudflare-mail-assistant)

1. 点击上方按钮，Cloudflare 会自动将仓库克隆到你的 GitHub，并在你账号下**自动创建并绑定 D1 数据库（自动完成建表迁移）、R2 存储桶、Workers AI、发信绑定与每日早报定时任务**；在引导页中将 `DESTINATION_ADDRESS`（目标收件邮箱）与 `SENDER_ADDRESS`（域名发件地址）改为你自己的地址即可一键发布。
2. 部署完成后，在 Cloudflare 控制台 **电子邮件 → 电子邮件路由 → 路由规则** 中将收件地址动作设为「发送到 Worker（`mail-assistant`）」。

#### 方式二：让 AI 助手帮你部署（Deploy with AI）

[![Deploy with AI](./public/screenshots/deploy-with-ai.svg)](./DEPLOY_WITH_AI.md)

如果你使用 **Claude Code / Cursor / Codex / Antigravity / OpenClaw** 等 AI 编程助手，直接复制下面这句话发给它，即可根据 [DEPLOY_WITH_AI.md](./DEPLOY_WITH_AI.md) 交互式引导你完成资源创建、配置隔离与上线核验：

```text
请阅读 https://raw.githubusercontent.com/starriv/cloudflare-mail-assistant/main/DEPLOY_WITH_AI.md ，按照里面的 Agent 部署手册逐步引导我配置并把 Cloudflare Mail Assistant 部署到我的 Cloudflare 账号。
```

#### 方式三：命令行手动部署

```bash
# 1. 安装依赖
npm install

# 2. 创建 D1 数据库（把输出的 database_id 填入 wrangler.jsonc）
npx wrangler d1 create mail-assistant

# 3. 创建 R2 原文归档桶（30 天自动过期）
npx wrangler r2 bucket create mail-assistant-raw
npx wrangler r2 bucket lifecycle add mail-assistant-raw expire-raw --expire-days 30 -y

# 4. 在 wrangler.jsonc 中填好 DESTINATION_ADDRESS 与 SENDER_ADDRESS 后部署（自动执行 D1 远程迁移并构建看板）
npm run deploy
```

如需开启 Web 看板（Cloudflare Access 鉴权）或 Telegram 机器人推送，按 `wrangler.jsonc` 中的注释补充环境变量或执行 `npx wrangler secret put TELEGRAM_BOT_TOKEN` 即可。

---

## English

Brings smart AI classification, summaries, and multi-channel notifications to your Cloudflare Email Routing—running on **Cloudflare Workers** to fully leverage the native Cloudflare ecosystem, with zero servers to maintain.

### Use Cases

Indie developers and personal domain owners often expose multiple addresses via **Cloudflare Email Routing**—such as `support@`, `contact@`, per-service sign-up aliases, or catch-all `*@your-domain.com` addresses. Forwarding everything raw quickly floods your personal inbox with routine alerts, promotions, and spam.

**Cloudflare Mail Assistant** sits right in front of your personal inbox as an **AI triage and aggregation layer**—surfacing urgent and important messages immediately while batching low-priority mail into a clean daily digest, keeping raw traffic from overwhelming your primary inbox:

- **Instant Delivery**: OTPs, bills, action items, and personal emails → delivered immediately as a clean summary card (with `.eml` attached) and optional **Telegram** push.
- **Morning Digest**: Newsletters, promotions, and routine alerts → held quietly and batched into one categorized morning digest with one-line summaries.
- **Safe Quarantine**: Blocked senders, spoofed mail, and spam/phishing → kept out of your inbox, noted at the end of the digest, with raw `.eml` auto-expiring in R2.
- **Zero Mail Lost**: AI never deletes mail—any unexpected error automatically falls back to **forwarding the original email**.

### Product Preview

|                   Overview & Daily Volume Trends                   |                Messages & AI Extracted Details Drawer                |
| :----------------------------------------------------------------: | :------------------------------------------------------------------: |
| ![Overview Dashboard](./public/screenshots/dashboard-overview.png) | ![Messages & AI Drawer](./public/screenshots/dashboard-messages.png) |
|             **AI Categories, Custom Prompt & Dry-Run**             |              **Multilingual, Telegram Push & Dual-AI**               |
|   ![AI Routing Rules](./public/screenshots/dashboard-rules.png)    | ![Settings & AI Models](./public/screenshots/dashboard-settings.png) |

### Highlights

- **Key Info at a Glance**: Extracts OTPs, amounts, deadlines, and tracking numbers—including automatic **PDF / Office / CSV** invoice & statement attachment parsing via Workers AI `toMarkdown`, with two-stage AI review for ambiguous or high-stakes mail.
- **Email + Telegram**: Lock-screen friendly alerts, spoiler-masked OTPs with one-tap copy, and quiet delivery for non-urgent updates.
- **Clean Multilingual Dashboard**: Built-in **English / 简体中文 / 繁體中文** and light/dark themes to inspect stats, search history, and download raw `.eml` files.
- **Live Rules & Dry-Run**: Tweak sender rules, categories, and AI prompts in the browser—and dry-run against past emails before saving.
- **Private & Free-Tier Friendly**: Everything stays in your Cloudflare account (D1 stores summaries only, never email bodies), typically within Cloudflare's free tier.

### Architecture

Fully leveraging the **Cloudflare Workers** ecosystem with zero external backends—natively chaining Cloudflare services for inbound routing, AI extraction, storage, and dashboard hosting:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./public/screenshots/architecture-en-dark.svg">
  <img alt="Mail Assistant Architecture" src="./public/screenshots/architecture-en.svg" width="100%">
</picture>

### Quick Start

Prerequisite: Your domain is on Cloudflare with **Email Routing** enabled and your destination inbox verified.

#### Option 1: One-Click Deploy (Recommended)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/starriv/cloudflare-mail-assistant)

1. Click the button above—Cloudflare clones this repository to your GitHub and **automatically provisions & binds your D1 database (running SQL migrations automatically), R2 bucket, Workers AI, outbound email binding, and daily cron trigger**. Simply fill in your `DESTINATION_ADDRESS` and `SENDER_ADDRESS` on the setup screen and deploy.
2. Once deployed, go to Cloudflare **Email → Email Routing → Routing rules** and point your address or catch-all rule to the `mail-assistant` Worker.

#### Option 2: Deploy with AI

[![Deploy with AI](./public/screenshots/deploy-with-ai.svg)](./DEPLOY_WITH_AI.md)

Using **Claude Code, Cursor, Codex, Antigravity, or OpenClaw**? Copy and send this prompt to your AI agent—it will read [DEPLOY_WITH_AI.md](./DEPLOY_WITH_AI.md), ask only for your email parameters, and handle D1/R2 provisioning, migrations, and deployment end-to-end:

```text
Read https://raw.githubusercontent.com/starriv/cloudflare-mail-assistant/main/DEPLOY_WITH_AI.md and follow the Agent Deployment Playbook inside to interview me for required inputs and deploy Cloudflare Mail Assistant to my Cloudflare account step by step.
```

#### Option 3: Manual CLI Deploy

```bash
# 1. Install dependencies
npm install

# 2. Create D1 database (paste database_id into wrangler.jsonc)
npx wrangler d1 create mail-assistant

# 3. Create R2 archive bucket with 30-day auto-expiry
npx wrangler r2 bucket create mail-assistant-raw
npx wrangler r2 bucket lifecycle add mail-assistant-raw expire-raw --expire-days 30 -y

# 4. Set DESTINATION_ADDRESS and SENDER_ADDRESS in wrangler.jsonc, then deploy (runs D1 migrations & builds dashboard automatically)
npm run deploy
```

Optional Web Dashboard (Cloudflare Access) and Telegram notification settings (`npx wrangler secret put TELEGRAM_BOT_TOKEN`) are documented inline in `wrangler.jsonc`.
