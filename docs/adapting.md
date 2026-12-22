# Adapting DataBee

DataBee is written so that a coding agent can take it over. Clone the repo, open it in Claude Code (or a
similar tool), and describe what you need:

```text
Port DataBee to Linux (x86_64, GNOME). Keep the features, replace the Keychain with libsecret.
```
```text
Add SQLite support: open .sqlite files from the CLI and the connect screen.
```
```text
Rebrand the app as "ShopLens" under com.example.shoplens and drop the Stage integration.
```
```text
Remove the WordPress presets; I only need the plain SQL client.
```

`CLAUDE.md` is loaded automatically. It points the agent to the rules in `.claude/rules/` and to these docs.
The `ship-step` skill (`.claude/skills/ship-step/`) runs after every step: it cleans up the code, runs
tests, lint, a build and a launch, then commits. Code cleanup is the `burrow` plugin's
`burrow:clean-up-code` skill, and it runs before every commit. Subagents in `.claude/agents/` write the
tests, run the suites (on Haiku) and review changed files, so the main agent's context stays small. This page
lists what such changes touch.

## Family catalog

Last aligned with the catalog: 2026-12-22. The next adoption or upgrade checks each entry of the catalog's
`references/log.md` (the `burrow` plugin's `app-blueprint` skill) after this date and moves the date forward
when its plan is done.

## Identity

The app's name and ids live in a few places. Change them together. The debug build is a second app with its
own identity and data ([ADR 0028](adr/0028-debug-build-is-a-separate-app-with-demo-data.md)):

| What | Release | Debug | Where |
|---|---|---|---|
| Product name, bundle | `DataBee`, `DataBee.app` | `DataBee (Debug)`, `DataBee (Debug).app` | `tauri.conf.json` / `tauri.debug.conf.json` `productName`; `lib.rs` `APP_NAME` |
| Bundle id | `com.philippstracker.databee` | `com.philippstracker.databee.debug` | the configs' `identifier`; `lib.rs` `IDENTIFIER` |
| URL scheme | `databee` | `databee-debug` | the configs' deep-link schemes; `lib.rs` `LINK_SCHEME` |
| Config dir (connections, history, projects, settings, `stage.json`, snapshots) | `~/Library/Application Support/com.philippstracker.databee` | `…/com.philippstracker.databee.debug` | `lib.rs` `config_dir()` |
| Logs | `~/Library/Logs/com.philippstracker.databee` | `…/com.philippstracker.databee.debug` | the bundle id |
| Socket, lock | `databee.sock`, `databee.lock` in the config dir | the same names in the debug config dir | `lib.rs`, `instance.rs` |
| Passwords | Keychain service `databee` | in memory, starting with the demo passwords | `secrets::app_store()` |
| Connections on first launch | none | the Docker fixtures | `test_support::demo_connections` |
| Stage port | 27184 | 27185 | `stage/settings.rs` `STAGE_PORT` |
| Installed links | `~/Applications/DataBee.app`, `~/.local/bin/databee` | none (run by path) | `scripts/install.sh`, `scripts/dev/launch.sh` |
| Dev hooks (`window.databee`, JavaScript over the socket) | no | yes | `dev.rs`, `VITE_DEV_HOOKS` |

| What | Where | Note |
|---|---|---|
| Product name (window title, bundle `DataBee.app`, app menu) | `src-tauri/tauri.conf.json` `productName` and window `title`; `menu.rs`; `index.html`; `Toolbar.tsx`; `stage/mod.rs` `NAME` and `stage/windows.rs` (`Window::Main` title); `mcp/mod.rs` `INSTRUCTIONS`; `productName` in `tauri.debug.conf.json` ("DataBee (Debug)"); `lib.rs` `APP_NAME`; the `DataBee.app` and `DataBee (Debug).app` paths in `scripts/install.sh`, `scripts/stop-app.sh` and `scripts/dev/launch.sh`; the window owner `"DataBee (Debug)"` in `scripts/dev/screenshot.sh`; the certificate name "DataBee Local Signing" and `DATABEE_SIGN_IDENTITY` in `scripts/create-signing-cert.sh` and `scripts/sign-app.sh` | Also in user-facing strings: `mcp/ui.rs` `NOT_RUNNING`, the errors and status lines in `lib.rs`, `instance.rs`, `ipc.rs` and `remote.rs`, `src/lib/address.ts` ("Not a DataBee address"), the intros in `settings/pages.tsx`, the `name` and `appName` in `settings/SystemPages.tsx` and `src/stage/install.tsx`, `src/stage/PresentationsPage.tsx` |
| Bundle identifier `com.philippstracker.databee` | `tauri.conf.json` `identifier`; `lib.rs` `IDENTIFIER`; `scripts/dev/js.sh` (socket path); `tauri.debug.conf.json` (`.debug`); `scripts/install.sh` and `scripts/dev/launch.sh` (`sign-app.sh` arguments) | Also names the config dir and the log dir, per build. Changing it starts with empty settings. |
| Binary and CLI command `databee` | Cargo package `name` in `src-tauri/Cargo.toml`; `cli/args.rs` `name` and `after_help`; `scripts/install.sh`; `scripts/stop-app.sh`; `scripts/dev/launch.sh`; the MCP server name in `mcp/mod.rs` (`get_info`) | The Rust lib is `databee_lib`, also used by `main.rs` and `tests/` |
| Keychain service `"databee"` | `secrets/mod.rs` `app_store` (`Keychain::new`) | Changing it loses saved passwords |
| Socket file `databee.sock`, lock file `databee.lock` | `lib.rs` (the socket), `instance.rs` `LOCK_NAME`, `scripts/dev/js.sh` (the debug socket) | Inside each build's config dir |
| Address scheme `databee://` | `src-tauri/src/address/mod.rs` `SCHEME`; `src/lib/address.ts` `SCHEME`; `src/test/fixtures/addresses.json`; spelled out in `palette/parse.ts` (`Prefix`, `PREFIXES`), `palette/usePaletteItems.ts`, `palette/PaletteList.tsx` `PREFIX_HINTS`, `CommandPalette.tsx`, `settings/ConnectionSlugs.tsx`, `mcp/mod.rs` `INSTRUCTIONS` and tool descriptions, `cli/args.rs` `after_help` | Copied and saved addresses stop parsing when it changes |
| Deep-link URL scheme `databee` (debug: `databee-debug`) | `tauri.conf.json` and `tauri.debug.conf.json` `plugins.deep-link.desktop.schemes` (the bundler writes it into `Info.plist`); `lib.rs` `LINK_SCHEME` | Keep the release scheme equal to the address scheme, or links stop opening. `deep_link.rs` reads a link in the build's scheme as a `databee://` address |
| Env vars `DATABEE_*` | `dev.rs`, `scripts/dev/launch.sh`, `scripts/sign-app.sh` (`DATABEE_SIGN_IDENTITY`), tests | |
| Window events `databee:*`, `window.databee` | `src/commands/index.ts` (`EVENTS`), `src/commands/values.ts` (`EDIT_VALUE_EVENT`), `src/main.tsx`, the dev scripts | Internal only |
| Icons | `src-tauri/icons/` | Regenerate with `bun tauri icon <1024px png>` |
| Author, license | `Cargo.toml`, `package.json`, `LICENSE` | |

## Network

DataBee connects only to the database hosts the user configured and listens only on loopback
([ADR 0033](adr/0033-the-app-talks-only-to-hosts-the-user-configured.md)). There is no HTTP client; `lib.rs` `no_network_crate_is_declared` and
`no_network_crate_resolves_into_the_dependency_tree` (`burrow_core::no_network`) fail when `Cargo.toml` or the
resolved tree gains a crate that opens connections. A new host or listener needs an ADR and a row here.

| Host | Direction | Why | Where |
|---|---|---|---|
| Each connection's host and port (MySQL/MariaDB protocol without TLS; `sqlx` is built without a TLS feature, passwords use `mysql-rsa`) | out | the user's databases | `db/mysql/`, `connection.rs` `ConnectionSpec` |
| `127.0.0.1:27184` (debug `27185`), HTTP | in, loopback only | the Stage presentation API ([stage.md](stage.md)) | `stage/mod.rs` `bind`, `stage/settings.rs` `STAGE_PORT` |
| none: Unix socket `databee.sock` in the config dir | in, local | single instance, CLI and `scripts/dev/js.sh` | `ipc.rs`, `instance.rs` |
| none: stdio | in, local | `databee mcp` | `mcp/` |
| none: stdout | out, local | `databee query`, `databee connections` | `terminal/` |

## Platform-specific code

The code is portable apart from the following. Nothing uses `cfg(target_os)` yet, and there are no direct
Objective-C or NSWindow calls. The macOS behavior comes from dependencies, paths and configuration.

| Piece | Where | Linux | Windows |
|---|---|---|---|
| **Keychain** (Burrow's `Keychain`, on `security-framework`) | `secrets/mod.rs` `app_store`; the crate won't build elsewhere | Implement Burrow's `SecretStore` with the `keyring` crate (Secret Service / libsecret) (see [swap the secret store](#swap-the-secret-store)) | `keyring` (Credential Manager) |
| **Config dir** hard-coded to `~/Library/Application Support/<id>` | `lib.rs` `config_dir()`, `scripts/dev/js.sh` | `dirs::config_dir()` (`~/.config/<id>`). It must resolve before Tauri starts, because the CLI and socket run first | `dirs::config_dir()` (`%APPDATA%\<id>`) |
| **Unix socket** for the single-instance handoff (`std::os::unix`, `tokio::net::UnixListener`, mode 0600) | `ipc.rs` | Works as is. Mind the ~108-byte path limit; `$XDG_RUNTIME_DIR` is a good home | Doesn't compile. Use a named pipe (`tokio::net::windows::named_pipe`) with the same line protocol. Don't switch to `tauri-plugin-single-instance`: it passes argv, and DataBee keeps passwords out of argv on purpose |
| **File permissions** (`PermissionsExt`, `OpenOptionsExt`, `DirBuilderExt`; 0600 files, 0700 dir) | `ipc.rs`, Burrow's `json_file` | Works | Gate with `#[cfg(unix)]` |
| **Window chrome**: `titleBarStyle: Overlay`, `hiddenTitle`, `trafficLightPosition`, `transparent`, `windowEffects: ["sidebar"]`, `macOSPrivateApi` | `tauri.conf.json` (main window); Burrow's `SettingsWindow` (the Settings window, built in Rust through `window/settings.rs`); the Cargo feature `macos-private-api` | Ignored by Tauri. The CSS expects transparent chrome, so give `html`/`.app` an opaque `--window-bg` | `windowEffects: ["mica"]` works; otherwise use an opaque background |
| **Traffic-light space** and drag regions | the left padding of `.toolbar` in `layout.css`, `.settings-titlebar` in `settings.css`; `data-tauri-drag-region` in `Toolbar.tsx`, `ConnectScreen.tsx` and `settings/SettingsWindow.tsx` | Remove the padding. With native decorations, drag regions are optional | Same; or set `decorations: false` and draw your own window controls |
| **Menu**: the app menu with Services, Hide and Show All | `menu.rs` | The menu bar renders inside the window. Drop the app menu and move Settings and Quit into File | Same |
| **Hide on close** ([ADR 0037](adr/0037-closing-the-window-keeps-the-app-running.md)): closing hides the window, the Dock icon shows it again | `window/mod.rs` `hide_instead_of_close`; `RunEvent::Reopen` in `lib.rs` | There is no Dock to bring it back: quit on close, or add a tray icon | Same |
| **Scrollbars**: no scrollbar styling; macOS draws its overlay bars ([ADR 0032](adr/0032-native-overlay-scrollbars.md)) | Burrow's `.scroller` classes; `styles/scroll.test.ts` | WebKitGTK draws permanent bars that take room; style them or accept the room | WebView2 draws permanent bars; same |
| **Shortcuts**: `Mod` is ⌘, labels use ⌃⌥⇧⌘ glyphs and Burrow's `chordOfEvent` reads `metaKey` as `Mod` (`@burrow/ui`); default keys in `bus/catalog.rs` use `Mod` | `src/commands/index.ts`; `metaKey` checks in `grid/gridKeys.ts`, `Sidebar`, `CommandPalette`, `palette/PaletteList.tsx`, `palette/usePeekHeld.ts`, `value/Peek.tsx`, `value/altPeek.ts`, `project/formParts.tsx`, `project/KindStyleForms.tsx`, `structure/forms.ts`, `src/lib/ruleForms.ts`, `src/windows/settings/SettingsApp.tsx` and `src/stage/` (`actions.ts`, `hooks.ts`) | Map `Mod` to Ctrl, and render labels as `Ctrl+Shift+K` | Same |
| **Fonts**: bundled Geist and JetBrains Mono, with `-apple-system` and `Menlo` fallbacks | `fonts.css`, `theme.css` (`--font-*-bundled`) | Works; drop the macOS fallbacks or add `Cantarell` and `DejaVu Sans Mono` | Works; `Segoe UI`, `Cascadia Mono` as fallbacks |
| **Bundle targets**: only `app` | `tauri.conf.json` `bundle.targets`; `package.json` `build:app` (`--bundles app`); the `bundle/macos/…app` paths in `scripts/install.sh` and `scripts/dev/launch.sh` | `deb`, `appimage`, `rpm` | `nsis`, `msi`; `icons/icon.ico` exists but `bundle.icon` doesn't list it; `main.rs` needs the `windows_subsystem` attribute so release builds open no console |
| **Install and dev scripts** (zsh, Swift, CoreGraphics, `screencapture`, `pgrep`, `python3` in `js.sh`; `codesign` with the hardened runtime, `security` and `/usr/bin/openssl` in the signing scripts; BSD `sed -i ''` in `release.sh`) | `scripts/` | Rewrite with `xdotool`/`wmctrl` plus `grim`/`import`, or drop `launch.sh` and use `bun tauri dev` | PowerShell |
| **Wording**: "Keychain", the `~/Library/...` socket example | `error.rs`, `session/open.rs` (password prompt, `auth_error`), `cli.rs` help, `ConnectScreen.tsx`, `Dialogs.tsx` | "keyring" | "Credential Manager" |
| **Stage hook**: the presenter app is macOS-only | `stage/`, `src/stage/` | Remove ([Removing Stage](#removing-stage)) or leave off | Same |
| **Tests**: `navigator.platform = "MacIntel"` | `src/test-setup.ts`; tests that type `{Meta>}` | Make the platform a parameter, or drop it | Same |

A port is done when `bun run test`, `bun run lint` and `bun run tauri build` pass on the target, and the app
can do all of this:
1. connect over TCP and over a socket;
2. save and reuse a password in the OS secret store;
3. hand a second `databee …` launch to the running window;
4. show its menus and shortcuts with the right modifier.

## Common changes

| Goal | Start here |
|---|---|
| Add a database engine (SQLite, Postgres) | [database.md: adding another database engine](database.md#adding-another-database-engine) |
| Add rules for WordPress, a plugin or another application | [presets.md](presets.md); the built-ins are in [Built-in presets](presets.md#built-in-presets) |
| Add a command or shortcut | an entry in `bus/catalog.rs` ([backend.md: command catalog](backend.md#command-catalog-and-bus)), its handler in the page ([frontend.md: commands](frontend.md#commands-shortcuts-palette-menu)) |
| Add a menu item | [backend.md: native menu](backend.md#native-menu) |
| Add a setting | [backend.md: persistence](backend.md#persistence) |
| Add a Tauri command | [backend.md: Tauri commands](backend.md#tauri-commands) |
| Change colors, schemes, accents or row padding | [frontend.md: styling](frontend.md#styling) |
| Remove the Stage hook | [Removing Stage](#removing-stage) |
| Remove the usage log | delete `src-tauri/src/usage.rs` and its calls (`usage::` in `lib.rs`, `bus/`, `window/`, `launch.rs`, `deep_link.rs`, `commands.rs`), `help.showUsageLog`, the Status page's Usage group and `setUsageRecorder` in `modules.ts`; without `manage` every other call is a no-op ([ADR 0058](adr/0058-a-usage-log-from-burrow.md)) |

### Add a driver

`src-tauri/src/db/<engine>/mod.rs` implementing `Database`; an engine field on `Dialect`; a `kind` on
`ConnectionSpec`; one arm in `db::MySqlConnector` (or a connector that picks the engine by `kind`), which is
constructed in `state.rs` (`AppState`) and `reader.rs` (`Reader`). Nothing in `rules/` changes. Details:
[database.md](database.md#adding-another-database-engine).

### Swap the secret store

Add `src-tauri/src/secrets/<impl>.rs` implementing Burrow's `SecretStore` (`get`, `set`, `remove`); `mod` it in
`secrets/mod.rs`; return it from the release `secrets::app_store()` (the app in `lib.rs` and `mcp/mod.rs` `run` both take
their store from it; debug builds keep `MemorySecrets`).

### Removing Stage

Stage is a module on both sides ([stage.md](stage.md)). **Remove Stage**: `git rm -r src-tauri/src/stage src/stage src-tauri/capabilities/stage.json docs/stage.md`; delete `mod stage;` and `.plugin(stage::init(&config_dir))` in `lib.rs`; delete the `.plugin("stage", …)` line and `STAGE_COMMANDS` in `build.rs`; delete the `installStage` import and call in `src/modules.ts` and the `./stage/api` mock in `src/modules.test.tsx`; drop `src/stage/types.gen.ts` from the `lint` script in `package.json`; optionally strip `data-stage*` attributes; run `bun run lint && bun run test`.

### Removing the WordPress presets

WordPress, WooCommerce and Action Scheduler are presets, nothing else: delete `src-tauri/presets/wordpress.toml`,
`woocommerce.toml` and `action-scheduler.toml` and their lines in `rules::catalog::BUILT_IN`; replace the
`wp_*` examples in `QueryEditor.tsx` `EXAMPLE_QUERY` and `cli.rs` `after_help`. The rules engine,
the readout, documents and the palette have no WordPress code, so nothing else changes. Optionally delete the
`wp_*` databases of `dev/fixture.sql` and the tests that read them (the preset tests listed in
[presets.md](presets.md#built-in-presets)), then run `bun run lint && bun run test`.

## Conventions to keep

- **Rust owns the logic.** The frontend doesn't build SQL.
- **IPC only in `api.ts` files.** Only the core's `src/api/index.ts` and a module's `src/<module>/api.ts` call Tauri.
- **Typed errors** cross the boundary as `{kind, message, code}`.
- **No secrets in files, logs or the webview.**
- **No silent writes.** Every write is planned, previewed, applied in a transaction, and undoable where
  possible.
- **Tests with every change**, through public interfaces ([`.claude/rules/testing.md`](../.claude/rules/testing.md)).
- **Small commits**, each one revertible ([`.claude/rules/commits.md`](../.claude/rules/commits.md)).
- **Docs by file and symbol**, never by line number; one ADR per decision, updated when it changes.
