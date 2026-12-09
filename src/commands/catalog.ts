import type { PageCommand } from "@burrow/ui";
import { api, type CommandInfo } from "../api";
import catalogJson from "./catalog.gen.json";

/** Every command's id, title, scope and keys, written from Rust's catalog (`bus/catalog.rs`) by `bun run types`. */
export const CATALOG = catalogJson as CommandInfo[];

/** What the page adds to a page command of the catalog. */
export type Handler = Pick<PageCommand, "id" | "when" | "run">;

const BY_ID = new Map(CATALOG.map((info) => [info.id, info]));

/** The native menu item a command runs from (`MENU_ITEMS` in `menu.rs`): its own, the one it shares, or none. */
export function menuItemOf(id: string): string | undefined {
  const info = BY_ID.get(id);
  return info?.menuLabel ? id : (info?.menuShares ?? undefined);
}

/**
 * The catalog's commands, each run by its page handler or, for commands that run in Rust, through `runCommand`.
 * Throws on a handler the catalog lacks and on a page command without a handler.
 */
export function catalogCommands(handlers: Handler[]): PageCommand[] {
  const byId = new Map(handlers.map((handler) => [handler.id, handler]));
  for (const id of byId.keys()) {
    if (!CATALOG.some((info) => info.id === id)) throw new Error(`Command "${id}" is missing from the catalog (bus/catalog.rs)`);
  }
  return CATALOG.map((info) => {
    const handler = byId.get(info.id);
    if (info.runs === "page" && !handler) throw new Error(`Page command "${info.id}" has no handler`);
    if (info.runs === "rust" && handler) throw new Error(`Command "${info.id}" runs in Rust; remove its page handler`);
    return {
      id: info.id,
      title: info.title,
      scope: info.scope,
      defaultBinding: info.defaultBinding ?? undefined,
      fallbackFor: info.fallbackFor ?? undefined,
      skipInText: info.skipInText ? true : undefined,
      when: handler?.when,
      run: handler?.run ?? (() => api.runCommand(info.id)),
    };
  });
}
