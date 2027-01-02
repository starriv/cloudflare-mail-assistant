<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/brand/mail-assistant-app-icon-dark.png">
    <img alt="Cloudflare Mail" src="./assets/brand/mail-assistant-app-icon-light.png" width="96">
  </picture>

  <h1>Cloudflare Mail</h1>

  <p>
    <strong>部署在 Cloudflare Workers 上的自托管域名邮箱</strong><br>
    Self-hosted email for custom domains on Cloudflare Workers
  </p>

  <p>
    <a href="#中文">中文</a> · <a href="#english">English</a> ·
    <a href="https://cloudflare-mail.starriv.net/">示例收件箱</a> ·
    <a href="https://cloudflare-mail.starriv.net/en/">Sample inbox</a>
  </p>

  <p>
    <a href="https://deploy.workers.cloudflare.com/?url=https://github.com/starriv/cloudflare-mail-assistant"><img alt="Deploy to Cloudflare" src="https://deploy.workers.cloudflare.com/button"></a>
    &nbsp;
    <a href="./DEPLOY_WITH_AI.md"><img alt="Deploy with AI" src="./public/screenshots/deploy-with-ai.svg"></a>
  </p>
</div>

## 中文

同一域名下的多个地址共用一个收件箱。Cloudflare Mail 自动分类来信，按设置向已验证的邮箱投递重点邮件的摘要或原文。网页工作台支持搜索邮件、查看附件、管理草稿和使用域名地址发信。

可按分类、阅读状态、跟进状态或附件筛选邮件，也可查找含验证码、金额、截止日期或快递单号的邮件。点击「选择」即可批量操作。

「请求与提醒」类收件默认标为「待跟进」，已归档或已拦截的历史邮件除外。在列表或读信页可添加跟进、标为已完成、重新跟进或选「无需跟进」。阅读和归档都不会自动完成跟进。归档或拦截会取消「稍后处理」提醒。详见[收件状态与操作](./docs/inbox-state.md)。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./public/screenshots/dashboard-inbox-dark-zh.png">
  <img src="./public/screenshots/dashboard-inbox-zh.png" alt="全部收件中，封面确认、续费账单、登录验证码和快递通知各自标出了关键信息" width="100%">
</picture>

### AI 速览与待办

AI 速览按优先级汇总未读邮件，并将需要跟进的事项列为待办。从待办可打开原邮件，查看正文和附件。一项待办可关联多封邮件，单封邮件的跟进状态与待办分别管理。切换速览范围时，未完成的待办仍会保留。验证码邮件不生成待办。

默认范围为最近 24 小时，每次最多汇总 50 封未读邮件。收到新邮件时自动更新，也可手动刷新。时间范围和数量上限可在系统设置中调整。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./public/screenshots/dashboard-glance-dark-zh.png">
  <img src="./public/screenshots/dashboard-glance-zh.png" alt="AI 速览把未读邮件分为需要跟进、了解一下和可略过，右侧列出两项待办和来源邮件" width="100%">
</picture>

### 阅读原文、回复与草稿

图文模式保留邮件的排版和内嵌图片。桌面和手机上均可切换到纯文本，也可单独显示或隐藏外部图片。

在邮件详情中输入回复要求，AI 可结合原文生成回复并存入草稿箱。编辑器支持精简正文、调整语气和中英文翻译。写信停顿或切换到后台时，内容自动保存到草稿箱。草稿需手动发送。

| 邮件原文与附件                                                                                         | 回复编辑器与草稿                                                                        |
| ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| ![《沿海》邮件原文中并排展示的两张封面样片和 PDF 附件](./public/screenshots/dashboard-messages-zh.png) | ![选择 B 版封面的回复草稿和 AI 润色选项](./public/screenshots/dashboard-compose-zh.png) |

<details>
<summary>手机端截图 · 收件箱与邮件原文</summary>

<p align="center">
  <img src="./public/screenshots/dashboard-inbox-mobile-zh.png" alt="手机收件箱中的截止日期、金额和验证码，单封邮件的操作收在更多菜单中" width="42%">
  <img src="./public/screenshots/dashboard-messages-mobile-zh.png" alt="手机上查看《沿海》的两张内嵌封面样片和附件" width="42%">
