import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { en } from "./locales/en";
import { type TranslationDict, zhCN } from "./locales/zh-CN";
import { zhTW } from "./locales/zh-TW";

export const SUPPORTED_LOCALES = ["zh-CN", "zh-TW", "en"] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];

export const LOCALE_LABELS: Record<Locale, string> = {
  "zh-CN": "简体中文",
  "zh-TW": "繁體中文",
  en: "English",
};

export const LOCALE_SHORT: Record<Locale, string> = {
  "zh-CN": "简",
  "zh-TW": "繁",
  en: "EN",
};

const STORAGE_KEY = "mail-assistant:locale";

function normalizeTag(tag: string): Locale | null {
  const lower = tag.trim().toLowerCase();
  if (!lower) return null;
  if (lower === "zh-tw" || lower === "zh-hk" || lower === "zh-mo" || lower.startsWith("zh-hant")) {
    return "zh-TW";
  }
  if (lower.startsWith("zh")) return "zh-CN";
  if (lower.startsWith("en")) return "en";
  return null;
}

export function detectInitialLocale(): Locale {
  if (typeof window !== "undefined") {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved && (SUPPORTED_LOCALES as readonly string[]).includes(saved)) {
        return saved as Locale;
      }
    } catch {}
    const candidates = navigator.languages?.length ? navigator.languages : [navigator.language];
    for (const tag of candidates) {
      if (!tag) continue;
      const matched = normalizeTag(tag);
      if (matched) return matched;
    }
  }
  return "zh-CN";
}

function syncHtmlLang(lng: string) {
  if (typeof document !== "undefined") {
    document.documentElement.lang = lng;
  }
}

const initialLocale = detectInitialLocale();
syncHtmlLang(initialLocale);

void i18n.use(initReactI18next).init({
  resources: {
    "zh-CN": { translation: zhCN },
    "zh-TW": { translation: zhTW },
    en: { translation: en },
  },
  lng: initialLocale,
  fallbackLng: "zh-CN",
  interpolation: { escapeValue: false },
});

i18n.on("languageChanged", syncHtmlLang);

export function resolveLocale(lng: string | undefined): Locale {
  if (lng && (SUPPORTED_LOCALES as readonly string[]).includes(lng)) {
    return lng as Locale;
  }
  return normalizeTag(lng ?? "") ?? "zh-CN";
}

export function setLocale(locale: Locale): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, locale);
  } catch {}
  void i18n.changeLanguage(locale);
}

const VALIDATION_MAP: Record<string, { "zh-TW": string; en: string }> = {
  不能为空: { "zh-TW": "不可留空", en: "Required" },
  请输入整数: { "zh-TW": "請輸入整數", en: "Must be an integer" },
  "不超过 40 个字": { "zh-TW": "不可超過 40 字", en: "Max 40 characters" },
  "不超过 64 个字符": { "zh-TW": "不可超過 64 字元", en: "Max 64 characters" },
  "不超过 100 个字": { "zh-TW": "不可超過 100 字", en: "Max 100 characters" },
  "不超过 200 个字符": { "zh-TW": "不可超過 200 字元", en: "Max 200 characters" },
  "不超过 300 个字": { "zh-TW": "不可超過 300 字", en: "Max 300 characters" },
  "不超过 1000 个字": { "zh-TW": "不可超過 1000 字", en: "Max 1,000 characters" },
  "至少 500": { "zh-TW": "至少 500", en: "Min 500" },
  "不超过 50000": { "zh-TW": "不可超過 50000", en: "Max 50,000" },
  "至少 1 小时": { "zh-TW": "至少 1 小時", en: "Min 1 hour" },
  "不超过 168 小时": { "zh-TW": "不可超過 168 小時", en: "Max 168 hours" },
  "至少 5 封": { "zh-TW": "至少 5 封", en: "Min 5 emails" },
  "不超过 100 封": { "zh-TW": "不可超過 100 封", en: "Max 100 emails" },
  "至少 1 天": { "zh-TW": "至少 1 天", en: "Min 1 day" },
  "不超过 3650 天": { "zh-TW": "不可超過 3650 天", en: "Max 3,650 days" },
  "最多 200 条": { "zh-TW": "最多 200 條", en: "Max 200 rules" },
  "不小于 0%": { "zh-TW": "不可小於 0%", en: "Min 0%" },
  "不大于 100%": { "zh-TW": "不可大於 100%", en: "Max 100%" },
  "只能包含字母、数字和连字符": {
    "zh-TW": "僅能包含英數字與連字號",
    en: "Letters, numbers, and hyphens only",
  },
  "格式：boss@corp.com": { "zh-TW": "格式：boss@corp.com", en: "Format: boss@corp.com" },
  "格式：github.com": { "zh-TW": "格式：github.com", en: "Format: github.com" },
  主题规则不能设为信任: {
    "zh-TW": "主旨規則不可設為信任",
    en: "Subject rules cannot use Trust",
  },
  "模型名形如 @cf/meta/llama-3.3-70b-instruct-fp8-fast": {
    "zh-TW": "模型名稱格式如 @cf/meta/llama-3.3-70b-instruct-fp8-fast",
    en: "Expected model ID like @cf/meta/llama-3.3-70b-instruct-fp8-fast",
  },
  "模型名形如 @cf/cloudflare/clairic": {
    "zh-TW": "模型名稱格式如 @cf/cloudflare/clairic",
    en: "Expected model ID like @cf/cloudflare/clairic",
  },
};

export function localizeValidationMessage(msg: string, locale: Locale): string {
  if (locale === "zh-CN") return msg;
  return VALIDATION_MAP[msg]?.[locale] ?? msg;
}

declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: "translation";
    resources: {
      translation: TranslationDict;
    };
  }
}

export default i18n;
