/// <reference types="node" />
import { join, resolve, sep } from "node:path";
import { accentHueTokens, PALETTE_TOKENS } from "@burrow/ui";
import { colorLiteralProblems, colorLiterals, customProperties, paletteProblems, readSources } from "@burrow/ui/testing";
import { describe, expect, it } from "vitest";
import { SCHEMES } from "../api/types";

const srcDir = resolve(process.cwd(), "src");
const schemesDir = join(srcDir, "styles", "schemes") + sep;

const all = readSources(srcDir);
const schemeFiles = all.filter(({ path }) => path.startsWith(schemesDir));
const themeCss = all.find(({ path }) => path === join(srcDir, "styles", "theme.css"))?.text ?? "";
const scanned = all.filter(({ path }) => !path.startsWith(schemesDir) && !/\.test\.tsx?$/.test(path) && !path.endsWith("types.gen.ts"));

describe("color literals", () => {
  it("live only in the scheme files", () => {
    expect(colorLiteralProblems(scanned)).toEqual([]);
  });

  it("scan sees the stylesheets and flags a literal", () => {
    expect(scanned.filter(({ path }) => path.endsWith(".css")).length).toBeGreaterThan(1);
    expect(scanned.length).toBeGreaterThan(10);
    expect(colorLiterals("a.css", "color: #fa8d3e;")).toHaveLength(1);
    expect(colorLiterals("a.ts", 'const c = "#fa8d3e";')).toHaveLength(1);
    expect(colorLiterals("a.css", "box-shadow: 0 0 4px rgba(0, 0, 0, 0.2)")).toHaveLength(1);
    expect(colorLiterals("a.css", "background: transparent; color: currentColor")).toEqual([]);
    expect(colorLiterals("a.ts", 'label: "Order #4711"')).toEqual([]);
  });
});

describe("scheme files", () => {
  it("exist for more than one scheme", () => {
    expect(schemeFiles.length).toBeGreaterThan(1);
  });

  it("exist for every scheme id", () => {
    const files = schemeFiles.map(({ path }) => path.slice(schemesDir.length)).sort();
    expect(files).toEqual(SCHEMES.map((s) => `${s.id}.css`).sort());
  });

  it("define the same set of custom properties, with a token for each accent hue", () => {
    expect(paletteProblems(schemeFiles, accentHueTokens())).toEqual([]);
  });
});

// PALETTE_TOKENS omits the fonts that Burrow's ui.md lists under Type.
const CONTRACT = [...PALETTE_TOKENS, "--font-ui", "--font-mono"];

describe("Burrow's token contract", () => {
  it("is declared for every scheme, by the scheme file or the shared derivations in theme.css", () => {
    expect(PALETTE_TOKENS.length).toBeGreaterThan(0);
    const shared = customProperties(themeCss);
    for (const { path, text } of schemeFiles) {
      const declared = [...customProperties(text), ...shared];
      expect({ path, missing: CONTRACT.filter((token) => !declared.includes(token)) }).toEqual({ path, missing: [] });
    }
  });
});