</p>

</details>

### 分类规则、邮件投递与通知

系统根据邮件内容和自定义规则决定来信的投递方式。规则可按发件地址、域名或主题匹配，保存前可用历史邮件试跑。

- **重点邮件**默认以摘要形式投递，原文作为 `.eml` 附件随信发送，过大时单独转发。也可仅转发原文，或将摘要和原文分为两封邮件投递。
- **普通收件**保留在收件箱中，不触发转发。
- **已拦截**中的邮件可在工作台复查。
- **Telegram 通知**可单独开启，仅推送重点邮件。启用非紧急通知静音后，验证码和高优先级邮件仍正常提醒。验证码默认隐藏，可点按查看或复制。

<details>
<summary>工作台截图 · 总览、发件箱、规则与投递设置</summary>

工作台支持简体中文、繁体中文和英文，可切换浅色与深色主题。截图中的邮件与联系人均为虚构。

| 收信趋势与分类统计                                                                | 已发送邮件与草稿                                                                  |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| ![总览中的每日收信趋势和分类占比](./public/screenshots/dashboard-overview-zh.png) | ![发件箱中的已发送邮件与草稿箱入口](./public/screenshots/dashboard-outbox-zh.png) |
| **发件人规则**                                                                    | **邮件投递设置**                                                                  |
| ![按优先级排列的发件人和主题规则](./public/screenshots/dashboard-rules-zh.png)    | ![邮件投递格式与发件人显示名称](./public/screenshots/dashboard-settings-zh.png)   |

</details>

### 部署与配置

部署前需将域名的 DNS 托管在 Cloudflare，启用 **Email Routing**，并验证接收重点邮件的目标邮箱。

