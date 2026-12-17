import type { Rgb } from "@burrow/ui";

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


const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = (c: number) => Math.min(1, Math.max(0, c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));

function toOklch([r, g, b]: Rgb): [number, number, number] {
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(a, bb), (Math.atan2(bb, a) * 180) / Math.PI];
}

function fromOklch([L, C, h]: [number, number, number]): Rgb {
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    gam(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    gam(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    gam(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

/** The OKLCH lightness of an sRGB color (channels 0 to 1, as `hexToRgb` gives them), 0 to 1. */
export const oklchLightness = (rgb: Rgb): number => toOklch(rgb)[0];

/** `oklch(from hue <lightness> calc(c * <share>) h)` for an sRGB hue (channels 0 to 1). */
export function tintOklch(hue: Rgb, lightness: number, share: number): Rgb {
  const [, C, h] = toOklch(hue);
  return fromOklch([lightness, C * share, h]);
}

/** The share of `--text` a derived text level keeps in a scheme file (`--text-secondary-mix: 68%;` for `--text-secondary`), as 0 to 1. */
export function textMixAlpha(schemeCss: string, token: string): number {
  const text = schemeCss.replace(/\/\*[\s\S]*?\*\//g, "");
  const match = text.match(new RegExp(`^\\s*${token}-mix\\s*:\\s*(\\d+(?:\\.\\d+)?)%\\s*;`, "m"));
  if (!match) throw new Error(`${token}-mix is not declared as a percentage in the scheme`);
  return Number(match[1]) / 100;
}
