/// <reference types="node" />
import { scrollRuleProblems } from "@burrow/ui";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Read from disk: Vitest blanks every CSS module unless CSS processing is on.
const srcDir = resolve(process.cwd(), "src");

const stylesheets: [string, string][] = readdirSync(srcDir, { recursive: true, encoding: "utf8" })
  .filter((rel: string) => rel.endsWith(".css"))
  .map((rel: string): [string, string] => [rel, readFileSync(join(srcDir, rel), "utf8")]);

describe("scroll rule", () => {
  it("finds the stylesheets under src", () => {
    expect(stylesheets.length).toBeGreaterThan(5);
  });

  it("holds in every stylesheet", () => {
    const problems = stylesheets.flatMap(([path, css]) => scrollRuleProblems(css, path));
    expect(problems).toEqual([]);
  });
});