Workers Free 仅支持向当前账号已验证的目标地址发信。向其他地址发信或回复需要 Workers Paid，并需为发件域名启用 Email Sending。详见 [Cloudflare 发信限制](https://developers.cloudflare.com/email-service/platform/limits/)。

1. **部署邮箱。** [部署到 Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/starriv/cloudflare-mail-assistant) 或使用 [AI 部署指南](./DEPLOY_WITH_AI.md)。将 `DESTINATION_ADDRESS` 设为已验证的邮箱，`SENDER_ADDRESS` 设为域名发件地址，例如 `hello@example.com`。
2. **接入来信。** 在 Email Routing 的路由规则中，把一个地址设为「发送到 Worker」，选择 `cloudflare-mail`。先从外部邮箱发一封测试邮件，确认正常后再按需开启 catch-all。
3. **配置工作台访问权限。** 用 Cloudflare Access 保护 `/dashboard` 及其子路径，指定允许登录的账号。配置 `ACCESS_TEAM_DOMAIN` 和 `ACCESS_AUD` 后访问 `/dashboard/`。缺少任一项时，工作台返回 `503`，收信仍可运行。

<details>
<summary>命令行部署与 Telegram 配置</summary>

在仓库根目录使用 Node.js 24，登录 Cloudflare 后创建存储资源。

```bash
npm ci
npx wrangler login
npx wrangler d1 create mail-assistant
npx wrangler r2 bucket create mail-assistant-raw
cp -n wrangler.jsonc wrangler.local.jsonc
```

在 `wrangler.local.jsonc` 中填入 D1 返回的 `database_id` 和上面的邮箱、Access 配置，运行 `npm run deploy:local`。此命令使用本地配置，**会迁移远程 D1 并发布 Worker**。

如需 Telegram 推送，运行 `npx wrangler secret put TELEGRAM_BOT_TOKEN -c wrangler.local.jsonc`。先给机器人发一条消息，在「系统设置 → Telegram」查找会话 ID。填入 `TELEGRAM_CHAT_ID` 和工作台地址 `DASHBOARD_URL`，重新部署后开启推送并试发通知。客户端无法显示富消息时，可将 `TELEGRAM_FORMAT` 改为 `classic` 后重新部署。

</details>

<details>
<summary>数据存放、保留期限与客户端接入</summary>

- Worker 调用 Workers AI 处理邮件。D1 保存邮件索引、摘要、待办、草稿和规则，R2 保存原始邮件与附件。启用转发或 Telegram 推送后，相应内容也会送到指定邮箱或会话。
- 来信默认保留 30 天。初始保留期由 `RETENTION_DAYS` 指定，可在工作台调整。自动清理会跳过已标星和已发送的邮件。请勿给整个 R2 桶设置统一过期规则，以免误删标星邮件和已发送邮件的原文。
- 解析或分类失败时，Worker 会尝试转发原信。AI 速览在收信后单独生成，生成失败不影响投递。
- 自建客户端可通过 [签名 API](./docs/request-signing.md) 增量同步邮件、读取速览或发信。设备令牌可分别授权和撤销。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./public/screenshots/architecture-zh-dark.svg">
  <img alt="域名收发、Workers AI、D1、R2 与客户端的关系" src="./public/screenshots/architecture-zh.svg" width="100%">
</picture>

</details>

---

## English

Multiple addresses on the same domain share one inbox. Cloudflare Mail sorts incoming messages and delivers summaries or originals of priority messages to a verified address. The web dashboard supports search, attachments, drafts, and sending mail from a domain address.

Filter mail by category, read status, follow-up status, or attachments. You can also find messages containing verification codes, amounts, deadlines, or tracking numbers. Choose **Select** to manage several messages at once.

Messages in **Requests** start with a pending follow-up, except for archived or blocked mail. From the list or reader, you can add a follow-up, mark it done, reopen it, or remove it. Reading or archiving a message leaves its follow-up unchanged. Archiving or blocking cancels any snooze.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./public/screenshots/dashboard-inbox-dark-en.png">
  <img src="./public/screenshots/dashboard-inbox-en.png" alt="All Inbox showing a cover decision, a renewal amount, a sign-in code, and a tracking number" width="100%">
</picture>

### AI Glance and tasks

AI Glance groups unread messages by priority and extracts tasks that require follow-up. Each task can link to several messages and is managed separately from individual follow-ups. Open tasks remain visible when the time range changes. Verification emails do not generate tasks.

By default, AI Glance summarizes up to 50 unread messages from the last 24 hours. It updates as mail arrives and also supports manual refresh. Settings control the time range, message limit, and automatic updates.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./public/screenshots/dashboard-glance-dark-en.png">
  <img src="./public/screenshots/dashboard-glance-en.png" alt="AI Glance showing two priority messages and a to-do list with links back to each email" width="100%">
</picture>

### Reading, replies, and drafts

Formatted view preserves the email’s layout and inline images. On desktop and mobile, you can switch to plain text or choose whether to display external images.

AI can draft a reply based on the original message and written instructions. The editor can shorten the text, adjust its tone, or translate it into English or Chinese. Replies are saved in Drafts, automatically when typing pauses or the app goes to the background, and sent only on request.

| Formatted message and attachments                                                                                               | Reply editor and drafts                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| ![The Coastlines email with two cover proofs side by side and a PDF attachment](./public/screenshots/dashboard-messages-en.png) | ![Draft reply choosing cover B with AI rewrite controls](./public/screenshots/dashboard-compose-en.png) |

<details>
<summary>Mobile screenshots · Inbox and message view</summary>

<p align="center">
  <img src="./public/screenshots/dashboard-inbox-mobile-en.png" alt="Mobile inbox with deadlines, amounts, a verification code, and a menu for each message" width="42%">
  <img src="./public/screenshots/dashboard-messages-mobile-en.png" alt="The two inline Coastlines cover proofs and PDF attachment on mobile" width="42%">
</p>

</details>

### Mail rules, delivery, and notifications

Cloudflare Mail sorts incoming messages into Focus, Inbox, or Blocked based on message content and custom rules. Rules can match a sender address, domain, or subject. The dashboard supports testing rules on past messages before saving.

- **Focus** delivers a summary to a verified address with the original message attached as an `.eml` file. Large originals arrive separately. Other delivery options include forwarding only the original or sending the summary and original separately.
- **Inbox** stores routine mail without forwarding it.
- **Blocked** keeps suspicious messages available for review.
- **Telegram** notifications are optional and cover only Focus mail. Verification codes and high-priority messages still trigger alerts when routine notifications are muted. Codes are hidden by default and can be revealed or copied.

<details>
<summary>Dashboard screenshots · Overview, Outbox, rules, and delivery settings</summary>

The web app supports English, Simplified Chinese, and Traditional Chinese in light and dark themes. All messages and contacts shown here are fictional.

| Mail volume and categories                                                                 | Sent messages and drafts                                                                    |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| ![Daily volume and category breakdown](./public/screenshots/dashboard-overview-en.png)     | ![Sent messages and the Drafts tab](./public/screenshots/dashboard-outbox-en.png)           |
| **Sender rules**                                                                           | **Delivery settings**                                                                       |
| ![Sender and subject rules in priority order](./public/screenshots/dashboard-rules-en.png) | ![Delivery formats and sender display name](./public/screenshots/dashboard-settings-en.png) |

</details>

### Deployment and configuration

Deployment requires a domain with DNS hosted on Cloudflare, **Email Routing** enabled, and a verified destination address for priority mail.

Workers Free restricts sending to verified destination addresses in the same account. Sending or replying to other addresses requires Workers Paid and Email Sending enabled for the domain. See [Cloudflare’s sending limits](https://developers.cloudflare.com/email-service/platform/limits/).

1. **Deploy the mailbox.** [Deploy to Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/starriv/cloudflare-mail-assistant) or follow the [AI deployment guide](./DEPLOY_WITH_AI.md). Set `DESTINATION_ADDRESS` to your verified inbox and `SENDER_ADDRESS` to an address on your domain, such as `hello@example.com`.
2. **Route incoming mail.** In Email Routing, set one address to **Send to a Worker** and select `cloudflare-mail`. Send a test message from another account before enabling a catch-all rule.
3. **Configure dashboard access.** Protect `/dashboard` and its subpaths with Cloudflare Access and allow the accounts that should have access. Set `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD`, then visit `/dashboard/`. If either value is missing, the dashboard returns `503` while incoming mail continues to work.

<details>
<summary>Command-line deployment and Telegram configuration</summary>

From the repository root, use Node.js 24 to install dependencies, sign in, and create storage.

```bash
npm ci
npx wrangler login
npx wrangler d1 create mail-assistant
npx wrangler r2 bucket create mail-assistant-raw
cp -n wrangler.jsonc wrangler.local.jsonc
```

Enter the D1 `database_id`, email addresses, and Access settings in `wrangler.local.jsonc`. Run `npm run deploy:local`. This uses your local configuration to **migrate the remote D1 database and publish the Worker**.

For Telegram, run `npx wrangler secret put TELEGRAM_BOT_TOKEN -c wrangler.local.jsonc`. Message your bot, then use **Settings → Telegram → Find Chat ID**. Set `TELEGRAM_CHAT_ID` and `DASHBOARD_URL`, redeploy, enable alerts, and send a test alert. If your client cannot display rich messages, set `TELEGRAM_FORMAT` to `classic` and redeploy.

</details>

<details>
<summary>Storage, retention, and client access</summary>

- The Worker processes mail with Workers AI. D1 stores the message index, summaries, tasks, drafts, and rules. R2 stores original messages and attachments. Forwarding and Telegram alerts share the selected content with the configured destination.
- Incoming mail is kept for 30 days by default. The initial retention period comes from `RETENTION_DAYS` and can be adjusted in the dashboard. Automatic cleanup skips starred and sent messages. Avoid bucket-wide R2 expiration rules, which could delete the originals of starred and sent messages.
- If parsing or classification fails, the Worker tries to forward the original message. AI Glance runs separately after delivery, so a failed refresh does not interrupt delivery.
- Use the [signed API](./docs/request-signing.md) to sync changes, read AI Glance, or send mail from your own app. You can scope and revoke each device token independently.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./public/screenshots/architecture-en-dark.svg">
  <img alt="How domain email, Workers AI, D1, R2, and clients connect" src="./public/screenshots/architecture-en.svg" width="100%">
</picture>

</details>
