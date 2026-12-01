export type Hue =
  | "sky"
  | "mint"
  | "peach"
  | "lilac"
  | "rose"
  | "lemon"
  | "aqua"
  | "periwinkle"
  | "coral";

export type DarkTone = "sky-dark" | "lilac-dark" | "aqua-dark" | "ink";

export type TileTone = "white" | Hue | DarkTone;

export type Status = "normal" | "warning" | "error" | "info" | "disabled";

export type TileSize = "s" | "w" | "t" | "l" | "f";

export interface HuePalette {
  id: Hue;
  cn: string;
  en: string;
  50: string;
  100: string;
  300: string;
  500: string;
  700: string;
  900: string;
}

export const HUE_PALETTES: Record<Hue, HuePalette> = {
  sky: {
    id: "sky",
    cn: "天蓝",
    en: "Sky",
    50: "var(--glaze-sky-50)",
    100: "var(--glaze-sky-100)",
    300: "var(--glaze-sky-300)",
    500: "var(--glaze-sky-500)",
    700: "var(--glaze-sky-700)",
    900: "var(--glaze-sky-900)",
  },
  mint: {
    id: "mint",
    cn: "薄荷",
    en: "Mint",
    50: "var(--glaze-mint-50)",
    100: "var(--glaze-mint-100)",
    300: "var(--glaze-mint-300)",
    500: "var(--glaze-mint-500)",
    700: "var(--glaze-mint-700)",
    900: "var(--glaze-mint-900)",
  },
  peach: {
    id: "peach",
    cn: "杏桃",
    en: "Peach",
    50: "var(--glaze-peach-50)",
    100: "var(--glaze-peach-100)",
    300: "var(--glaze-peach-300)",
    500: "var(--glaze-peach-500)",
    700: "var(--glaze-peach-700)",
    900: "var(--glaze-peach-900)",
  },
  lilac: {
    id: "lilac",
    cn: "丁香",
    en: "Lilac",
    50: "var(--glaze-lilac-50)",
    100: "var(--glaze-lilac-100)",
    300: "var(--glaze-lilac-300)",
    500: "var(--glaze-lilac-500)",
    700: "var(--glaze-lilac-700)",
    900: "var(--glaze-lilac-900)",
  },
  rose: {
    id: "rose",
    cn: "玫瑰",
    en: "Rose",
    50: "var(--glaze-rose-50)",
    100: "var(--glaze-rose-100)",
    300: "var(--glaze-rose-300)",
    500: "var(--glaze-rose-500)",
    700: "var(--glaze-rose-700)",
    900: "var(--glaze-rose-900)",
  },
  lemon: {
    id: "lemon",
    cn: "柠檬",
    en: "Lemon",
    50: "var(--glaze-lemon-50)",
    100: "var(--glaze-lemon-100)",
    300: "var(--glaze-lemon-300)",
    500: "var(--glaze-lemon-500)",
    700: "var(--glaze-lemon-700)",
    900: "var(--glaze-lemon-900)",
  },
  aqua: {
    id: "aqua",
    cn: "湖水",
    en: "Aqua",
    50: "var(--glaze-aqua-50)",
    100: "var(--glaze-aqua-100)",
    300: "var(--glaze-aqua-300)",
    500: "var(--glaze-aqua-500)",
    700: "var(--glaze-aqua-700)",
    900: "var(--glaze-aqua-900)",
  },
  periwinkle: {
    id: "periwinkle",
    cn: "长春花",
    en: "Periwinkle",
    50: "var(--glaze-periwinkle-50)",
    100: "var(--glaze-periwinkle-100)",
    300: "var(--glaze-periwinkle-300)",
    500: "var(--glaze-periwinkle-500)",
    700: "var(--glaze-periwinkle-700)",
    900: "var(--glaze-periwinkle-900)",
  },
  coral: {
    id: "coral",
    cn: "珊瑚",
    en: "Coral",
    50: "var(--glaze-coral-50)",
    100: "var(--glaze-coral-100)",
    300: "var(--glaze-coral-300)",
    500: "var(--glaze-coral-500)",
    700: "var(--glaze-coral-700)",
    900: "var(--glaze-coral-900)",
  },
};

export const HUE_LIST: HuePalette[] = [
  HUE_PALETTES.sky,
  HUE_PALETTES.mint,
  HUE_PALETTES.peach,
  HUE_PALETTES.lilac,
  HUE_PALETTES.rose,
  HUE_PALETTES.lemon,
  HUE_PALETTES.aqua,
  HUE_PALETTES.periwinkle,
  HUE_PALETTES.coral,
];

