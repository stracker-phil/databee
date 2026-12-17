/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { contrastRatio, hexToRgb, over } from "@burrow/ui";
import { describe, expect, it } from "vitest";
import { hexTokens, hueTint, oklchLightness, textMixAlpha, tintOklch } from "./contrast";

type Rgb = ReturnType<typeof hexToRgb>;

const stylesDir = resolve(process.cwd(), "src", "styles");
const schemesDir = join(stylesDir, "schemes");

interface Scheme {
  id: string;
  css: string;
  tokens: Record<string, string>;
  secondary: number;
  muted: number;
}

const schemes = readdirSync(schemesDir)
  .filter((f) => f.endsWith(".css"))
  .sort()
  .map((f): Scheme => {
    const css = readFileSync(join(schemesDir, f), "utf8");
    return { id: f.replace(/\.css$/, ""), css, tokens: hexTokens(css), secondary: textMixAlpha(css, "--text-secondary"), muted: textMixAlpha(css, "--text-muted") };
  });

const BODY = 4.5;
const META = 3;

type Level = "text" | "secondary" | "muted";

const TINTED = ["--sidebar-bg", "--settings-nav-bg"];

function surfaceColor(scheme: Scheme, surface: string): Rgb {
  if (!TINTED.includes(surface)) return hexToRgb(scheme.tokens[surface]);
  const tint = hueTint(scheme.css, surface);
  if (tint === null) throw new Error(`${scheme.id}: ${surface} is not an oklch tint of --app-hue`);
  return tintOklch(hexToRgb(scheme.tokens["--app-hue"]), tint.lightness, tint.share);
}

function ratio(scheme: Scheme, surface: string, level: Level): number {
  const bg = surfaceColor(scheme, surface);
  const alpha = level === "text" ? 1 : scheme[level];
  return contrastRatio(over(hexToRgb(scheme.tokens["--text"]), alpha, bg), bg);
}

function failures(level: Level, min: number): string[] {
  return schemes.flatMap((scheme) =>
    ["--panel-bg", "--window-bg", "--control", ...TINTED]
      .filter((surface) => scheme.tokens[surface] || TINTED.includes(surface))
      .map((surface) => ({ surface, r: ratio(scheme, surface, level) }))
      .filter(({ r }) => r < min)
      .map(({ surface, r }) => `${scheme.id}: ${level === "text" ? "--text" : `--text-${level}`} on ${surface} is ${r.toFixed(2)}:1, needs ${min}:1`),
  );
}

describe("contrast helpers", () => {
  it("reads a text level's share from a scheme's own --text-secondary-mix and --text-muted-mix", () => {
    const css = "/* --text-secondary-mix: 10%; */\n:root {\n  --text-secondary-mix: 68%;\n  --text-muted-mix: 52.5%;\n}";
    expect(textMixAlpha(css, "--text-secondary")).toBeCloseTo(0.68, 5);
    expect(textMixAlpha(css, "--text-muted")).toBeCloseTo(0.525, 5);
  });

  it("rejects a scheme that declares no mix for a text level", () => {
    expect(() => textMixAlpha(":root { --text-secondary-mix: 68%; }", "--text-muted")).toThrow("--text-muted-mix");
  });
});

describe("scheme contrast", () => {
  it("covers every scheme file with its surface and text tokens", () => {
    expect(schemes.length).toBeGreaterThan(1);
    for (const { tokens } of schemes) {
      expect(Object.keys(tokens)).toEqual(expect.arrayContaining(["--text", "--panel-bg", "--window-bg"]));
    }
  });

  it("keeps --text-secondary-mix above --text-muted-mix in every scheme", () => {
    const flat = schemes
      .filter(({ secondary, muted }) => secondary <= muted)
      .map(({ id, secondary, muted }) => `${id}: --text-secondary-mix ${secondary * 100}% is not above --text-muted-mix ${muted * 100}%`);
    expect(flat).toEqual([]);
  });

  it("defines --app-hue and tints the sidebar and settings navigation with it in every scheme", () => {
    const missing = schemes.flatMap((s) => [
      ...(s.tokens["--app-hue"] ? [] : [`${s.id}: --app-hue is not a hex color`]),
      ...TINTED.filter((t) => hueTint(s.css, t) === null).map((t) => `${s.id}: ${t} is not an oklch tint of --app-hue`),
    ]);
    expect(missing).toEqual([]);
  });

  it("keeps the lightness of --window-bg in the tinted surfaces of every scheme", () => {
    const drift = schemes.flatMap((s) =>
      TINTED.flatMap((t) => {
        const tint = hueTint(s.css, t);
        const want = oklchLightness(hexToRgb(s.tokens["--window-bg"]));
        return tint && Math.abs(tint.lightness - want) > 0.005 ? [`${s.id}: ${t} lightness ${tint.lightness} differs from --window-bg ${want.toFixed(4)}`] : [];
      }),
    );
    expect(drift).toEqual([]);
  });

  it("uses --app-hue only in the two tinted surfaces", () => {
    const uses = [...readdirSync(stylesDir, { recursive: true, encoding: "utf8" })]
      .filter((f) => f.endsWith(".css"))
      .flatMap((f) =>
        readFileSync(join(stylesDir, f), "utf8")
          .replace(/\/\*[\s\S]*?\*\//g, "")
          .split("\n")
          .filter((line) => line.includes("var(--app-hue)") && !/^\s*--(sidebar-bg|settings-nav-bg)\s*:/.test(line))
          .map((line) => `${f}: ${line.trim()}`),
      );
    expect(uses).toEqual([]);
  });

  it("keeps body text readable on every surface it sits on", () => {
    expect(failures("text", BODY)).toEqual([]);
  });

  it("keeps secondary text (--text-secondary) readable on every surface it sits on", () => {
    expect(failures("secondary", META)).toEqual([]);
  });

  it("keeps meta text (--text-muted) readable on every surface it sits on", () => {
    expect(failures("muted", META)).toEqual([]);
  });
});
