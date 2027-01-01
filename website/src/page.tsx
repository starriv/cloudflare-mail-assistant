import { ArrowUpIcon } from "@phosphor-icons/react/dist/ssr/ArrowUp";
import { ArrowUpRightIcon } from "@phosphor-icons/react/dist/ssr/ArrowUpRight";
import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr/CaretDown";
import { GithubLogoIcon } from "@phosphor-icons/react/dist/ssr/GithubLogo";
import { GlobeIcon } from "@phosphor-icons/react/dist/ssr/Globe";
import { renderToStaticMarkup } from "react-dom/server";
import { FootnoteLink } from "./footnote-link.tsx";
import { Inbox } from "./inbox.tsx";
import { SafeReading } from "./safe-reading.tsx";

const repository = "https://github.com/starriv/cloudflare-mail-assistant";
const signatureGuide = `${repository}/blob/main/docs/request-signing.md`;
const deploy = `https://deploy.workers.cloudflare.com/?url=${repository}`;

function Brand() {
  return (
    <a className="brand" href="#top">
      <img width="42" height="42" alt="" src="/logo.svg" />
      Cloudflare Mail
    </a>
  );
}

function DeployLink({ en }: { en: boolean }) {
  return (
    <a href={deploy} className="button primary" target="_blank" rel="noreferrer">
      <svg viewBox="0 0 32 20" aria-hidden="true" width="25" fill="currentColor">
        <path d="M23 13H8l11-.75c2-.15 3.5.4 4-2l1.2-4a9.5 9.5 0 0 0-18 2.3 4 4 0 0 0-4.6 5A5 5 0 0 0 0 17h22l.9-2.6zM25 7.6l-1 3c-.3 1 .3 1.8 1.5 1.9L29 13l-3.7.2c-1.2.1-1.3.5-1.7 1.8l-.6 2h9c0-5-2.8-8.8-7-9.4Z" />
      </svg>
      {en ? "Deploy to Cloudflare" : "部署到 Cloudflare"}
    </a>
  );
}

function Flight() {
  return (
    <svg className="flight" viewBox="0 0 196 108" fill="none" aria-hidden="true">
      <path
        stroke="white"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeDasharray="6 7"
        d="M4 91C64 103 101 71 80 58S50 119 145 45"
      />
      <g className="plane">
        <path fill="#3873c7" d="M133 32 191 9 169 60 155 44 144 52 145 39Z" />
        <path fill="#fff" d="M133 31 191 9 145 39Z" />
        <path fill="#d5edff" d="M153 40 191 9 169 57Z" />
        <path fill="#86bafb" d="M145 39 191 9 153 40 144 52Z" />
      </g>
    </svg>
  );
}

