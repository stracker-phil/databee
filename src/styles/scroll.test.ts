/// <reference types="node" />
import { readSources, scrollRuleProblemsIn } from "@burrow/ui/testing";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const stylesheets = readSources(resolve(process.cwd(), "src"), { extensions: [".css"] });

describe("scroll rule", () => {
  it("finds the stylesheets under src", () => {
    expect(stylesheets.length).toBeGreaterThan(5);
  });

  it("holds in every stylesheet", () => {
    expect(scrollRuleProblemsIn(stylesheets)).toEqual([]);
  });
});