export interface TileTheme {
  id: TileTone;
  cn: string;
  code: string;
  bg: string;
  ink: string;
  soft: string;
  accent: string;
  mutedBar: string;
  track: string;
  divider: string;
  dark?: boolean;
}

export const TILE_THEMES: Record<TileTone, TileTheme> = {
  white: {
    id: "white",
    cn: "纯白",
    code: "N0",
    bg: "var(--glaze-n0)",
    ink: "var(--glaze-n900)",
    soft: "var(--glaze-n700)",
    accent: "var(--glaze-periwinkle-500)",
    mutedBar: "var(--glaze-tile-white-track)",
    track: "var(--glaze-tile-white-track)",
    divider: "var(--glaze-n50)",
  },
  sky: {
    id: "sky",
    cn: "天蓝",
    code: "Sky",
    bg: "var(--glaze-sky-100)",
    ink: "var(--glaze-sky-900)",
    soft: "var(--glaze-sky-700)",
    accent: "var(--glaze-sky-500)",
    mutedBar: "var(--glaze-sky-300)",
    track: "var(--glaze-tile-sky-track)",
    divider: "var(--glaze-tile-sky-divider)",
  },
  mint: {
    id: "mint",
    cn: "薄荷",
    code: "Mint",
    bg: "var(--glaze-mint-100)",
    ink: "var(--glaze-mint-900)",
    soft: "var(--glaze-mint-700)",
    accent: "var(--glaze-mint-500)",
    mutedBar: "var(--glaze-mint-300)",
    track: "var(--glaze-tile-mint-track)",
    divider: "var(--glaze-tile-mint-divider)",
  },
  peach: {
    id: "peach",
    cn: "杏桃",
    code: "Peach",
    bg: "var(--glaze-peach-100)",
    ink: "var(--glaze-peach-900)",
    soft: "var(--glaze-peach-700)",
    accent: "var(--glaze-peach-500)",
    mutedBar: "var(--glaze-peach-300)",
    track: "var(--glaze-tile-peach-track)",
    divider: "var(--glaze-tile-peach-divider)",
  },
  lilac: {
    id: "lilac",
    cn: "丁香",
    code: "Lilac",
    bg: "var(--glaze-lilac-100)",
    ink: "var(--glaze-lilac-900)",
    soft: "var(--glaze-lilac-700)",
    accent: "var(--glaze-lilac-500)",
    mutedBar: "var(--glaze-lilac-300)",
    track: "var(--glaze-tile-lilac-track)",
    divider: "var(--glaze-tile-lilac-divider)",
  },
  rose: {
    id: "rose",
    cn: "玫瑰",
    code: "Rose",
    bg: "var(--glaze-rose-100)",
    ink: "var(--glaze-rose-900)",
    soft: "var(--glaze-rose-700)",
    accent: "var(--glaze-rose-500)",
    mutedBar: "var(--glaze-rose-300)",
    track: "var(--glaze-tile-rose-track)",
    divider: "var(--glaze-tile-rose-divider)",
  },
  lemon: {
    id: "lemon",
    cn: "柠檬",
    code: "Lemon",
    bg: "var(--glaze-lemon-100)",
    ink: "var(--glaze-lemon-900)",
    soft: "var(--glaze-lemon-700)",
    accent: "var(--glaze-lemon-500)",
    mutedBar: "var(--glaze-lemon-300)",
    track: "var(--glaze-tile-lemon-track)",
    divider: "var(--glaze-tile-lemon-divider)",
  },
  aqua: {
    id: "aqua",
    cn: "湖水",
    code: "Aqua",
    bg: "var(--glaze-aqua-100)",
    ink: "var(--glaze-aqua-900)",
    soft: "var(--glaze-aqua-700)",
    accent: "var(--glaze-aqua-500)",
    mutedBar: "var(--glaze-aqua-300)",
    track: "var(--glaze-tile-aqua-track)",
    divider: "var(--glaze-tile-aqua-divider)",
  },
  periwinkle: {
    id: "periwinkle",
    cn: "长春花",
    code: "Periwinkle",
    bg: "var(--glaze-periwinkle-100)",
    ink: "var(--glaze-periwinkle-900)",
    soft: "var(--glaze-periwinkle-700)",
    accent: "var(--glaze-periwinkle-500)",
    mutedBar: "var(--glaze-periwinkle-300)",
    track: "var(--glaze-tile-periwinkle-track)",
    divider: "var(--glaze-tile-periwinkle-divider)",
  },
  coral: {
    id: "coral",
    cn: "珊瑚",
    code: "Coral",
    bg: "var(--glaze-coral-100)",
    ink: "var(--glaze-coral-900)",
    soft: "var(--glaze-coral-700)",
    accent: "var(--glaze-coral-500)",
    mutedBar: "var(--glaze-coral-300)",
    track: "var(--glaze-tile-coral-track)",
    divider: "var(--glaze-tile-coral-divider)",
  },
  "sky-dark": {
    id: "sky-dark",
    cn: "天蓝 · 深",
    code: "Sky 900",
    bg: "var(--glaze-dark-sky-bg)",
    ink: "#FFFFFF",
    soft: "var(--glaze-dark-sky-soft)",
    accent: "var(--glaze-sky-500)",
    mutedBar: "rgba(255,255,255,0.24)",
    track: "rgba(255,255,255,0.16)",
    divider: "rgba(255,255,255,0.16)",
    dark: true,
  },
  "lilac-dark": {
    id: "lilac-dark",
    cn: "丁香 · 深",
    code: "Lilac 900",
    bg: "var(--glaze-dark-lilac-bg)",
    ink: "#FFFFFF",
    soft: "var(--glaze-dark-lilac-soft)",
    accent: "var(--glaze-lilac-300)",
    mutedBar: "rgba(255,255,255,0.24)",
    track: "rgba(255,255,255,0.16)",
    divider: "rgba(255,255,255,0.16)",
    dark: true,
  },
  "aqua-dark": {
    id: "aqua-dark",
    cn: "湖水 · 深",
    code: "Aqua 900",
    bg: "var(--glaze-dark-aqua-bg)",
    ink: "#FFFFFF",
    soft: "var(--glaze-dark-aqua-soft)",
    accent: "var(--glaze-aqua-300)",
    mutedBar: "rgba(255,255,255,0.24)",
    track: "rgba(255,255,255,0.16)",
    divider: "rgba(255,255,255,0.16)",
    dark: true,
  },
  ink: {
    id: "ink",
    cn: "墨色",
    code: "Ink",
    bg: "var(--glaze-dark-ink-bg)",
    ink: "#FFFFFF",
    soft: "var(--glaze-dark-ink-soft)",
    accent: "var(--glaze-periwinkle-300)",
    mutedBar: "rgba(255,255,255,0.24)",
    track: "rgba(255,255,255,0.16)",
    divider: "rgba(255,255,255,0.16)",
    dark: true,
  },
};

