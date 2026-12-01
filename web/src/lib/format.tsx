import { createContext, type ReactNode, useContext, useMemo } from "react";
import { useTranslation } from "react-i18next";
import i18n, { type Locale, resolveLocale } from "@/i18n";

export const DEFAULT_TIMEZONE = "Asia/Shanghai";

const nfCache = new Map<Locale, Intl.NumberFormat>();
const pfCache = new Map<Locale, Intl.NumberFormat>();

function getNumberFormatter(locale: Locale): Intl.NumberFormat {
  let fmt = nfCache.get(locale);
  if (!fmt) {
    fmt = new Intl.NumberFormat(locale);
    nfCache.set(locale, fmt);
  }
  return fmt;
}

function getPercentFormatter(locale: Locale): Intl.NumberFormat {
  let fmt = pfCache.get(locale);
  if (!fmt) {
    fmt = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });
    pfCache.set(locale, fmt);
  }
  return fmt;
}

export const formatNumber = (n: number, locale = resolveLocale(i18n.language)) =>
  getNumberFormatter(locale).format(n);

export const formatPercent = (ratio: number, locale = resolveLocale(i18n.language)) =>
  getPercentFormatter(locale).format(ratio);

export interface DateFormatters {
  locale: Locale;
  timeZone: string;
  short(iso: string): string;
  full(iso: string): string;
  time(iso: string): string;
  dayKey(date: Date): string;
}

export function createDateFormatters(timeZone: string, locale: Locale = "zh-CN"): DateFormatters {
  const base = { timeZone, hour12: false } as const;
  const short = new Intl.DateTimeFormat(locale, {
    ...base,
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const full = new Intl.DateTimeFormat(locale, {
    ...base,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const time = new Intl.DateTimeFormat(locale, {
    ...base,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return {
    locale,
    timeZone,
    short: (iso) => short.format(new Date(iso)),
    full: (iso) => full.format(new Date(iso)),
    time: (iso) => time.format(new Date(iso)),
    dayKey: (d) => day.format(d),
  };
}

const DateFormatContext = createContext<DateFormatters>(createDateFormatters(DEFAULT_TIMEZONE));

export function DateFormatProvider({
  timeZone,
  children,
}: {
  timeZone: string;
  children: ReactNode;
}) {
  const { i18n: inst } = useTranslation();
  const locale = resolveLocale(inst.language);
  const value = useMemo(() => createDateFormatters(timeZone, locale), [timeZone, locale]);
  return <DateFormatContext value={value}>{children}</DateFormatContext>;
}

export function useDateFormat(): DateFormatters {
  return useContext(DateFormatContext);
}
