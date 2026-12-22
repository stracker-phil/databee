import type { Rgb } from "@burrow/ui";
import { oklchToRgb, rgbToOklch } from "@burrow/ui/testing";

/** Reads a scheme file's colors for the contrast audit in `contrast.test.ts`; the WCAG math is Burrow's. */

/** The hex custom properties (`--name: #rrggbb;`) a scheme file declares. */
export function hexTokens(css: string): Record<string, string> {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return Object.fromEntries([...text.matchAll(/^\s*(--[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,6})\s*;/gm)].map((m) => [m[1], m[2]]));
}

/** How a surface token tints toward `--app-hue` (`oklch(from var(--app-hue) 0.9306 calc(c * 0.06) h)`): the surface's lightness and the share of the hue's chroma it keeps; null when the token is not declared that way. */
export function hueTint(schemeCss: string, token: string): { lightness: number; share: number } | null {
  const text = schemeCss.replace(/\/\*[\s\S]*?\*\//g, "");
  const match = text.match(new RegExp(`^\\s*${token}\\s*:\\s*oklch\\(\\s*from var\\(--app-hue\\)\\s+(\\d*\\.?\\d+)\\s+calc\\(\\s*c\\s*\\*\\s*(\\d*\\.?\\d+)\\s*\\)\\s+h\\s*\\)\\s*;`, "m"));
  return match ? { lightness: Number(match[1]), share: Number(match[2]) } : null;
}


/** The OKLCH lightness of an sRGB color (channels 0 to 1, as `hexToRgb` gives them), 0 to 1. */
export const oklchLightness = (rgb: Rgb): number => rgbToOklch(rgb)[0];

/** `oklch(from hue <lightness> calc(c * <share>) h)` for an sRGB hue (channels 0 to 1). */
export function tintOklch(hue: Rgb, lightness: number, share: number): Rgb {
  const [, C, h] = rgbToOklch(hue);
  return oklchToRgb([lightness, C * share, h]);
}

/** The share of `--text` a derived text level keeps in a scheme file (`--text-secondary-mix: 68%;` for `--text-secondary`), as 0 to 1. */
export function textMixAlpha(schemeCss: string, token: string): number {
  const text = schemeCss.replace(/\/\*[\s\S]*?\*\//g, "");
  const match = text.match(new RegExp(`^\\s*${token}-mix\\s*:\\s*(\\d+(?:\\.\\d+)?)%\\s*;`, "m"));
  if (!match) throw new Error(`${token}-mix is not declared as a percentage in the scheme`);
  return Number(match[1]) / 100;
}
