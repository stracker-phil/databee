/// <reference types="node" />
import { importSpecifiers, readSources, tauriImportOffenders } from "@burrow/ui/testing";
import { join, resolve as absolute } from "node:path";
import { describe, expect, it } from "vitest";

const srcDir = absolute(process.cwd(), "src");
const tauriFiles = [join(srcDir, "api", "index.ts"), join(srcDir, "stage", "api.ts")];
const onDisk = readSources(srcDir, {
  extensions: [".ts", ".tsx"],
  skip: (path) => /\.test\.tsx?$/.test(path) || path.startsWith(join(srcDir, "test")),
});

const sources = import.meta.glob<string>(
  ["/src/**/*.{ts,tsx}", "!/src/**/*.test.*", "!/src/test/**", "!/src/test-setup.ts", "!/src/**/*.gen.ts", "!/src/**/*.d.ts"],
  { query: "?raw", import: "default", eager: true },
);

/** Resolves a relative specifier against the importing file; bare specifiers come back unchanged. */
function resolve(from: string, specifier: string): string {
  if (!specifier.startsWith(".")) return specifier;
  const parts = from.split("/").slice(0, -1);
  for (const segment of specifier.split("/")) {
    if (segment === "..") parts.pop();
    else if (segment !== ".") parts.push(segment);
  }
  return parts.join("/");
}

function inside(path: string, folder: string): boolean {
  return path === folder || path.startsWith(`${folder}/`) || path.startsWith(`${folder}.`);
}

const files = Object.entries(sources);

describe("module boundaries", () => {
  it("finds the sources it checks", () => {
    expect(files.length).toBeGreaterThan(50);
    expect(Object.keys(sources)).toContain("/src/api/index.ts");
  });

  it("keeps Tauri imports in src/api/index.ts and src/stage/api.ts", () => {
    expect(onDisk.map(({ path }) => path)).toEqual(expect.arrayContaining(tauriFiles));
    expect(tauriImportOffenders(onDisk, (path) => tauriFiles.includes(path))).toEqual([]);
  });

  it("keeps the core from importing Stage", () => {
    const isCore = (file: string) => ["/src/components", "/src/state", "/src/commands", "/src/registry", "/src/lib"].some((folder) => inside(file, folder));
    const offenders = files
      .filter(([file]) => isCore(file))
      .flatMap(([file, source]) =>
        importSpecifiers(source)
          .map((s) => resolve(file, s))
          .filter((target) => inside(target, "/src/stage"))
          .map((target) => `${file} -> ${target}`),
      );
    expect(offenders).toEqual([]);
  });
});
