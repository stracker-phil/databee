import { defineConfig } from "vite";
import { configDefaults } from "vitest/config";
import react from "@vitejs/plugin-react";
import process from "node:process";

const host = process.env.TAURI_DEV_HOST;

export default defineConfig(() => ({
  plugins: [react()],
  // The main window and the Settings window are separate pages.
  build: { rollupOptions: { input: { main: "index.html", settings: "src/windows/settings/index.html" } } },
  // Keep Rust errors visible; Tauri expects the fixed port.
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test-setup.ts"],
    globals: false,
    // React's production build has no `act`; a shell exporting NODE_ENV=production would load it.
    env: { NODE_ENV: "test" },
    // Agent worktrees under .claude/ hold their own copies of the tests.
    exclude: [...configDefaults.exclude, ".claude/**"],
    // @burrow/ui ships TypeScript source: Vitest transforms it instead of loading it as Node code.
    server: { deps: { inline: ["@burrow/ui"] } },
    // The heavy view and drag tests render whole views; under a full parallel run they need more time and fewer peers.
    testTimeout: 10_000,
    maxWorkers: "50%",
  },
}));
