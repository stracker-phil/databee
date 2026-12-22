import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach } from "vitest";
import { cleanup } from "@testing-library/react";
import { installDomStubs, resetWindowState } from "@burrow/ui/testing";

// @burrow/ui keeps the open menu, toasts, questions, overlays and commands as its own window state.
afterEach(() => {
  resetWindowState();
  // The look a window remembered for the next one's first paint.
  localStorage.clear();
});

// The ⌥ peek (components/value/altPeek.ts) keeps module state across tests: release ⌥ and forget the hovered element.
afterEach(() => {
  cleanup();
  window.dispatchEvent(new Event("blur"));
  document.body.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
});

// The core install (scopes and settings pages). Stage is not installed here; its tests call `installStage()`.
// Imported lazily so a test file's `vi.mock("../api")` is already in place when the store loads.
beforeEach(async () => {
  const { registerCoreScopes } = await import("./commands");
  const { registerCoreSettingsPages } = await import("./components/settings/pages");
  registerCoreScopes();
  registerCoreSettingsPages();
});

// jsdom lacks these browser APIs, and the app runs on macOS only (CodeMirror maps Mod to ⌘).
installDomStubs();

// CodeMirror measures Ranges, which jsdom does not lay out.
const rect = { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}) };
Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] });
Range.prototype.getBoundingClientRect = () => rect;

// jsdom has no layout; give elements a viewport-like size so virtualized lists render rows.
Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get: () => 800 });
Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => 1200 });