export function renderPage(en: boolean) {
  const sendingPlanId = "sending-plan";
  const sendingTitle = en ? "Sending limits by plan" : "发信限制与套餐要求";
  const features = [
    [
      "letter",
      <FootnoteLink key="domain" targetId={sendingPlanId} note={sendingTitle}>
        {en ? "Domain email" : "域名收发"}
      </FootnoteLink>,
      en
        ? "Multiple addresses on the same domain share one inbox."
        : "同一域名下的多个地址共用一个收件箱。",
    ],
    [
      "write",
      en ? "AI summaries and drafts" : "AI 速览与草稿",
      en
        ? "AI summarizes unread mail, extracts tasks and drafts replies based on the original message."
        : "AI 汇总未读邮件，提取待办事项，并根据原文起草回复。",
    ],
    [
      "bell",
      en ? "Telegram alerts" : "Telegram 通知",
      en
        ? "Alerts cover priority mail. Verification codes can be copied without revealing them."
        : "重点邮件可推送至 Telegram。验证码默认隐藏，支持直接复制。",
      "#demo",
    ],
    [
      "shield",
      en ? "Email security" : "邮箱安全",
      <span key="security">
        <a href="#zero-trust">Cloudflare Access</a>
        {en
          ? " controls sign-in. A browser sandbox isolates each message."
          : " 管理登录权限，浏览器沙箱隔离邮件正文。"}
      </span>,
      "#safe-reading",
    ],
    [
      "api",
      en ? "Client API" : "客户端 API",
      en
        ? "Apps can sync messages, read AI Glance reports and send mail through the API."
        : "客户端可通过 API 增量同步邮件、读取 AI 速览和发信。",
      "#api",
    ],
    [
      "storage",
      en ? "Mail storage" : "邮件存储",
      en
        ? "R2 stores original messages and attachments. D1 stores the mail index, summaries and tasks."
        : "R2 保存邮件原文和附件，D1 保存邮件索引、摘要和待办。",
    ],
  ] as const;
  const stepIcons = ["route", "deploy", "rules"];
  const steps = en
    ? [
        [
          "Enable Email Routing",
          "Enable Email Routing for the domain and verify the destination address for forwarded mail.",
        ],
        [
          "Deploy the Worker",
          "Select “Deploy to Cloudflare”, connect GitHub and enter the sender and verified destination addresses.",
        ],
        [
          "Configure routing",
          "Route incoming mail to the cloudflare-mail Worker. Configure Cloudflare Access for the dashboard.",
        ],
      ]
    : [
        ["启用邮件路由", "为域名启用 Email Routing，并验证接收转发邮件的目标邮箱。"],
        ["部署 Worker", "选择「部署到 Cloudflare」，关联 GitHub，填写发件地址和已验证的目标地址。"],
        [
          "配置路由规则",
          "将来信路由到 cloudflare-mail Worker。使用网页工作台还需配置 Cloudflare Access。",
        ],
      ];
  const notes = en
    ? [
        [
          "Telegram notification settings",
          "Telegram notifications are optional and cover only priority mail. When non-urgent notifications are muted, verification codes and high-priority messages still trigger alerts.",
        ],
        [
          "Dashboard access",
          "Cloudflare Access policies apply to /dashboard and its subpaths. The Worker checks each request. Access requires both the team domain and the application audience (AUD).",
          "zero-trust",
        ],
        [
          "When do external images load?",
          "The dashboard blocks external images automatically in quarantined messages and in mail marked as spam or phishing. For other incoming mail, AI decides whether to load external images. If it can’t decide, they stay hidden. Loading a remote image can tell the sender you opened the email. Hiding it later won’t undo that request.",
          "external-images",
        ],
        [
          "Forwarding to an existing inbox",
          "By default, the verified address receives a summary of each priority message with the original attached as an .eml file. Large originals arrive separately. Other options include forwarding only the original or sending the summary and original separately.",
        ],
        [
          "Parsing and classification failures",
          "If parsing or classification fails, the Worker attempts to forward the original message to the verified address. AI Glance runs separately after delivery.",
        ],
        [
          "Classification and sender rules",
          "Rules can match a sender address, domain or subject. The dashboard lets users edit classification prompts and test rules on past messages before saving. Categories can also be changed on individual messages.",
        ],
        [
          "Message retention",
          "Incoming mail is kept for 30 days by default. RETENTION_DAYS sets the initial period, which can be adjusted in the dashboard. Automatic cleanup skips starred and sent messages.",
        ],
      ]
    : [
        [
          "Telegram 通知与静音设置",
          "Telegram 通知可单独开启，仅推送重点邮件。开启「非紧急通知静音投递」后，验证码和高优先级邮件仍会正常提醒。",
        ],
        [
          "工作台访问权限",
          "Cloudflare Access 控制 /dashboard 及其子路径的访问权限，Worker 对每次请求进行验证。配置团队域名和应用受众标识（AUD）后，工作台才会开放。",
          "zero-trust",
        ],
        [
          "什么时候会加载外部图片？",
          "工作台不会自动加载已拦截邮件、垃圾邮件和钓鱼邮件中的外部图片。其他来信由 AI 判断，判断失败时保持隐藏。加载外部图片可能让发件人知道你打开了邮件，之后隐藏图片也无法撤回已经发出的请求。",
          "external-images",
        ],
        [
          "重点邮件转发",
          "现有邮箱通过验证后可作为转发地址。默认投递邮件摘要，原文以 .eml 附件随信发送，过大时单独转发。也可选择仅转发原文，或分别发送摘要和原文。",
        ],
        [
          "解析或分类失败时的投递方式",
          "解析或分类失败时，Worker 会尝试将原邮件转发到已验证的邮箱。AI 速览在收信后单独生成，生成失败不影响邮件投递。",
        ],
        [
          "邮件分类与发件人规则",
          "规则可按发件地址、域名或主题匹配。工作台支持编辑分类提示词，保存前可用历史邮件试跑。单封邮件的分类可在详情页修改。",
        ],
        [
          "邮件保留期限",
          "来信默认保留 30 天。初始保留期由 RETENTION_DAYS 指定，可在工作台调整。自动清理会跳过已标星和已发送的邮件。",
        ],
      ];
  return renderToStaticMarkup(
    <>
      <div className="hero" id="top">
        <img
          alt=""
          className="landscape"
          src="/mailbox.webp"
          width="1881"
          height="836"
          fetchPriority="high"
        />
        <header className="wrap">
          <Brand />
          <div className="actions">
            <a className="language" href={en ? "/" : "/en/"} lang={en ? "zh-CN" : "en"}>
              <GlobeIcon size={19} />
              {en ? "中文" : "English"}
            </a>
            <a
              className="github"
              aria-label="GitHub"
              href={repository}
              target="_blank"
              rel="noreferrer"
            >
              <GithubLogoIcon weight="fill" size={20} />
              <span>GitHub</span>
              <ArrowUpRightIcon weight="bold" size={14} />
            </a>
          </div>
        </header>
        <div className="intro wrap">
          <h1>
            {en ? "Self-hosted" : "自托管"}
            <br />
            <em>{en ? "domain email" : "域名邮箱"}</em>
          </h1>
          <p>
            {en ? "Runs on Cloudflare Workers." : "运行在 Cloudflare Workers 上。"}
            <br />
            {en ? "AI sorts mail and drafts replies." : "自动分类来信、提取待办并起草回复。"}
          </p>
          <DeployLink en={en} />
        </div>
        <Flight />
      </div>
      <main>
        <section id="features" className="wrap features" aria-label={en ? "Features" : "功能介绍"}>
          {features.map(([icon, title, copy, target]) => (
            <div key={icon}>
              <img src={`/${icon}.svg`} loading="lazy" alt="" width="44" height="44" />
              <h2>
                {target ? (
                  <a className="feature-link" href={target}>
                    {title}
                    <CaretDownIcon size={15} weight="bold" />
                  </a>
                ) : (
                  title
                )}
              </h2>
              <p>{copy}</p>
            </div>
          ))}
        </section>
        <Inbox en={en} />
        <SafeReading en={en} />
        <section className="wrap setup" id="deploy">
          <h2>
            {en ? "Mailbox " : "邮箱"}
            <em>{en ? "deployment" : "部署与配置"}</em>
          </h2>
          <p>
            {en
              ? "Deployment requires a domain with DNS hosted on Cloudflare."
              : "部署前需将域名的 DNS 托管在 Cloudflare。"}
          </p>
          <ol>
            {steps.map(([title, copy], index) => (
              <li key={title}>
                <img
                  width="72"
                  height="72"
                  loading="lazy"
                  src={`/${stepIcons[index]}.svg`}
                  alt=""
                />
                <h3>
                  <span className="step-number" aria-hidden="true">
                    0{index + 1}
                  </span>
                  {title}
                </h3>
                <p>{copy}</p>
              </li>
            ))}
          </ol>
          <div className="deploy-actions">
            <DeployLink en={en} />
            <a
              className="text-link"
              href={`${repository}/blob/main/DEPLOY_WITH_AI.md`}
              target="_blank"
              rel="noreferrer"
            >
              {en ? "AI deployment guide" : "AI 辅助部署指南"}
              <ArrowUpRightIcon weight="bold" />
            </a>
          </div>
        </section>
        <section className="wrap" id="faq">
          <div className="faq-heading">
            <h2>{en ? "Configuration notes" : "配置说明"}</h2>
            <img src="/courier.webp" loading="lazy" width="216" height="156" alt="" />
          </div>
          <div>
            <details id={sendingPlanId}>
              <summary>
                {sendingTitle}
                <CaretDownIcon size={18} weight="bold" />
              </summary>
              <p>
                {en
                  ? "On Workers Free, Cloudflare can receive mail and send to verified destinations in your account. To email or reply to other addresses, configure Resend or enable Email Sending for your domain on Workers Paid."
                  : "Workers Free 支持收信，默认只能发给当前 Cloudflare 账户已验证的地址。向其他地址发信或回复，可选用 Resend，或升级到 Workers Paid 并为发件域名启用 Email Sending。"}
              </p>
              <a
                className="text-link"
                href="https://developers.cloudflare.com/email-service/platform/pricing/"
                target="_blank"
                rel="noreferrer"
              >
                {en ? "Cloudflare Email Service pricing" : "查看 Cloudflare 官方定价"}
                <ArrowUpRightIcon weight="bold" />
              </a>
            </details>
            <details id="api">
              <summary>
                {en ? "API access and device permissions" : "API 接入与设备权限"}
                <CaretDownIcon size={18} weight="bold" />
              </summary>
              <p>
                {en
                  ? "The dashboard assigns read, write and send permissions per device. Each API request requires a device token and a signature from the paired device."
                  : "工作台可为每台设备分别授予读取、修改和发信权限。每次 API 请求都需携带设备令牌和设备签名。"}
              </p>
              <dl className="endpoints">
                <dt>{en ? "Sync changes" : "增量同步"}</dt>
                <dd>
                  <code>GET /api/v1/messages/sync</code>
                </dd>
                <dt>{en ? "Read AI Glance" : "读取 AI 速览"}</dt>
                <dd>
                  <code>GET /api/v1/glance</code>
                </dd>
                <dt>{en ? "Send mail" : "发送邮件"}</dt>
                <dd>
                  <code>POST /api/v1/messages/send</code>
                </dd>
              </dl>
              <a className="text-link" href={signatureGuide} target="_blank" rel="noreferrer">
                {en ? "Request signing guide" : "查看请求签名规范"}
                <ArrowUpRightIcon weight="bold" />
              </a>
            </details>
            {notes.map(([title, description, id]) => (
              <details key={title} id={id}>
                <summary>
                  {title}
                  <CaretDownIcon size={18} weight="bold" />
                </summary>
                <p>{description}</p>
              </details>
            ))}
          </div>
        </section>
      </main>
      <footer>
        <div className="wrap">
          <Brand />
          <span className="credit">
            {en ? "An independent project by Starriv" : "由 Starriv 独立开发"}
          </span>
          <a href={repository}>GitHub</a>
          <a href={signatureGuide}>{en ? "API signing" : "API 签名规范"}</a>
          <a href="#top" aria-label={en ? "Back to top" : "回到顶部"}>
            <ArrowUpIcon size={19} weight="bold" />
          </a>
        </div>
        <img
          className="valley"
          src="/valley.webp"
          width="2172"
          height="724"
          loading="lazy"
          alt=""
        />
      </footer>
    </>,
  );
}
