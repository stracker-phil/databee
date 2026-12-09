/** Reads a scheme file's colors for the contrast audit in `contrast.test.ts`; the WCAG math is Burrow's. */

/** The hex custom properties (`--name: #rrggbb;`) a scheme file declares. */
export function hexTokens(css: string): Record<string, string> {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return Object.fromEntries([...text.matchAll(/^\s*(--[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,6})\s*;/gm)].map((m) => [m[1], m[2]]));
}

/** The share of `--text` a derived text level keeps in a scheme file (`--text-secondary-mix: 68%;` for `--text-secondary`), as 0 to 1. */
export function textMixAlpha(schemeCss: string, token: string): number {
  const text = schemeCss.replace(/\/\*[\s\S]*?\*\//g, "");
  const match = text.match(new RegExp(`^\\s*${token}-mix\\s*:\\s*(\\d+(?:\\.\\d+)?)%\\s*;`, "m"));
  if (!match) throw new Error(`${token}-mix is not declared as a percentage in the scheme`);
  return Number(match[1]) / 100;
}
