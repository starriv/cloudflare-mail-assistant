export interface Palette {
  page: string;
  surface: string;
  sunken: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
}

export const LIGHT: Palette = {
  page: "#f3f4f6",
  surface: "#ffffff",
  sunken: "#f6f7f9",
  border: "#e3e5ea",
  text: "#1a1c21",
  muted: "#5d626d",
  accent: "#2f54c9",
};

export const DARK: Palette = {
  page: "#121316",
  surface: "#1c1e23",
  sunken: "#25282e",
  border: "#33363d",
  text: "#e9eaee",
  muted: "#a3a8b3",
  accent: "#8ea8f2",
};

export type Tone = "neutral" | "info" | "success" | "warning" | "danger";

export interface ToneColors {
  bg: string;
  text: string;
  dot: string;
}

export const TONES_LIGHT: Record<Tone, ToneColors> = {
  neutral: { bg: "#eef0f3", text: "#454a55", dot: "#8a909c" },
  info: { bg: "#e9efff", text: "#2443a8", dot: "#3b63d9" },
  success: { bg: "#e5f4ec", text: "#1d6a43", dot: "#2f9a63" },
  warning: { bg: "#fdf0dc", text: "#8a4b00", dot: "#d98a1c" },
  danger: { bg: "#fde8e7", text: "#a12a22", dot: "#d9443a" },
};

export const TONES_DARK: Record<Tone, ToneColors> = {
  neutral: { bg: "#2b2e35", text: "#c9cdd6", dot: "#8a909c" },
  info: { bg: "#1f2a4d", text: "#b3c6ff", dot: "#7d9cf5" },
  success: { bg: "#17352a", text: "#9fdcbc", dot: "#4cc08a" },
  warning: { bg: "#3b2a12", text: "#f3c47e", dot: "#e8a23f" },
  danger: { bg: "#41201e", text: "#f4aaa4", dot: "#ec6a60" },
};

// 内联在 style="..." 双引号属性中，字体名只能使用单引号
export const FONT_SANS =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', sans-serif";
export const FONT_MONO = "ui-monospace, 'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace";

export const RADIUS = { card: "14px", tile: "10px", chip: "999px" } as const;