export const SEMANTIC_TOKENS: Record<
  Status,
  {
    name: string;
    label: string;
    dot: string;
    base: string;
    bg50: string;
    pillBg: string;
    ink: string;
  }
> = {
  normal: {
    name: "正常",
    label: "正常",
    dot: "var(--glaze-mint-500)",
    base: "薄荷 500",
    bg50: "var(--glaze-mint-50)",
    pillBg: "var(--glaze-mint-100)",
    ink: "var(--glaze-mint-700)",
  },
  warning: {
    name: "注意",
    label: "注意",
    dot: "var(--glaze-peach-500)",
    base: "杏桃 500",
    bg50: "var(--glaze-peach-50)",
    pillBg: "var(--glaze-peach-100)",
    ink: "var(--glaze-peach-700)",
  },
  error: {
    name: "异常",
    label: "异常",
    dot: "var(--glaze-coral-500)",
    base: "珊瑚 500",
    bg50: "var(--glaze-coral-50)",
    pillBg: "var(--glaze-coral-100)",
    ink: "var(--glaze-coral-700)",
  },
  info: {
    name: "信息",
    label: "进行中",
    dot: "var(--glaze-sky-500)",
    base: "天蓝 500",
    bg50: "var(--glaze-sky-50)",
    pillBg: "var(--glaze-sky-100)",
    ink: "var(--glaze-sky-700)",
  },
  disabled: {
    name: "停用",
    label: "已停用",
    dot: "var(--glaze-n500)",
    base: "中性 300",
    bg50: "var(--glaze-n25)",
    pillBg: "var(--glaze-n50)",
    ink: "var(--glaze-n700)",
  },
};
