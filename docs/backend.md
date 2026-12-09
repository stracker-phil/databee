# Backend (Rust core)

This page covers `src-tauri/`, the Rust side of DataBee. The database driver, the presets and rules
layer and the Stage hook each have their own page.

## Startup

`main.rs` calls `databee_lib::run()` (`lib.rs`):

1. **Config dir.** `config_dir()` resolves `~/Library/Application Support/<identifier>` (no home dir: exit 2)
   and `burrow_core::fs::create_private_dir` makes it mode 0700. This happens before Tauri starts, because the CLI and the
   socket need the path first. The CLI reads `default_port` with `Settings::peek`, which never quarantines a
   corrupt file.
2. **CLI.** `cli::parse` returns one of eight outcomes:
   - `Exit`: `--help` or `--version`.
   - `Run { launch, log_level, hidden }`: an `IpcMessage::Launch` with a connection, or `Activate` without one.
     `databee show` and `databee focus` are the same as a bare launch. The main window is declared
     `visible: false` in `tauri.conf.json`, so `--hidden` never flashes it; while an instance runs `--hidden`
     only sends `Status`, so the running app stays as it is.
   - `Mcp`: `databee mcp` serves MCP on stdio through `mcp::run` and exits with its code, before any
     socket handoff, instance lock or Tauri ([below](#mcp-server)).
   - `Query(QueryCommand)`: `databee query` runs read-only SQL in this process through `terminal::run_query`
     and exits with its code, also before any handoff or lock ([below](#sql-from-the-terminal)).
   - `Connections { json }`: `databee connections [--json]` prints the saved connections
     (`terminal::connections`) and exits 0, without asking the app.
   - `Quit`: `databee quit` forwards `IpcMessage::Quit` one-way (the app exits before it could reply) and
     exits 0, or 2 ("DataBee is not running"). The app calls `AppHandle::exit`, so the history is flushed as
     on a menu quit.
   - `Status { json }`: `databee status [--json]` asks the running app (`IpcMessage::Status`, answered in Rust:
     `{"running": true, "windowVisible": …}`) and prints it, or `{"running": false}` when none runs
     (`instance::status`). `scripts/install.sh` uses it to restart a hidden app with `--hidden`.
   - `Remote { message }`: a subcommand (`open`, `command`) for the running app. `instance::ask`
     sends it as a request and exits with its reply. With no instance running, `command` exits 2 ("DataBee
     is not running") and `open` starts the app with the open queued.
   - An error (an unknown command, flag or value, or text that is neither a command nor a `mysql://` URL):
     `run` prints `error: <message>` and the help of the subcommand the argv names (`cli::help_for`, else the
     top-level help) to stderr and exits 2. The app never starts for it.
3. **Single-instance handoff.** `instance::forward_or_lock` (`instance.rs`, over Burrow's
   `instance::forward_or_lock`) sends the message to a running instance (see
   [below](#cli-and-single-instance-handoff)). Only when no instance listens does startup continue, holding
   the instance lock (`InstanceLock`), which `run` passes to `start_app` to bind the socket. Each build has its own socket and
   lock, in its own config dir ([ADR 0028](adr/0028-debug-build-is-a-separate-app-with-demo-data.md)). The handoff is custom (no `tauri-plugin-single-instance`).
4. **Log level.** The effective level (the `--log-level` override, else the stored `log_level`) is computed
   here, so logging never starts at `Trace`.
5. **`start_app`** builds Tauri:
   - plugins: `burrow_tauri::log::private_log_dir` (makes the log folder, which follows the bundle id, and the
     log file private before anything writes them), log (`log_plugin`: Burrow's `log_builder`, stdout plus a
     file rotated at 5 MiB with three numbered older files; `sqlx` is capped at Warn so SQL text stays out of
     the log), `burrow_tauri::log::init_logging` (sets the effective level right after the log plugin's
     setup, which sets `Trace` because its dispatch level caps every later change), `open_state`
     (`burrow_tauri::log::after_logging`: opens every JSON store with `AppState::open` once logging is up, so a
     file moved aside is logged; installs the secret store, `secrets::app_store()`: the Keychain, in debug
     builds an in-memory store with the demo passwords, and the first launch adds the demo connections,
     `seed_demo`; keeps the `--log-level` override in `AppState::log_override`; then `manage`s the state, so
     every later plugin and the setup can use it), opener, dialog,
     deep-link, the navigation guard (`burrow_tauri::navigation::guard`, [below](#content-security-policy)) and
     Stage (`stage::init`, [Plugins](#plugins));
   - `on_menu_event` → `bus::run_from_menu` ([Command catalog and bus](#command-catalog-and-bus));
   - `on_window_event`: `CloseRequested` hides the window instead ([Windows and quitting](#windows-and-quitting));
   - the run loop: `ExitRequested` without an exit code is prevented, `Reopen` brings the window back, `Exit`
     flushes the history.

   Then `setup` runs:
   - It builds the native menu from the keybindings store.
   - It queues the initial launch request. The page pulls it later.
   - It starts the history writer (`HistoryStore::start_writer`, [Persistence](#persistence)). It and the
     health loops run under `supervise::supervise`, which starts a loop again a second after it panicked
     (DataBee's own: Burrow v0.8.0 has no `task::supervise` yet);
     socket and Stage connections need no supervisor, as each runs in a task of its own.
   - It calls `commands::apply_settings(app, None, &settings)`: window theme
     (`window::apply_window_theme`) and log level.
   - In debug builds `dev::apply_window_frame` applies `DATABEE_WINDOW_FRAME` (`dev.rs`, over
     `burrow_tauri::dev::{window_frame, place}` with the prefix `DATABEE`; see [testing](testing.md#driving-the-app)).
   - Without `--hidden` it shows the main window (`window::show_main`; with `DATABEE_BACKGROUND=1` it shows
     it without focus).
   - `start_ipc` serves the IPC socket in a task; every message goes to `launch::on_ipc_message`. `start_app`
     binds it (`ipc::bind`, which needs the `InstanceLock`) before the app is built, so a client connecting
     meanwhile waits instead of finding no instance. A bind error is logged here and the app runs without
     single-instance handoff.
   - `deep_link::listen` handles `databee://` links ([below](#deep-links)).
   - `health::watch::start` starts the connection health tasks ([below](#connection-health)).

   `start_app` also manages `remote::Bridge`, the pending requests only the page can answer
   ([below](#requests-the-page-answers)).

### Settings side effects

`update_settings` and startup both call `commands::apply_settings(app, previous, saved)`. The decision is the
pure `settings_effects(previous, saved, log_override)`: without `previous` everything applies; otherwise only
what changed (theme, log level). A CLI `--log-level` wins for the app's lifetime, so a settings change never
resets it. Stage keeps its own settings and applies them itself ([stage.md](stage.md)). After a settings or
keybindings change, `window::announce_settings` emits `settings_changed` to every window, so the main window
and Settings both reload them.

The main window is declared in `tauri.conf.json`: label `main`, overlay title bar, transparent background
with the `sidebar` vibrancy effect. The Settings window (label `settings`) is built in Rust on first use
(`window/settings.rs` over `burrow_tauri::settings_window::SettingsWindow`: `src/windows/settings/index.html?page=…`, created hidden,
overlay title bar, [ADR 0042](adr/0042-settings-is-a-searchable-window-one-key-per-command.md)); `settings::open` shows it at a
page (emitting `open_settings` to an open window) and `settings::hide` hides it and brings `main` forward.
Both tell the main page `settings_shown` (`true` or `false`), for the Stage hook. `capabilities/default.json`
and `capabilities/stage.json` grant both windows their permissions.

## AppState

`state.rs`. Tauri manages it, and every command receives it as `State<'_, AppState>`. Each store has its own
mutex inside. Panics unwind ([ADR 0047](adr/0047-panics-unwind-and-background-loops-restart.md)), so a panic while a guard is held poisons a
`std::sync` lock: code takes these locks with `burrow_core::lock::MutexExt::lock_unpoisoned` and
`burrow_core::lock::RwLockExt::{read_unpoisoned, write_unpoisoned}` instead of `unwrap()`, and keeps working with the data.
`AppState` holds no module data: per-session data of a module lives in `Session.ext`
([ADR 0013](adr/0013-session-extensions.md)). `AppState::rules()` bundles the preset catalog and the projects
store as the `RuleSources` the rules lens reads; `AppState::rename_connection` renames a connection's slug across
the stores and open sessions.

| Field | Type | Holds |
|---|---|---|
| `settings` | `SettingsStore` | `settings.json` |
| `keybindings` | `KeybindingsStore` | `keybindings.json`; also feeds the menu |
| `recents` | `RecentsStore` | `connections.json` (last 20 plain connections; see the file table) |
| `history` | `HistoryStore` | `history.json` (last 500 queries, written behind) |
| `ui_state` | `UiStateStore` | `ui_state.json` (column widths, pane sizes, sidebar hidden, collapsed object groups per connection) |
| `presets` | `PresetCatalog` | built-in and user presets, reread when `presets/*.toml` change ([presets.md](presets.md)) |
| `projects` | `ProjectsStore` | `projects.json` (rules per connection slug and database, [presets.md](presets.md#projects)) |
| `recent_objects` | `RecentObjectsStore` | `recent_objects.json` (rows opened per project, for the readout) |
| `snapshots` | `SnapshotStore` | `snapshots/v2/` (snapshots of rows and saved queries, see [Watches and snapshots](#watches-and-snapshots)) |
| `launches` | `LaunchQueue` | pending launch events and one-shot passwords by request id |
| `secrets` | `Arc<dyn SecretStore>` | shared into blocking tasks (the Keychain may block on a dialog); `secrets::app_store()`: `Keychain` in release builds, `MemorySecrets` with the demo passwords in debug builds; tests pass a `MemorySecrets` |
| `sessions` | `Sessions` | open database sessions (`RwLock<HashMap<id, Arc<Session>>>`) and the `broadcast` channel of their health changes (`health_events`) |
| `connector` | `Arc<dyn db::Connector>` | opens database connections for `session::open`; `MySqlConnector` in the app, tests replace it |
| `config_dir` | `PathBuf` | handed to the plugins in `start_app` |
| `log_override` | `Option<LogLevel>` | the CLI `--log-level`; wins over the stored level (`settings_effects`) |

Plugins manage their own state (`stage::Stage`, see [stage.md](stage.md)).

### Plugins

Optional features are inline Tauri plugins ([ADR 0010](adr/0010-inline-tauri-plugins.md)), installed with one
`.plugin(<module>::init(&config_dir))` line in `start_app`, after `.manage(state)` so their setup may read
`AppState` (the core never reads theirs). A plugin brings its own commands (`tauri::plugin::Builder::
invoke_handler`; the page calls `invoke("plugin:<name>|<command>")`), managed state, settings file
(`<config>/<name>.json`, [ADR 0016](adr/0016-module-settings-files.md)) and
`capabilities/<name>.json`. `build.rs` declares each plugin with `tauri_build::InlinedPlugin` and its command
list (`DefaultPermissionRule::AllowAllCommands` gives it a `<name>:default` permission), and a unit test in
the plugin checks that list against its handler (`crate::test_support::build_rs_commands`).

| Plugin | Installed by | State | Commands |
|---|---|---|---|
| `stage` | `stage::init` | `Stage` | `stage::commands::COMMANDS` ([stage.md](stage.md)) |

## Tauri commands

The core's commands are registered in one `generate_handler!` in `lib.rs`; a plugin registers its own (see
[Plugins](#plugins)). Arguments are camelCase on the JS side. The TypeScript wrappers in `src/api/index.ts`
use the same names in camelCase.

| Module | Commands |
|---|---|
| `commands.rs` | `get_settings`, `update_settings` (sanitizes, applies theme and log level, emits `settings_changed`), `get_keybindings`, `set_keybindings` (refreshes the menu, emits `settings_changed`), `pause_menu_keys(recording)` and `check_shortcut(command, binding)` (in `menu.rs`, see [Native menu](#native-menu)), `open_settings(page)` and `hide_settings` (the Settings window, see [Settings side effects](#settings-side-effects)), `get_ui_state`, `set_ui_state`, `open_log_folder`, `open_url` (http/https only, no credentials in the URL), `choose_save_path(fileName, extension)` (the native save panel through `tauri-plugin-dialog`'s Rust API; the chosen path or `null`; the path is kept in `AppState.save_paths`, `save_paths.rs` `ChosenSavePaths`, and a command that writes a file spends it, so the page can only write where the user just chose), `take_launch_events`, `log_frontend_error` (truncated to 4 KiB, line breaks escaped), `list_recents`, `remove_recent` (`AppState::remove_connection`: removes the saved connection, which fails the call, then its UI state, projects, recent objects and snapshots, where a failure is logged), `connection_footprint(identity)` (`ConnectionFootprint { projects, snapshots, recentObjects }`: what `remove_recent` deletes, for the confirmation), `take_lost_recents` (the backup's file name, once, when `connections.json` was moved aside at startup; the page toasts it), `rename_connection_slug` (`AppState::rename_connection`: validates and stores the slug in the saved connections, which fails the rename; renames the slug of open sessions of that connection; then moves its projects, recent objects and snapshots, where a failure is logged and leaves that store under the old slug), `list_history`, `clear_history` |
| `diagnostics.rs` | `app_status`: `AppStatus { groups, version, dataFolder, logFolder, logLevel, logLevelFromCli }` for Settings → Status; `groups` (the build, the open connections with their health) are `burrow_core::status::StatusGroup`s. Its TypeScript twin in `src/api/types.ts` is written by hand, as ts-rs can't export Burrow's `StatusGroup` |
| `bus/mod.rs` | `run_command(id)`: runs a Rust command of the catalog for the page (a key or the palette; see [Command catalog and bus](#command-catalog-and-bus)) |
| `remote.rs` | `remote_reply(id, result, error)` (the page's answer to a `remote` event, see [Requests the page answers](#requests-the-page-answers)) |
| `db_commands.rs` | `connect` and `disconnect` (thin wrappers over `session::open` / `session::close`), `list_databases`, `list_tables`, `describe_table`, `refresh_schema` (see [Schema cache](database.md#schema-cache)), `completion_schema`, `use_database`, `execute`, `cancel_query`, `browse_table`, `table_select_sql(sessionId, database, table)` (the quoted `SELECT *` with the new-query limit that "New query" on a table starts with), `resolve_address` (see [Addresses](#addresses)), `table_references` (declared and inferred references from and to a table, see [database.md](database.md#references-and-kinds)), `fetch_cell` (the full text of a `longText` cell, see [database.md](database.md#cell-decoding)), `value_condition(sessionId, database, provenance, raw)` (a value as a SQL condition, `value::value_condition`; see [database.md](database.md#value-conditions)), `narrow_refusal(sql)` and `narrow_query(sessionId, sql, column, value)` (one more `column = value` on a plain single-table `SELECT`, `db::narrow`; see [database.md](database.md#narrowing-a-query)), and the write pipeline `plan_change`, `discard_change`, `apply_changes(ids)`, `undo_batch` (see [database.md](database.md#editing-rows)) |
| `health/commands.rs` | `reconnect_session(sessionId)`: Retry; reconnects a `down` session with the password it holds and returns its `Health` (an `ok` or reconnecting session is left alone; see [Connection health](#connection-health)) |
| `decode/commands.rs` | `decode_value`, `edit_serialized` (see [decode.md](decode.md)) |
| `saved/commands.rs` | `saved_queries(sessionId, database)` (the project's saved queries, the global ones and the applied presets' `[[pinned]]` queries as `SavedEntry { id, title, sql, pin, origin, readOnly }`, `{p}`/`{np}` replaced; `origin` is a `SavedOrigin`: `project`, `global` or `preset { preset }`; the routing between project and global lives in `saved/mod.rs`: `add_to_project`, `update`, `remove`), `save_query(sessionId, database, title, sql, pin)` (a new project query with a fresh id), `update_saved_query(sessionId, database, query)` (replaces the project or global query with that id; preset queries are refused), `remove_saved_query(sessionId, database, id)`, `copy_preset_query_to_project(sessionId, database, preset, id)` (the preset query, prefixes replaced, as a new project query); see [presets.md](presets.md#pinned-queries) |
| `table_check.rs` | `table_check(sessionId, request)`: one checksum per shown row of a table tab, by primary key (`TableCheckRequest { database, table, columns, keys }` → `TableCheck { hashes }`, `null` for a key no row has any more); `table_check_rows(sessionId, request)`: those rows as stored now (`TableCheckRowsRequest { database, table, columns, resultId, rows: [ShownRow { row, key, cells }] }` → `CheckedRow { row, hash, cells, changed }`, `changed` the columns whose value differs from the shown cell). One statement each, on the metadata pool, with the query timeout but at most 3 s; see [database.md](database.md#live-check-of-table-tabs) |
| `value_counts.rs` | `value_counts(sessionId, database, table, column, equals, limit)`: the most frequent values of one column among the rows a structured filter selects, as `ValueCount { value, count }` (the value with the column's kind, no provenance); `limit` is capped at `MAX_LIMIT` (500); runs with the query timeout, at most 5 s |
| `readout/commands.rs` | `readout(sessionId, database)`: the home page of a database (status line, anomalies, recently created rows, watched values, pinned queries, recent objects; each part with its own timeout and error, see [presets.md](presets.md#the-readout)); `remember_object(sessionId, address)`: a row address becomes the newest of the project's recent objects (at most 20); `readout_watch(sessionId, database, source, path)` (watches a cell or a node of its decoded value; returns the `WatchedValue`), `readout_unwatch(sessionId, database, id)`, `readout_watch_label(sessionId, database, id, label)` ([presets.md](presets.md#watched-values)) |
| `search/commands.rs` | `palette_search(sessionId, database, query)`: the palette's row hits for `#id`, `@name`, `=value` or free text (see [Palette search](architecture.md#palette-search)) |
| `document/commands.rs` | `document`, `peek`, `table_actions`, `preview_action`, `queue_action_preview` ([Documents](architecture.md#documents)); `watch_start(sessionId, address)` (a watch id), `watch_poll(sessionId, id)` (`WatchPoll { delta, document }`, the document only when something changed), `watch_stop(sessionId, id)`, `compare(sessionId, address)` (`Comparison { left, right, delta }` of a row address with `?compare=`), `snapshot_take(sessionId, address, label)`, `snapshot_list(sessionId, database, address?)`, `snapshot_diff(sessionId, id)` (`SnapshotDiff { snapshot, delta, document }`), `snapshot_delete(id)`; see [Watches and snapshots](#watches-and-snapshots) |
| `rules/commands.rs` | `presets_list` (every known preset with its source and, for a file that does not load, the error; see [presets.md](presets.md)), `project_update` (applies one `ProjectChange` after checking it against the schema cache, returns the project), `project_accents` (every stored database accent by `<slug>/<database>`, from the projects file only), `project_set_accent(sessionId, database, accent)` (stores or, with `null`, clears the database's accent; returns the stored one; see [presets.md](presets.md#projects)), `project_export` (the project as preset TOML), `project_export_to(sessionId, database, path)` (writes it to a path `choose_save_path` returned, once, through `burrow_core::fs::write_atomic_keeping_mode` (a new file 0644, a replaced one keeps its mode); any other path is refused); see [presets.md](presets.md#projects); `project_rules`, `rule_draft(sessionId, database, provenance)` and `coverage_preview(sessionId, database, reference, replacing)` for the Project page ([presets.md](presets.md#the-project-page)); `table_rules(sessionId, database, table)` (a `TableProfile`, `rules/profile.rs`: per column its kinds, references and value styles, then the table's meta-key rules, incoming references, entities and actions; for the [Structure view](presets.md#the-structure-view)); `rules_info` (prefixes, applied presets, entities); `reference_coverage(sessionId, database, reference)` (counts for a `ResolvedReference` as `table_references` returned it: total, resolved, NULL or `0`, a sample of unresolved values, `timedOut`; read-only, bounded by the query timeout; see [presets.md](presets.md#coverage)) |

`session::open` is the connect service: it peeks the launch password, resolves the password
(`resolve_password`, in `spawn_blocking` because the Keychain may block on a dialog), opens the connection through
`AppState::connector` (a `db::Connector`: `MySqlConnector` in the app, a fake handing out `FakeDatabase`s in tests), maps a
rejected login through the pure `auth_error`, saves a typed password to the Keychain when asked, touches
recents (which returns the connection's slug) and registers the session with that slug. `SessionInfo::new` is
pure and carries `identity`, `account` (the Keychain account that also scopes history), `displayName` and
`slug`, so the page never derives them. `open` resolves the slug once (the one `touch` returns, else
`default_slug`) and passes it to `Session::new`; `Sessions::rename_slug` renames open sessions in place. `session::close`
removes the session and calls `Database::close`, which interrupts a running query and closes the editor
connection and the pool. `db_commands::run_query` holds `execute`'s logic (confirmation gate before the
session lookup, history entry for failed queries too). `execute(…, fromOutside)` first asks
`confirm_writes_from_outside`: a run another process asked for returns `confirmation_required` unless the SQL
passes `is_read_only`. `execute` and `browse_table` run through `Session::execute`
and `Session::browse`, which hand every result set to the session's `CellCache` (`Session.cells`); it numbers
the set and keeps the full text of its `longText` cells.

**Adding a command:**
1. Write a `#[tauri::command]` function that returns `AppResult<T>`. `T` must be `Serialize` with
   `#[serde(rename_all = "camelCase")]` (except rule types, which keep the preset TOML keys; see
   [presets.md](presets.md#format)).
2. Register it in `lib.rs`.
3. Derive `ts_rs::TS` with `#[ts(export, export_to = "src/api/types.gen.ts")]` on every argument and result
   type (and the types they contain), run `bun run types` and commit the regenerated file. 64-bit integers
   map to `number` (`TS_RS_LARGE_INT` in `.cargo/config.toml`). Then add a wrapper to `api` in
   `src/api/index.ts`. A module's types export to its own folder (Stage: `src/stage/types.gen.ts`, wrapped in
   `src/stage/api.ts`); add a new generated file to the `git diff` in the `lint` script.
4. Add a default to `src/test/apiMock.ts` (an event: its payload in `ApiEvents`). TypeScript requires it, because `mockApi` is typed as `typeof api`.

## Events to the page

| Event | Payload | Emitted when |
|---|---|---|
| `launch` | none | a second process handed over a request; the page then calls `take_launch_events` |
| `page_command` | command id, e.g. `"tabs.new"` | a native menu item of a page command was clicked (to `main` only; `bus::run_from_menu`) |
| `remote` | `RemoteEvent {id, request}` | another process asks the page (open, command, current); answered with `remote_reply` |
| `stage:collect`, `stage:act`, `stage:info` | `{ request, … }` | a Stage request needs the page ([stage.md](stage.md)) |
| `session_health` | `HealthEvent {sessionId, health}` | a session went `down`, is `reconnecting` or is `ok` again ([Connection health](#connection-health)) |
| `settings_changed` | none | settings or keybindings were saved (or zoomed); every window reloads them (`window::announce_settings`) |
| `open_settings` | page or section id | Settings, already open, is asked to show that page (to `settings` only) |
| `settings_shown` | `true` / `false` | Settings was shown or hidden (to `main` only; the Stage hook reports it) |

A `LaunchEvent` is `{type:"connect", requestId, spec, hasPassword, savePassword}`, `{type:"error", message}` or
`{type:"open", address, connection}` (a `databee open` that started the app; the page opens it after the
connects, through `openFromOutside` in `src/state/outside.ts`).
`launch.rs` defines the event name (`LAUNCH_EVENT`). A password from the CLI stays in Rust. The page calls
`connect` with the `requestId`, and Rust looks the password up.

## CLI and single-instance handoff

`cli/` (clap derive): `mod.rs` has `parse` (argv to a `CliOutcome`) and `help_for`; `args.rs` the clap
definitions (`Args`, `CliCommand`); `launch.rs` the connection request (`Launch`, `build_launch`: URL, flags,
password sources and defaults); `connection_url.rs` the URL (`parse_url`); `subcommand.rs` the outcome of
each subcommand (`subcommand_outcome`).

- **URL:** `mysql://` or `mariadb://user[:pw]@host[:port][/db][?socket=path]`, percent-decoded.
- **Flags:** `-H/--host`, `-P/--port`, `-S/--socket`, `-u/--user`, `-d/--database`, and `-n/--name` for the UI
  label. Flags override the parts of the URL.
- **Password sources:** `--password`, `--password-stdin` or `--password-env VAR`. The three are mutually
  exclusive and win over a password in the URL. `--save-password` stores it in the Keychain after a successful
  connect.
- **Logging:** `--log-level` overrides the setting.
- **Defaults:** host `127.0.0.1`, user `root`, port from `settings.defaultPort`.
- **Activate only:** without any connection argument (URL, host, port, socket, user, database, name or a
  password flag), the process only activates the running window.
- **URL details:** IPv6 hosts lose their brackets; the path names at most one database; an empty `?socket=`
  counts as none. `--password-stdin` on empty stdin is an error.
- **Argv caveat:** a forwarded launch keeps its password out of the running app's argv, but the process that
  becomes the app keeps its own argv, so a password in its URL shows in `ps` for the whole session.
- **Subcommands** (`args_conflicts_with_subcommands`, so `databee <url>` keeps working and no connection flag
  mixes with a subcommand):
  - `databee open <address>`: checked with `Address::parse`, sent as `IpcMessage::Open`;
  - `databee open <entity> <id> [-c/--connection <slug>]`: sent as the shorthand `<entity> <id>`, which the
    page resolves in that connection's session (default: the active one) through `document`;
  - `--background` on `open`: no focus change; otherwise the window comes to the front;
  - `databee mcp`: the MCP server on stdio ([below](#mcp-server));
  - `databee query [SQL] [-c slug] [-d database] [-l limit] [-f table|tsv|json]` and `databee connections
    [--json]`: read-only SQL on stdout ([below](#sql-from-the-terminal)); the SQL comes from stdin when the
    argument is left out or `-`, and empty SQL is a usage error;
  - `databee command <command-id>`: runs a command of the catalog (`bus::run`): a Rust command runs in Rust,
    also with the window hidden; a page command goes to the page (`runMenuCommand`, so it runs only in its
    active scope, and an open dialog or the palette blocks it). Unknown ids fail before anything is sent;
    unavailable commands fail;
  - `databee commands [--json]`: lists the catalog (id, title, default key; `--json` is
    `src/commands/catalog.gen.json`), without asking the app;
  - `databee show` / `databee focus`: show the window and bring DataBee to the front, starting it if needed
    (a bare launch);
  - `databee status [--json]`: whether the app runs and its window shows ([Startup](#startup));
  - `databee quit`: quits the running app (`IpcMessage::Quit`); `scripts/stop-app.sh` uses it.
  Errors print to stderr with exit 1; a result other than `null` prints to stdout.

`ipc.rs`, over `burrow_core::ipc` (the socket, the line protocol, connection limits and stale sockets are
Burrow's; DataBee keeps `IpcMessage`, its handler and its wording):

- **Socket:** a Unix domain socket at `<config dir>/databee.sock`, with mode 0600 in a 0700 dir. `serve`
  (over `burrow_core::ipc::serve`) drops peers with another uid.
- **Protocol:** one line of JSON per connection (at most 64 KiB, within 5 s), in one of two forms:
  - one-way (a bare `IpcMessage`): answered with `ok\n` before it is handled. `burrow_core::ipc::try_forward`
    (through `instance::forward` and `instance::forward_or_lock`) sends `launch`,
    `error`, `activate` and `quit` this way, so old and new processes understand each other; `scripts/dev/js.sh`
    sends `eval` this way.
  - request (`{id, message}`, sent by `ipc::request`): answered once handled with one
    `{id, ok, result, error}` line; the error is a plain string. `ipc::request` returns the `HandlerResult`
    the CLI and `databee mcp` act on. A reply that is not JSON or has another id is an error ("may be older
    than this command", told apart by Burrow's `is_unusable_reply`).
  - Both client forms wait 5 s (`ipc::TIMEOUT`) for the answer line.

  A line that is no message this build knows is answered with an error reply ("did not understand the
  request"; `FnHandler::malformed`) and reaches no handler. Oversized or incomplete lines get no answer.
- **`burrow_core::ipc::Forward` outcomes** of `try_forward`, and what `run` does with them:
  - `Delivered`: exit 0;
  - `NoInstance` (socket missing or refused): start the app;
  - `Rejected` (no `ok`) or an error such as a timeout: print it and exit 2, so a hung instance never
    leads to a second one.
- **Instance lock:** before starting, `run` takes an exclusive lock (`burrow_core::instance::forward_or_lock`) on
  `<config dir>/databee.lock` and holds it for the process lifetime. A launch that finds it held tries to
  forward again for up to 5 s while the holder starts up. When the lock can't be taken at all (an I/O error), the launch prints it and exits 2
  instead of starting without it.
- **Messages** (`IpcMessage`, tagged by `type`):
  - `launch {spec, password, savePassword}`
  - `error {message}`
  - `activate`
  - `open {address, connection, focus}`: `address` is an address or an entity shorthand (`order 4711`);
    `connection` (a slug) picks the session of a shorthand
  - `command {id}`
  - `current`: replies with the active tab's address, or `null`
  - `status`: replies with `{"running": true, "windowVisible": …}`
  - `quit`
  - `eval {js}`: compiled into debug builds only, used by `scripts/dev/js.sh`.
- **Handling** (`launch::on_ipc_message`, async, returns the reply's result): `eval` runs in the window;
  everything else is logged by type (`IpcMessage::kind`, never the contents). `quit` calls
  `AppHandle::exit(0)`; `status` is answered in Rust (`window::main_visible`). `command` goes to `bus::run`
  (a Rust command runs there, a page command goes to the page). `open` and `current` go to the page through
  `remote::Bridge` (`open` with `focus` first brings the window to the front). The rest goes through
  `launch::queue_launches`: `LaunchQueue::push`, `launch` when it queued an event, then
  `window::bring_to_front` shows, unminimizes and focuses the window (not with `DATABEE_BACKGROUND=1`).
- The launch `password` is a `Secret`: plain string on the wire (`ipc.rs` `serialize_password`, a wrapper
  because Burrow's `serialize_exposed` takes no `Option`), redacted in
  `IpcMessage`'s derived `Debug`. A malformed message is logged by serde's error category and its length only
  (its text can quote the input); a failed one-way message's error through `burrow_core::log_text::sanitize_log_text`.
- **Connections:** at most 32 at once (`burrow_core::ipc::MAX_CONNECTIONS`); more are closed unread.
- **Stale sockets:** `bind` (`burrow_core::ipc::bind`, re-exported by `ipc.rs`) removes a leftover socket only when connecting to it is refused and the file is a
  socket; it refuses to bind while a listener is alive.

### Deep links

`tauri-plugin-deep-link` registers the build's scheme (`LINK_SCHEME` in `lib.rs`: `databee`, in debug builds
`databee-debug`; `plugins.deep-link.desktop.schemes` in `tauri.conf.json` and `tauri.debug.conf.json`, checked
by tests in `lib.rs`; the bundler writes it into the app's `Info.plist`). macOS delivers a link to the running
app, or starts the app and then delivers it, as `RunEvent::Opened`; the plugin re-emits it, and
`deep_link::listen` takes it (`on_open_url`, and `get_current` for the link that started the app).
`link_address` turns a link in the build's scheme into the `databee://` address the app uses inside. No
capability is needed, because the page never calls the plugin's commands.

`deep_link::link_messages(url, is_open, saved_spec)` decides what a link takes, and `open` queues the result
with `launch::queue_launches`. The queue is used instead of `remote::Bridge`, so a link that started the app
waits until the page has loaded:

- not an address: an `error` (a toast);
- an open session has the slug (`Sessions::has_slug`): `open {address, focus: true}`;
- only a saved connection (`RecentsStore`) has it: `launch` with its spec and no password, then `open`. The
  connect takes the Keychain password, else shows the password dialog; `handleLaunchEvents` drops an `open`
  that follows a failed connect;
- neither: an `error`, "No open or saved connection is named …".

Each build has its own scheme, data folder, socket and lock
([ADR 0028](adr/0028-debug-build-is-a-separate-app-with-demo-data.md)), so both can run at once and
`databee://` links always go to the installed release app (`~/Applications/DataBee.app`, `scripts/install.sh`).

### MCP server

`src-tauri/src/mcp/` ([ADR 0025](adr/0025-standalone-mcp-server.md)) is built on `rmcp` (the official SDK;
`server`, `transport-io`, `macros`, `schemars`). `mcp::run` starts its own Tokio runtime and serves
`DataBeeServer` over stdin/stdout. It never builds Tauri, opens a window or takes the instance lock, and it
installs no logger, so stdout carries only JSON-RPC. `cli::parse`'s stdin lock is released before `run`
starts (`lib.rs` binds the outcome first): tokio's stdin would block on it otherwise.

- **Data tools** (`reader.rs` `Reader`, shared with `databee query`) run in the MCP process:
  - Connections come from the saved connections (`RecentsStore`, read on every call), one detached session
    per slug, connected on first use and again when the saved spec changed, with `session::open_detached`.
    That uses the Keychain password and never touches `connections.json` or the history.
  - Rules: the preset catalog loads at start; `ProjectsStore` and the settings are read on every call, so
    project edits in the app apply without a restart.
  - The files belong to the running app: the stores open with `open_read_only` (`JsonFile::read_only`) and
    the settings with `Settings::peek`, so a file this process cannot parse stays where it is and nothing is
    ever saved.
  - Every call starts with `schema::refresh`: the session only reads, so nothing else would tell it about a
    migration or a plugin activation made in between.
  - `connections`; `document(address)` (`document::open`); `rows(address, limit)` (`Session::browse`, a
    row address by its single-column primary key); `query(connection, sql, limit)`, refused unless
    `db::classify::is_read_only` passes, run with the query timeout from the settings and at most `limit`
    rows per result (default 200, at most 1000); `references(connection, database)` (the lens's
    `references_from` of every table); `find(connection, database, query)` (`search::search`, the palette's
    search: SELECTs only, each with the search timeout and section caps); `link(address)` (the canonical
    form, no connection needed).
- **UI tools** (`mcp/ui.rs`): `current`, `open(address, focus = false)` and `command(id)` go to the app with
  `ipc::request`. Without a listener they fail with "DataBee is not running". `command` refuses the catalog's
  `writes` commands (`CommandDef.writes`: running the editor's SQL, applying or undoing changes, deleting or
  duplicating a row, setting NULL), and a saved query opened from outside runs unasked only when it reads
  ([ADR 0049](adr/0049-outside-callers-never-write-on-their-own.md)).
- **Read-only:** no tool writes. Plans, actions and project rules are not reachable.
- **Keychain:** `databee mcp` normally runs the app's own binary (`scripts/install.sh` links
  `DataBee.app/Contents/MacOS/databee`). The Keychain trusts that binary for the items the app saved, so
  there is no prompt. The trust follows the code signature: with an Apple Development certificate (its Team ID,
  [ADR 0029](adr/0029-builds-are-signed-with-an-apple-development-certificate.md)) it survives rebuilds; with
  the local certificate or ad hoc, a new build is a new app to the Keychain. The debug build never asks: it
  keeps its passwords in memory. After such a rebuild or from another binary
  (e.g. `target/debug/databee`), macOS shows its "wants to use your confidential information" dialog once
  per item, as it does for the app. The lookup waits on a blocking thread until it is answered; after "Deny"
  no password is sent, and the tool's error says why the login failed.

### SQL from the terminal

`src-tauri/src/terminal/` ([ADR 0050](adr/0050-the-cli-runs-read-only-sql-on-its-own.md)) runs `databee query`
in the calling process, like `databee mcp`: no Tauri, no window, no instance lock.

- **Target** (`resolve_target`): `--connection` and `--database` when given. Without `--connection` it asks the
  running app for the active tab (`IpcMessage::Current`) and takes the address's connection and database
  (`--database` still wins). No app or no tab is a usage error that names `--connection`.
- **Run:** `Reader::query` with a `QueryRequest`: `is_read_only` before any connection, then
  `use_database` when a database is set, the settings' query timeout, at most `--limit` rows per result
  (`reader::row_cap`: default 200, at most 1000) and values in full (`full_values`, `CellLimit::NONE`).
  Binary cells print their 16-byte hex preview (`0x…`, with the length when cut).
- **Output** (`printout`, `format.rs`): `table` (aligned under a header, then `N rows`; the default when
  stdout is a terminal), `tsv` (a header line, tab-separated rows, `\t` `\n` `\r` `\\` escaped, `NULL` for
  NULL; the default in a pipe) or `json` (an array of row objects per result, one per line; integers as
  numbers, decimals as strings). Each result that returns rows prints; a cut result adds a note on
  stderr. A closed stdout (`| head`) is ignored.
- **Exit codes:** 0 ok; 1 a connection or query error, or a later statement of a script failed (the earlier
  results print first); 2 a usage error.
- `databee connections` lists `Reader::connections` (slug, name, host or socket, port, database; tab-separated,
  or `--json`).

### Requests the page answers

`remote.rs`: `Bridge::ask` registers a fresh id in its `burrow_core::pending::PendingReplies` (a map of request ids to
oneshot senders, also used by the Stage hub), emits `remote` with
`RemoteEvent {id, request: RemoteRequest}` (`open {address, connection}`, `pageCommand {id}`, `current`) and waits
up to 4 s (below the 5 s IPC client timeout) for `remote_reply(id, result, error)`; a set `error` fails the
request, and a late or unknown reply is dropped. On the page, `useBackendEvents` (`src/App.tsx`) hands each
event to `answerRemote` (`src/commands/remote.ts`), which opens through `openFromOutside`, runs commands
through `runMenuCommand` and reads the active tab's address, and always replies.

## Connection health

`src-tauri/src/health/` tells the page when a session's server stops answering (a stopped DDEV or Docker
container) and gets it back without a password prompt. The model, the ping, the error classification and
the retry are in [database.md](database.md#connection-health); the parts here:

- `mod.rs`: `Health` (`ok`, `down { since, error, retryAt }`, `reconnecting { since, error }`; Unix ms),
  `HealthEvent`, `SessionHealth` (the state of one session, `due(now)`: `Check`, `Retry` or `Nothing`),
  `check` and `retry`, `PING_INTERVAL` (10 s), `RETRY_BACKOFF` (10 s, 30 s, 60 s).
- `guard.rs`: `Guarded`, the `Database` every `Session::new` wraps the engine in.
- `watch.rs`: `start(app)` spawns two tasks. One ticks every second and starts, per session in its own task,
  what it is due for (`tend`: a ping of an `ok` session every 10 s, a retry of a `down` one when its backoff
  ran out); while the main window is hidden or minimized (`window::main_shown`) it skips, so a window that
  shows again pings every overdue session once. The other forwards every `HealthEvent` from `Sessions::health_events` to the page as
  `session_health`; when it lags behind the channel, it sends every session's current state instead.
- `commands.rs`: `reconnect_session`.

Passwords: `MySqlConnectOptions` (the pool's, the editor connection's, the `Killer`'s) keep the password the
session connected with in memory, so pool connections and editor reconnects never call `resolve_password`
or the Keychain. A server that now wants another password fails the retry with `auth_failed`, shown as the
session's error; disconnecting and connecting again asks for it.

## Addresses

`src-tauri/src/address/` is the core address model ([architecture](architecture.md#addresses)):

- `mod.rs`: `Address { connection, database, target, view, compare }`, `Target` (`Home`, `Table { table,
  filter: Vec<ColumnEquals> }`, `Row { table, key }`, `Query { id }`, `Find { value }`, `Project`) and
  `View` (`Document`, `Rows`), exported to TypeScript. `Address::parse(&str)` returns `invalid_input` for
  anything outside the grammar (no `databee://`, an empty part, a broken escape, an unknown or repeated row
  parameter, extra segments); `Display` writes the canonical text. Both are pure. `view` and `compare` only
  apply to a `Row`; on a `Table` every parameter is a filter column, so a column named `view` stays a filter.
- `percent.rs`: the encoding (`A-Z a-z 0-9 - . _ ~` stay, everything else is UTF-8 `%XX`) and strict decoding.
- `resolve.rs`: `resolve(session, address, timeout) -> Resolved { address, exists }`. Table names, primary
  keys and columns come from the schema cache ([database.md](database.md#schema-cache)). An address naming
  another connection slug is an error; a missing database, table, filter column or row (key and compare
  key, looked up by the single-column primary key) is `exists: false`. The returned address is canonical:
  table and column names as the server spells them, `view=document` dropped.
- `cases.rs` (tests only): `canonical()`, the `(text, address)` pairs of every form; the round-trip test
  walks them and a fixture test writes them to `src/test/fixtures/addresses.json` for the TypeScript port.

Connection slugs live in `store/slug.rs`: `slugify` (lowercase `[a-z0-9-]`, runs of other characters become
one `-`, at most 64 characters), `default_slug(spec)` (the `--name`, else `<host>-<port>-<database>`, for a
socket `<file stem>-<database>`), `unique(base, taken)` (`-2`, `-3`, …) and `validate` for a typed slug.

## Persistence

Everything lives in the config dir, `~/Library/Application Support/com.philippstracker.databee/` (debug builds:
`com.philippstracker.databee.debug/`, which starts with the demo connections, `seed_demo`). Most JSON
stores wrap a `JsonStore<T>` (`store/json_store.rs`; DataBee keeps its own `JsonStore` and `JsonFile` instead of
`burrow_core::json_store` / `json_file`, because Burrow's `JsonFile` doesn't report the backup's name, which
`take_lost_recents` needs): the parsed value behind an `RwLock`, with `read(|t| ..)`
and `update_async(|t| ..) -> AppResult<R>`. `update_async` runs on a blocking thread (`spawn_blocking`), so
async commands never wait on the disk: under a write gate it applies the closure to a clone, saves the clone
and only then swaps it in, so a failed save leaves memory unchanged instead of showing a change that vanishes
on restart. Readers take the lock only for the clone and the swap, never during the save. The synchronous
`update` does the same on the calling thread, for startup code and work already on a blocking thread (Stage
settings, which its async commands run in `spawn_blocking`; the favorites migration). Store methods that write are `async` and the commands calling them are async commands.
`JsonStore::open_with` normalizes the loaded value (settings use it for `Settings::sanitized`). The file
itself is `JsonFile` (`store/json_file.rs`), which:

- writes pretty-printed JSON through `burrow_core::fs::write_atomic` (a new temp file with a random name
  beside the target, `create_new`, mode 0600, synced, renamed over the target, then the folder synced; on error
  the temp file is removed). The parent dir is created 0700 with `burrow_core::fs::create_private_dir`;
- loads defaults when a file is missing;
- moves any other file it cannot read or parse (permission denied, invalid UTF-8, invalid JSON) aside to
  `<name>.<UTC yyyymmddTHHMMSS>.corrupt` (with a `-<n>` counter when taken, so earlier backups survive) and
  logs a warning, so a bad edit never blocks startup; the backup's name is kept for `take_moved_aside`
  (`JsonStore::take_moved_aside`), which the recents store reports to the page. If that rename fails it logs an error and marks
  the file poisoned: `save` then refuses with `AppError::Io` instead of overwriting the user's file.
- opened with `JsonFile::read_only` (`JsonStore::open_read_only`, used by `databee mcp`), never moves a file
  aside and refuses every `save`.

| File | Contents |
|---|---|
| `settings.json` | `Settings` (camelCase, `#[serde(default)]`). `sanitized()` clamps values on load and on update: font sizes, row limit, timeouts, the live interval (1 to 60 s), ports. `tableLiveCheck` (the live check of table tabs) defaults to on, also for a file written before it existed. Renamed fields use serde aliases. Enum and free-text fields (`theme`, `lightScheme`, `darkScheme`, `fontUi`, `fontMono`, `logLevel`) use `deserialize_with = "lenient"` (`burrow_core::lenient`): an unknown value falls back to that field's default instead of quarantining the file. `sanitized()` also resets unknown accents (including the retired `pink`) to `orange` and unknown scheme ids to the defaults (`ayu-light`, `ayu-mirage`), clamps `rowPadding` to 1..4 and `maxPanes` to 1..3 (default 2), and turns blank font names into `null`. `rowPadding` reads the retired `density` key: `compact` becomes 1, anything else 2. Retired keys without a successor (`inspectorDock`) are ignored on load and dropped on the next save. `SettingsStore::update` returns `(previous, saved)` from one lock. |
| `keybindings.json` | `{ "commandId": "Mod+Shift+X" \| null }` overrides; `null` unbinds. `store/keybindings.rs` `KeybindingsStore` wraps `burrow_core::keybindings::KeybindingsStore` (`open_known`, `apply_async`), with the catalog's defaults as `DEFAULTS`; `update` runs `burrow_core::keybindings::retain_known` first, as Burrow drops unknown ids only on load. On load and in `update` it drops (and logs) unreadable bindings (unknown modifier, missing or multi-part key) and ids the catalog doesn't know; `update` also drops overrides equal to the default and stores bindings in one spelling (`shift+cmd+k` → `Mod+Shift+K`). A trailing `++` is the `+` key (`Mod+Shift++`) |
| `connections.json` | recent connections by identity (`user@host:port/db`), each with its `slug` ([Addresses](#addresses)). `RecentsStore::open` fills a missing slug on load (`open_with`), saved with the next change; `touch` keeps a known connection's slug and gives a new one its default, unique within the file; a named connection that only moved to another port or socket (same name, user, host and database, as after a DDEV or Docker restart) replaces its old entries and keeps the most recent one's slug, so its projects and addresses stay; `rename_slug` validates and refuses a slug another connection has. The file is the only home of a slug, so the cap of 20 (`cap`) drops only the oldest plain entries: never one whose slug the user chose (`slug::is_default` is false) or one that owns projects, snapshots or recent objects (`AppState::touch_connection` passes those slugs); with every entry protected the list grows past 20. Removing a connection (`AppState::remove_connection`) deletes what its slug owns, so a later connection with the same default slug starts clean |
| `favorites.json` | retired. On startup `AppState::open` runs `saved::migrate::migrate_favorites(config_dir)` once: a query favorite scoped to a server account goes to the project of the most recent saved connection of that account that names a database; a table favorite to the project of its database (a connection to that database first, else any of the account) as `SELECT * FROM <table>`; global favorites and those without a matching saved connection to the global saved queries of `projects.json` (table favorites qualified with their database). The file is then renamed to `favorites.migrated.json`, so the move happens once |
| `history.json` | executed queries per account, with time, duration and error. At most 500 entries across all accounts. SQL over 64 KiB is stored cut on a char boundary with `truncated: true`. Each entry stores a `hash` of the full SQL (first 8 bytes of SHA-256, computed on load for older files); rerunning the same SQL on the same account replaces its entry. Written behind, see below |
| `stage.json` | Stage's own settings (`stage::settings::StageStore`, see [stage.md](stage.md)); not part of `settings.json` |
| `snapshots/v2/index.json`, `snapshots/v2/<id>.json` | snapshots ([Watches and snapshots](#watches-and-snapshots)): the index (`SnapshotInfo`: id, label, connection slug, database, address, `created` in Unix seconds, number of values), newest first, at most 30 per connection and database (`MAX_PER_DATABASE`; the oldest are evicted with their files); each snapshot's cells in its own file, written before the index entry. `rename_connection` moves them with a slug rename |
| `snapshots.json`, `snapshots/<id>.json` | snapshots of the removed WordPress mode. Never read, moved or deleted; `SnapshotStore::open` logs one line when `snapshots.json` exists |
| `ui_state.json` | per connection: column widths, `valueColumnWidth`, `sqlEditorHeight`, `sidebarHidden`, `collapsedGroups` (by database: `<document table>::<group id>` keys) (older names load via serde aliases; missing fields take their defaults; the retired `inspectorWidth` and `bottomPaneHeight` are ignored). `UiStateStore::forget` drops a connection's entry |
| `projects.json` | `{ "projects": { "<slug>/<database>": Project }, "global": [SavedQuery] }`, snake_case like the rule types ([presets.md](presets.md#projects)); `global` holds saved queries offered in every project. `ProjectsStore::update` runs the change inside the store's update, so a failed check stores nothing (`update_global` likewise for the global list); `rename_connection` moves every `<old>/…` key to the new slug; `import_saved` appends migrated favorites in one save. A project's optional `accent` loads leniently: an unknown one becomes unset |
| `recent_objects.json` | rows opened in the app per project (`<slug>/<database>` → newest first, each address once, at most 20, with the time in Unix seconds), for the readout (`store::recent_objects`); `rename_connection` moves them with a slug rename |
| `presets/*.toml` | user presets; one with the name of a built-in replaces it ([presets.md](presets.md)) |
| `databee.sock` | the IPC socket |
| `databee.lock` | the instance lock |

**History** (`store/history.rs`) does not use `JsonStore`: `record` changes memory and marks the store dirty,
and a writer task (`HistoryStore::start_writer`, started in `setup`) saves at most once per 500 ms while dirty,
on a blocking thread. A failed write is logged and retried after the next change. `flush` saves right away;
it runs on `RunEvent::Exit` and from `clear`. History is best-effort: a crash can lose the last half second of
queries.

Logs go to Tauri's `app_log_dir`, which is `~/Library/Logs/com.philippstracker.databee/` (debug builds:
`com.philippstracker.databee.debug/`, since the log dir follows the bundle id). `burrow_tauri::log::private_log_dir`,
the first plugin in `start_app`, makes it 0700 before the log plugin opens its file. Lines at Info and above name
a file by its name (`store::json_file::file_name`), never its folder, and an error by its kind and position;
no connection slug, account, setting value or serde text. Details such as identities and table names stay at
Debug and Trace.

**Adding a setting:**
1. Add the field to `Settings` in `store/settings.rs`, with a default.
2. Clamp it in `sanitized`; give an enum field `#[serde(deserialize_with = "lenient")]`.
3. Regenerate `src/api/types.gen.ts` (`bun run types`), mirror a numeric clamp in `SETTINGS_LIMITS`
   (`src/api/types.ts`), and add the default to `src/test/settings.ts`.
4. Render it on its page in `src/components/settings/pages.tsx`.

## Watches and snapshots

Live mode, snapshots and compare share one model (`document/diff/`: types and `diff_documents` in `mod.rs`, `compare_documents` in `compare.rs`, the marks in `marks.rs`): a document reduced to its stored cells,
`FlatDocument { groups: [FlatGroup { id, table, shape, capped, rows: [FlatRow { key, fields: [FlatField { name,
source, cell }] }] }] }`, keyed by provenance. `FlatDocument::of(document)` leaves out `events` (it repeats
other groups' values) and failed groups. Two of them give a `DocDelta { changed, added, removed }`:

- `diff_documents(old, new)` (live, snapshots; pure): groups match by id (a group in only one of them is
  skipped), rows by their key, values by column. `changed` holds `ValueChange { group, label, source,
  oldSource, old, new }` (`label` is the meta key of a meta value, else the column); `added` and `removed` hold
  `RowMark { group, table, key, label, value, fields }` (`label` the meta key or `column value` of the key,
  `value` a meta row's value, `fields` the row as its group shows it, built from the stored cells). A row
  missing from a capped group proves nothing, so a capped old group reports no added rows and a capped new
  group no removed ones. Changes are sorted by table, row key (numbers as numbers) and column order: one poll
  has no order of its own.
- `compare_documents(left, right)` (compare): groups by id, the own row column by column, meta rows by key
  (the n-th row of a key with the n-th), other rows by position; `left` is the old side, so `oldSource` names
  the left row and `source` the right one.

**Watches** (`document/watch.rs`): `Watches` lives in `Session.ext` and keeps, per watch, its row address and
last `FlatDocument`; at most `MAX_WATCHES` (8) per session, starting another ends the oldest. `watch_start`
builds the document once; `watch_poll` builds it again with `document::open` (the metadata pool, never the
editor connection, with the query timeout), diffs it against the last one and keeps the new one
(`Watches::advance`). An ended watch answers `invalid_input` ("No watch …; it ended"). Watches go with the
session.

**Snapshots** (`document/snapshot.rs`, `store/snapshots.rs`): `snapshot::capture(session, address, …)` reads
a row address as its document, or a saved query (`…/q/<id>`, project, global or preset) as its first
`QUERY_ROWS` (1,000) rows: one statement, refused unless `db::classify::is_read_only`, run on the metadata pool
in the snapshot's database, annotated like query results. Its rows are one group `result`; a value is sourced
when its result column has an origin column in this database and that table's whole primary key is in the
result, and a row is keyed by its first sourced value's row. `SnapshotStore` (`AppState.snapshots`) stores
the cells. `snapshot::take` (blank labels refused), `snapshot::list` and `snapshot::diff` (captures the address
again and diffs the stored cells against it) back the commands; addresses lose `view` and `compare` first.

**Compare** (`document/compare.rs`): `compare::compare(session, address, …)` opens the row of a row address and
the row its `?compare=<key>` names, in parallel, and returns them with `compare_documents`.

## Secrets

`secrets/mod.rs` takes Burrow's `burrow_core::secrets`: the `SecretStore` trait (`get`, `set`, `remove`), the
`Keychain` and `MemorySecrets`, and adds `app_store()` and `resolve_password`.

- `Keychain::new("databee")`: generic passwords with service `"databee"` and account `ConnectionSpec::account()`
  (`user@host:port`, or `user@socket`), so one password covers every database on a server. `%`, `@` and `:` in
  the user are percent-encoded, so `a@b` on `c` and `a` on `b@c` get different entries; other users keep
  their plain name. Used in release builds only (`cfg(not(debug_assertions))`).
- `MemorySecrets`: for unit tests and debug builds (`cfg(any(test, debug_assertions))`).

A `SecretError` becomes `AppError::Keychain` through a hand-written `From` in `error.rs` (Burrow classes it
`Unavailable`, which `from_burrow` would make `io`): a refusal keeps the Keychain's message, a value that isn't UTF-8 reads "The stored
secret is not text".

The implementation is chosen in one function, `secrets::app_store()`, which `run` (and `mcp::run`) call: the
`Keychain` in release builds; in debug builds `MemorySecrets` filled with the demo connections' passwords
(`test_support::demo_connections`), so the debug app never reads the Keychain
([ADR 0028](adr/0028-debug-build-is-a-separate-app-with-demo-data.md)). To use another store, see
[adapting.md](adapting.md#swap-the-secret-store).

`resolve_password` returns a `PasswordSource`: `Provided` (the page's password, else the CLI password for the
launch request), `Stored` (Keychain), `None`, or `Unavailable(reason)` when the Keychain lookup failed (the reason reads "The Keychain refused: …").
`connect` then tries without a password; on an auth failure `db_commands::auth_error` maps the source to the
error the UI prompts with (`Unavailable` and a rejected `Stored` password name the cause).

One-shot CLI passwords live in `LaunchQueue` (`launch.rs`, DataBee's own: Burrow's `burrow_core::launch::LaunchQueue`
holds no passwords) by request id and expire after 5 minutes (pruned on every
`push`, `peek_password` and `take_password`). `connect` always peeks the launch password when a `requestId` is
given, and consumes it only on success or an auth failure, so a timeout or network error leaves it for a
retry.

`connection.rs` holds `ConnectionSpec` (`name`, `host`, `port`, `socket`, `user`, `database`; never a password)
and re-exports Burrow's `Secret`: zeroed on drop, prints as `Secret(…)`, deserializes from a string, has no
`Serialize` impl (only `burrow_core::secrets::serialize_exposed` for the IPC wire format, wrapped for an
`Option` by `ipc.rs` `serialize_password`), and gives up its value only through `expose()`.

## Errors

`error.rs`: `AppError` serializes through `ErrorJson` as `{ kind, message, code, account, reason?, sessionReset?, field? }`:

- `message`: the `Display` text.
- `code`: the server's error code of an `AppError::Database` (`null` otherwise).
- `account`: the Keychain account of a login error (`null` otherwise), so the password prompt never derives it.
- `reason`: why a statement needs confirmation (`confirmation_required` only).
- `sessionReset`: `true` when the editor connection was replaced after a timeout (`timeout` only).
- `field`: `{ path, message }`, the rule form field an `AppError::InvalidField` is about (kind `invalid_input`).

The optional fields are left out when unset.

| kind | Raised for |
|---|---|
| `database` | server errors; `code` is the MySQL error number, or the SQLSTATE when there is none |
| `connection` | IO/TLS/protocol failures, a crashed connection worker, pool timeouts or a closed pool, connect timeouts, and MySQL errors 1053, 1927, 2006, 2013, 4031 (the connection is gone, so `execute` reconnects). A `connection` or `timeout` error starts a health ping (`AppError::suggests_connection_loss`) |
| `connection_lost` | a call that needs the server while its session is `down` or `reconnecting`; refused without asking the server (`AppError::ConnectionLost`, the last health error as message) |
| `auth_failed` | MySQL error 1045 (the message is the server's); on connect `LoginFailed`, explained by the password source |
| `password_required` | no password was available |
| `timeout` | the query exceeded the timeout; the message shows `500 ms` below one second, else whole seconds. `AppError::Timeout { limit, session_reset }`: `sessionReset: true` (serialized only when set) means `execute` replaced the editor connection, so its session state is gone |
| `cancelled` | MySQL error 1317, or the user cancelled |
| `confirmation_required` | a destructive statement without `confirmed` |
| `session_not_found` | a stale session id |
| `invalid_input` | bad arguments, a bad filter, an address that names no row where one is needed; a rule form field (`AppError::InvalidField`, with `field`) |
| `keychain` | Keychain failures |
| `io` | file errors |

Burrow's errors (`SaveError`, `KeyError`, `LaunchError`) convert through `burrow_core::from_burrow_errors!` and
`error::from_burrow`: an `InvalidInput` or `NotFound` class becomes `invalid_input`, every other class `io`, with
Burrow's text as the message.

ts-rs generates `AppError` and `AppErrorField` from `ErrorJson` and `FieldJson` into `src/api/types.gen.ts`;
`src/api/types.ts` only re-exports them.

Logging of failures: a failed query logs `kind` and `code` at Info and the message (which may quote SQL) at
Debug; the SQL itself only at Trace. Every other server error at Info or Warn (document reads, the schema, the
health check, menu commands, connecting) logs `AppError::log_summary` (kind and code) and its message only at
Debug; the connection's `user@host:port/database` is logged at Debug only. Text from `log_frontend_error` is cut to 4 KiB and its `\n`/`\r` are
escaped, so the page cannot forge log lines.

## Windows and quitting

Closing a window hides it ([ADR 0037](adr/0037-closing-the-window-keeps-the-app-running.md)):
`on_window_event` hands `CloseRequested` to `window::hide_instead_of_close` (the main window: `hide_main`;
Settings: `settings::hide`). The run loop prevents `RunEvent::ExitRequested` without an exit code, so only an
explicit quit ends the app: ⌘Q, the app menu, `databee quit` (`AppHandle::exit(0)`). `RunEvent::Reopen` (a Dock
click) and every request that brings DataBee forward (`window::bring_to_front`) show the window again.
`RunEvent::Exit` still flushes the history. ⌘W runs `tabs.close`: it closes the active tab, or hides the window
(`window.hide`, a Rust command) when none is open; with Settings in front the Close item hides Settings
(`bus::run_from_menu`). The table live check already pauses while the window isn't visible
(`TableCheck.tsx`).

## Native menu

`menu.rs` writes the menus as a table for Burrow's `burrow_tauri::menu` (`menus()`: `MenuSpec`s of `Item`s and
macOS's own `Native` items): DataBee, File, Edit, View, Data, Go, Window and Help (Keyboard Shortcuts, then Open
Log Folder and Show Data Folder). Items take their label from the command's `MenuSlot::Item` in the catalog
(`bus/catalog.rs`) and their default key from `keybindings::DEFAULTS`. `plan` resolves the table with
`burrow_tauri::menu::plan_with` against the catalog (`Catalog`, a `burrow_core::bus::CommandStatus`: every command
known and enabled, none checked) and the owner's overrides; Burrow's `MenuBar` (managed state, put up by `menu::show_first` in `setup`) shows the plan and
changes items in place, building the bar again only when an item's label or key changed. An item shows its
command's binding, or that of the command it is a `fallback_for` (`query.save` shows `changes.apply`'s,
override included): `binding_owner` picks the default and `menu_overrides` adds the override entries, because
Burrow's plan reads a key by the item's own id (Burrow gap R1). A click runs `bus::run_from_menu`: a Rust command runs there, a page command is emitted as
`page_command` with its id; ids the catalog doesn't know (About, Quit) are left to macOS.

Burrow's plan (`burrow_tauri::menu::menu_accelerator`) turns a binding with ⌘ or ⌃, or a function key, into an accelerator
(`CmdOrCtrl+Shift+K`, `CmdOrCtrl+BracketLeft`; `+` is `Shift+Equal`). Any other binding (`Y`, `⇧?`) would take
its key from text fields, so it is appended to the label instead, as macOS writes it (`Copy Value (Y)`; modifiers
in the order ⌃⌥⇧⌘, `↩` for Enter). `pause_menu_keys(recording)` rests every accelerator and leaves out the
native items while Settings records a shortcut, so the key reaches the recorder. `check_shortcut(command, binding)`
(`shortcut_refusal`) tells Settings → Shortcuts why a key can't be used: a native item holds it (`NATIVE_KEYS`:
⌘Q, ⌘H, ⌥⌘H, ⌘Z, ⇧⌘Z, ⌘X, ⌘C, ⌘V, ⌘A, ⌘M, ⌃⌘F), or Burrow's `Plan::check_key` refuses it; a key without ⌘ or ⌃
is fine, as the page runs it. A command's own default is never refused.

Menu items are always enabled; the page decides. `runMenuCommand` runs the command only while its scope is
active and its `when()` passes, so an accelerator the webview did not take (⌘F outside a table tab) does
nothing.

## Command catalog and bus

`bus/catalog.rs` lists every command once (`CATALOG`, built with `page(id, title, scope)` and `.key()`,
`.menu(label)`, `.shares(id)`, `.fallback_for(id)`, `.skip_in_text()`, `.in_rust()`). `bun run types` writes
it as `src/commands/catalog.gen.json` (`export_bindings_command_catalog`), which the lint drift check compares
and the page imports. `bus/mod.rs` runs commands by id: `run_from_menu` (menu clicks), `run` (CLI and MCP
through `IpcMessage::Command`; page commands go through `remote::Bridge` as `pageCommand`) and the
`run_command` IPC command (the page runs Rust commands from a key or the palette). Rust commands today
(`RustAction`): `settings.open`, one `settings.<page>` per Settings page (opens Settings on that page),
`help.openLogFolder` and `help.showDataFolder` (the Help menu; `folders::reveal_logs`,
`reveal_data`), `window.hide` and `view.zoomIn` / `zoomOut` / `zoomReset` (`Settings::zoomed`, applied to the
current settings under the store's lock by `SettingsStore::modify`, then `settings_changed`). `keybindings.json` keeps only ids the catalog knows.

To add a command:
1. Add it to `CATALOG` with its title, scope and default key; `.menu("Label…")` for a native item, or
   `.shares("<id>")` to run through another command's item in another scope (the object value commands share
   `value.*`); `.in_rust()` when it needs no page state.
2. A page command gets a handler (`{id, when?, run}`) in `src/commands/`; `catalogCommands` throws at install
   when one is missing. A Rust command gets a `RustAction` in `bus/mod.rs`.
3. Place a menu item in `menu.rs` `menus()`.
4. `bun run types` regenerates the JSON.

`set_keybindings` refreshes the menu (`menu::refresh`), so a new accelerator applies at once.

## Dependencies

| Crate | Use |
|---|---|
| `tauri` (feature `macos-private-api`), `tauri-build` | app framework; the feature allows a transparent window |
| `burrow-core`, `burrow-tauri` (git, tag `v0.8.0`) | the family's shared library: locks, files, IPC, instance lock, secrets, keys, menu, log, dev hooks, navigation guard, Settings window ([Burrow's crates.md](https://github.com/stracker-phil/burrow/blob/v0.8.0/docs/crates.md)) |
| `tauri-plugin-log`, `log` | logging |
| `tauri-plugin-opener` | open URLs and the log folder |
| `tauri-plugin-dialog` | the native save panel (`choose_save_path`) |
| `tauri-plugin-deep-link` | `databee://` links |
| `rmcp` | the MCP server (`databee mcp`) |
| `sqlx` (`mysql`, `mysql-rsa`, no TLS) | MySQL/MariaDB driver |
| `tokio` | runtime, IPC socket, Stage HTTP server |
| `serde`, `serde_json` (`preserve_order`) | IPC, stores, JSON values in their stored key order |
| `clap` | CLI |
| `thiserror` | `AppError` |
| `chrono`, `uuid`, `url`, `percent-encoding`, `futures-util` | time stamps, ids, URL parsing, result streaming |
| `toml` | presets |
| `regex` | rule conditions (`rules/condition.rs`) |
| `ts-rs` | TypeScript types for IPC (`types.gen.ts`) |
| `async-trait` | the `Database` trait object ([ADR 0011](adr/0011-database-trait-object.md)) |
| `getrandom` | the Stage token |
| `sha2` | history entry hashes |
| `libc` | `mkfifo` in a `rules/catalog.rs` test (the IPC peer check is Burrow's) |
| `tempfile` (dev) | store and socket tests |

The library builds as `rlib` only (the `staticlib`/`cdylib` types of the Tauri template are for mobile). The
release profile uses LTO, `codegen-units = 1` and strip, and keeps the default `panic = "unwind"`: Tauri and
tokio catch a panic per command or task, so one bug fails one call instead of killing the process with the
user's open transactions ([ADR 0047](adr/0047-panics-unwind-and-background-loops-restart.md)). The toolchain is pinned to
stable in `rust-toolchain.toml` at the repo root. The crate uses edition 2024 and let-chains.

The version lives in `package.json`, `tauri.conf.json` and `Cargo.toml`;
`version_is_the_same_in_cargo_tauri_config_and_package_json` in `lib.rs` keeps them equal. Every release bumps
it (`bun run release`, `scripts/release.sh`; a major bump
only with the owner's approval, [ADR 0039](adr/0039-every-release-gets-a-new-version.md)); debug
builds keep the last release's version. The debug build's name, identifier and link scheme come from
`tauri.debug.conf.json`, mirrored by `APP_NAME`, `IDENTIFIER` and `LINK_SCHEME` in `lib.rs` (tests compare them).

## Content security policy

`app.security.csp` in `tauri.conf.json` limits what the webview may load, because it renders arbitrary database
content:

- `default-src 'self'`: scripts, fonts and frames come from the bundle only;
- `img-src 'self' data:`: images from the bundle or inline only; no view loads a remote image;
- `style-src 'self' 'unsafe-inline'`: React `style` attributes and the `<style>` elements CodeMirror and
  `TableFocus` insert (no `style-src-elem`, [ADR 0030](adr/0030-hardened-runtime-strict-csp-no-navigation.md));
- `script-src 'self'`: no inline script;
- `connect-src ipc: http://ipc.localhost`: Tauri IPC (commands and events);
- `frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`.

The navigation guard (`burrow_tauri::navigation::guard`, a plugin with `on_navigation`) keeps the webview on the app's
own pages (`burrow_tauri::navigation::is_app_page`: `tauri://localhost`, `tauri.localhost`, in debug builds the Vite dev server); any
other navigation is refused and logged; web links open in the browser through `open_url`. Builds are signed
with the hardened runtime and no entitlements (`scripts/sign-app.sh`: an Apple Development certificate, else
the local one of `scripts/create-signing-cert.sh`, else ad hoc;
[ADR 0029](adr/0029-builds-are-signed-with-an-apple-development-certificate.md),
[ADR 0030](adr/0030-hardened-runtime-strict-csp-no-navigation.md)).

**Network** ([ADR 0033](adr/0033-the-app-talks-only-to-hosts-the-user-configured.md)): the only outgoing
connections are the database connections the user configured; the crate has no HTTP client. The only
listening network socket is the Stage API on `127.0.0.1` (`stage/mod.rs` `bind`); the instance socket is a
Unix socket and `databee mcp` speaks over stdio. A new host or listener needs an ADR and a row in
[adapting.md → Network](adapting.md#network).

`app.security.devCsp` applies under `tauri dev` and adds inline scripts (the React refresh preamble) and Vite's
HMR websocket on `localhost:1420`/`1421`.
