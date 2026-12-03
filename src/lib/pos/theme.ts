// Turns the three colours picked in the store settings into the design tokens of
// src/styles.css. A colour left at null keeps the stylesheet's own value.
import type { ThemeColors } from "./types";
import { DEFAULT_COLORS } from "./config";

export const THEME_VARIABLES = [
  "--primary",
  "--primary-foreground",
  "--ring",
  "--background",
  "--card",
  "--popover",
  "--secondary",
  "--muted",
  "--accent",
  "--border",
  "--input",
  "--foreground",
  "--card-foreground",
  "--popover-foreground",
  "--secondary-foreground",
  "--accent-foreground",
  "--muted-foreground",
] as const;

/** White or near-black, whichever reads better on the given #rrggbb colour. */
export function readableOn(hex: string): string {
  const channel = (start: number) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  return luminance > 0.45 ? "#111827" : "#ffffff";
}

export function themeVariables(colors: ThemeColors): Record<string, string> {
  const vars: Record<string, string> = {};
  const background = colors.background ?? DEFAULT_COLORS.background;
  const text = colors.text ?? DEFAULT_COLORS.text;
  const mix = (share: number) => `color-mix(in srgb, ${background} ${share}%, ${text})`;

  if (colors.primary) {
    vars["--primary"] = colors.primary;
    vars["--ring"] = colors.primary;
    vars["--primary-foreground"] = readableOn(colors.primary);
  }
  if (colors.background) {
    vars["--background"] = background;
    vars["--card"] = mix(96);
    vars["--popover"] = mix(96);
    vars["--secondary"] = mix(91);
    vars["--muted"] = mix(91);
    vars["--accent"] = mix(86);
    vars["--border"] = mix(82);
    vars["--input"] = mix(76);
  }
  if (colors.text) {
    vars["--foreground"] = text;
    vars["--card-foreground"] = text;
    vars["--popover-foreground"] = text;
    vars["--secondary-foreground"] = text;
    vars["--accent-foreground"] = text;
  }
  if (colors.text || colors.background) vars["--muted-foreground"] = mix(35);
  return vars;
}
