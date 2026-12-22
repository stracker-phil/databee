# Stage hook (presentations)

Stage is a separate macOS presenter app. It drives other apps during a demo: it spotlights parts of a window,
shows captions, moves a drawn cursor, and clicks, types and runs commands. DataBee implements the Stage hook,
protocol 1, revision 2026-10-16, with every optional feature: `reveal visible sections ui type.append
keys.window scroll wait`.

The hook is off on a new install: turn it on under Settings → Presentations. If you don't use Stage, you can
ignore this page.

**Remove Stage**: both halves are modules, so nothing else refers to Stage; the steps are in [adapting.md](adapting.md#removing-stage).

## Transport

- **Server.** A local HTTP/1.1 server on `127.0.0.1:27184` (the debug build: 27185), the default port, set under Settings →
  Presentations. Endpoints are `/v1/stage/{describe,window,act,state}`, taking GET or POST. Parameters come
  from the query string or a flat JSON or form body.
- **Rejected requests.** Requests with an `Origin` header or a foreign `Host` get 403, so browsers can't reach
  the server. The token is a bearer header or `?token=`, compared in constant time; a wrong or missing token
  gets 401.
- **Registration.** DataBee writes no files for the presenter. You register the hook with Stage once.
  Settings → Presentations shows the command with this app's URL and token filled in:
  `stage register http://127.0.0.1:27184/v1/stage --token <token>`. Stage reads the name and id from
  `describe`. The registration survives restarts of both apps. A new port or token needs a new registration.

```sh
URL="http://127.0.0.1:27184/v1/stage"; TOKEN="<token from Settings → Presentations>"
api() { curl -s -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" "$URL/$1" ${2:+-d "$2"}; echo; }
api describe
api window '{"window":"settings","action":"show","section":"presentations"}'
api act '{"kind":"command","command":"view:palette"}'
api act '{"kind":"type","anchor":"palette:search","text":"wp_opt","mode":"append"}'
api act '{"kind":"keys","keys":"Enter","window":"palette"}'
```

## Code

| Rust (`src-tauri/src/stage/`) | Responsibility |
|---|---|
| `protocol.rs` | Pure protocol types and helpers: key parsing (`split_modifiers`, `parse_last`, `parse_keys`) and canonical form, bounds, screen rects, the register command, `FEATURES` |
| `page.rs` | The messages between the hub and the page: `ActRequest` (a union on `kind`, sent as `ActEvent` with the request id; ts-rs `StageAct` and `StageActRequest`) and the replies `PageAnchor`, `AnchorsReply`, `ActReply`, `InfoReply`, `PageCommand`, `Surface` |
| `http.rs` | The HTTP server: `parse_head`, `check`, `params` and `response`, testable without sockets; size limits; Origin, Host and token checks (Host is `127.0.0.1` or `localhost` only; an IPv6 literal is refused); a 100 ms pause after a failed accept; at most 32 connections at once (`MAX_CONNECTIONS`), more are dropped before the token check |
| `hub.rs` | `Hub`: request/reply correlation. It emits page work as Tauri events with a fresh request id and waits for the matching reply under `Timeouts` (`pending::PendingReplies`, one per reply type); a reply whose request timed out is dropped. `StageHost` abstracts the native window, so tests use a fake host. |
| `windows.rs` | The window model: `Frame`, `enum Window { Main, Settings, Palette }` (ts-rs `StageWindow`), `is_shown`, and the serialized `WindowInfo` and `AnchorInfo` in screen points |
| `requests.rs` | The verbs' requests, parsed before anything reaches the page: `ActKind`, `WindowRequest` (`window`, `WindowAction`, bounds, section), `type_payload`, `scroll_payload`, `wait_timeout` |
| `verbs/` | The verbs, keeping the protocol's status codes (400, 404, 409, 500) and messages; answers are `Serialize` structs. `mod.rs`: `run`, `describe`, `state` (`Describe`) and the shared page errors; `window.rs`: `window` (`main_window_action` or `sheet_action`); `act.rs`: `act` (by `ActKind`: anchor acts, `wait`, `keys`, `command`; `ActResult`). |
| `test_host.rs` | Tests only: `FakePage`, a host whose page answers like `hooks.ts`, and `hub_with` |
| `mod.rs` | `init(config_dir)`, the inline Tauri plugin ([ADR 0010](adr/0010-inline-tauri-plugins.md)): commands, managed `Stage`, start on setup, stop on exit. `Stage`: start, stop and restart from its settings, `update_settings`, `rotate_token`, status for the settings page (including the register command), last request time |
| `settings.rs` | `StageSettings` (enabled, port, token; `Debug` redacts the token) in `<config>/stage.json` through `StageStore` ([ADR 0016](adr/0016-module-settings-files.md)). `sanitized()` clamps the port and generates a token when it is empty (`new_token`: 32 random bytes as hex). `StageStore::open` takes the `stage` object of a legacy `settings.json` once, so a registered token survives the upgrade; it never writes `settings.json`. A new install starts with the server off; stored settings keep it as it was. |
| `commands.rs` | The plugin's commands (`plugin:stage|…`): `stage_anchors`, `stage_done`, `stage_info` (the page's replies), `stage_status`, `stage_settings`, `stage_update_settings`, `stage_new_token` (async, on a blocking thread: the save syncs the file and a restart may retry the bind). `COMMANDS` must match `STAGE_COMMANDS` in `build.rs` (a test checks it); `capabilities/stage.json` grants them to the main and the Settings window. |

The page side lives in `src/stage/`:

| File | Responsibility |
|---|---|
| `install.tsx` | `installStage(window)`, called once per window from `installModules()` (`src/modules.ts`): registers the Presentations Settings page (`registerStageSettingsPage`) and, in the main window only, starts the hooks (`installStageHooks`) |
| `api.ts` | `stageApi`, the module's only `invoke`/`listen` caller: `status`, `settings`, `updateSettings`, `newToken` (`plugin:stage|…`), the `stage:collect`, `stage:info` and `stage:act` subscriptions (`onCollect`, `onInfo`, `onAct`) and the replies `anchors` (the caller passes the page id), `done`, `info` |
| `apiMock.ts` | `createStageApiMock()` (Burrow's `mockApi`) for tests that mock `./api` (status running, settings with `token-123`), and `stageEvents` for the `stage:*` events |
| `types.gen.ts` | ts-rs output for the Stage types in `src-tauri/src/stage/` (`#[ts(export_to = "src/stage/types.gen.ts")]`); regenerate with `bun run types`, never edit |
| `types.ts` | Re-exports `types.gen.ts`, including `StageWindow` and `StageActRequest` (a union on `kind`, from `stage::page`) |
| `PresentationsPage.tsx` | Settings → Presentations: the switch, status, port, token and register command. It loads and saves `StageSettings` itself (`stageApi.settings`, `updateSettings`, `newToken`) and polls `stageApi.status` every 5 s while open and the Settings window shows (Burrow's `useDocumentVisible`); showing it again reads the status at once |
| `anchors.ts` | The anchors, read from the `data-stage*` attributes: `collectAnchors` (rects, visibility, role, list and states), `findAnchor`, `labelOf`, `roleOf`, `detailsOf`, `clipsOf`. `MAX_LABEL` (80) is the hook's only label limit; Rust passes labels through. |
| `actions.ts` | What an act does to the page: `reveal`, `click`, `typeInto` (replace or append; CodeMirror too), `scroll`, `press` (keys), `sheet` (open or close settings and the palette), `nextFrame` |
| `hooks.ts` | Dispatch only: answers `stage:collect` (`stage_anchors`), `stage:info` (`stage_info`) and `stage:act` with `perform`, an exhaustive `switch` on `kind` with one handler per kind, then `stage_done` |
| `state.ts` | `stageView()` (`connect` or `db`; an object tab is `db` with `state.object` set to its address and view, a project tab `db` with `state.project` set to its database and open form, the readout tab `db` with `state.readout` set to its database; `state.prefix` and `state.presets` come from `rules_info`), `stageSurfaces()` (the settings window's sections are `settingsSections()`, from the settings page registry), `stageUi()` and the flat `stageState()`. `stageState()` never includes SQL text or passwords. |
| `commands.ts` | Burrow's page commands (`listPageCommands`, `pageCommandForKey`) in Stage form, with shortcuts in Stage notation. Conventional ids: `app:settings`, `view:palette`. Families: `settings:open:<page>`, `table:open:<table>`, `entity:open:<entity>:<id>` (the entity shorthand of the current database; enabled while its rules name entities) |
| `rect.ts` | Rectangle math (`intersectRect`, `visiblePart`, `isInView`, `centerOf`) |

One verb, for example `act kind=click anchor=toolbar:settings`:
1. `http.rs` authenticates the request and parses it.
2. `verbs/act.rs` validates it into an `ActRequest`; `hub.rs` emits `stage:act {request, kind, …}` to the `main` window.
3. `hooks.ts` acts (`actions.ts`) and invokes `stage_done({request, ok, …})`.
4. The hub matches the request id and returns the JSON.

## Model

- **Windows.** `main` is the native window. The command palette is a sheet inside it; Settings is a native
  window of its own ([ADR 0052](adr/0052-settings-is-a-searchable-window-one-key-per-command.md)) that Stage opens and closes but
  does not see into: no anchors, and while it shows its bounds cover the main page. The page learns whether it
  shows from the `settings_shown` event. The hook exposes both as
  the windows `settings` and `palette`, with `movable: false`. `settings` lists its pages as `sections`; its
  `section` is the page it was last opened at from the main window. `main.view` reports the current view; `main.ui.valueColumn` and
  `main.ui.sidebar` report whether the active tab shows a value column and whether the database sidebar is
  open (the sidebar toggles with the `view.sidebar` command). `state.object` is the active column's address
  and view, plus `column n of m` when the stack holds several (and `maximized` while one pane is maximized).
- **Anchors** are `data-stage` attributes, with optional `-label`, `-role` and `-list`; a shared component that
  takes attributes only on its outer element names its buttons there, in order, with `data-stage-buttons`, and
  their list with `data-stage-list`. Ids follow the data
  where rows have stable ids. The list below names anchor families, not every id; `describe`
  returns the live set with labels. `:a|b` stands for the ids `:a` and `:b`. Key caps are Burrow's `KeyCaps`, a
  cap per key (`⇧`, `⌘`, `K`) on screen; a label read from the text still reads `⇧⌘K`.
  - connect screen: `connect:form`, `connect:name|host|port|user|password|database|socket-path`,
    `connect:tcp|socket` (the transport), `connect:connect`, `connect:recents` with `recent:<identity>` (list
    `recents`)
  - toolbar: `toolbar`, `toolbar:settings|new-query|new-connection|disconnect`
  - sidebar: `sidebar`, `sidebar:filter|refresh|tables|history|history-list`, `database:<name>` (list
    `databases`), `table:<db>.<table>` (list `tables`)
  - tabs: `tabs`, `tabs:new`, `tab:table:<db>.<table>`, `tab:object:<row address>`, `tab:project:<db>`,
    `tab:readout:<db>`, `tab:query:<tab id>` (list `tabs`)
  - table tabs: `table:data|filter|filter-mode|insert|reload|previous-page|next-page`, `table:view|structure` (the view
    switch), `table:structure-view` (the Structure view)
  - the Structure view: `structure:column:<name>` (list `structure-columns`); rule items
    `structure:reference:<key>`, `structure:kind:<index or origin>:<scope>`, `structure:style:<id>`, each
    with `:switch` (where it can be switched) and `:<action>` buttons
  - query tabs: `editor`, `results`, `query:run|run-all|cancel|error|results-picker`
  - dialogs: `dialog` (a plain modal or a question), `<window>:sheet` (`palette:sheet`, `rule-form:sheet`),
    `dialog:confirm|cancel` (on the buttons of Burrow's question sheets, through their `cancelAttributes` and
    `actionAttributes`)
  - the pending changes tray: `tray`, `tray:apply|discard|undo`
  - object tabs: `object` (the panel), `object-header`, `object-actions` (the Actions button, only when the row has actions),
    `view-toggle` with `view-toggle:document` and `view-toggle:rows` (only in the active pane while several
    show; the others have a plain view label without an anchor), `group-<table>` on each section band's
    table name (list `groups`; a second band of the same table is `group-<table>:<group id>`), `collapse:<group id>` (the band's
    collapse chevron), `more:<group id>`
    (`+n rows`), `alternative:<row address>`; live mode and
    snapshots: `changes` (the change list at the bottom of a column or a saved query's tab) with its lines
    `change:<index>` (list `changes`, oldest first, label `<table> <column or key>`), `compare` (two rows side
    by side, `?compare=`); a table tab's live check: `table:changes` (the bar above the grid, only while rows
    are marked) and `table:live-check` (the hint why the tab does not check); the snapshot list (`object.sinceSnapshot`, `query.sinceSnapshot`):
    `snapshot:<id>` (list `snapshots`, newest first, label: the snapshot's label) and `snapshot:delete:<id>`
  - the column stack: `column:<index>` on each pane shown (list `columns`, label `table #key`; hidden
    columns have none), `pane-divider:<index>` (the divider right of pane `<index>`, label `Resize <left> and
    <right>`), `pane-maximize:<index>` (the maximize/restore toggle in a pane's header, label `Maximize pane` or
    `Restore panes`), `column-close:<index>` (the close button of a drilled column), `object-header:table` (the
    table name in an object header, opens the whole table in the tab), `peek` on the peek card while ⌥ is held
  - the trail above the panes: `trail` with, in list `trail` in visual order, `trail:table` (the root row's
    table, opens the whole table in the tab), `trail:<index>` (each column's crumb; a click makes it active and
    shows it) and `trail:more-before` / `trail:more-after` (the "…" items folded crumbs collapse into, label:
    the folded crumbs)
  - value columns: `value-column` (a table or query tab's), `value-column:tree`, `value-column:raw`,
    `value-column:copy`, `value-column:close`
  - query tabs: `query:save`, `query:pin`, `query:delete`, `query:copy-to-project` (a preset query's tab), `query:origin` (where
    the tab's saved query is stored); the pin dialog's `dialog:pin:none`, `dialog:pin:count`, `dialog:pin:rows`
    and `dialog:pin:limit`
  - value counts: `grid:value-counts` (the popover, label `Value counts of <table>.<column>`) with its rows
    `grid:value-count:<index>` (list `grid:value-counts`, most frequent first)
  - `shortcuts:close` in the shortcut overview (`?`, Burrow's `ShortcutsDialog`: the sheet is `dialog` and names
    its Close button with `data-stage-buttons`)
  - the Project page: `project` (the panel), `project:section` with `project:overview|rules` (the section
    switch); the Overview's changes `change:<action>:<rule>:<id or text>` (list `changes`, the
    [Your changes](presets.md#your-changes) lines) and problems `problem:<key>` (list `problems`), each with
    `:<action>` buttons named by their text (`:edit`, `:remove`, `:reset`, `:switch off`; `:Open rows`, `:Open
    table`), and `project:all-rules`; `project:prefix`, `project:preset:<name>` (list `presets`, the
    switches), `project:presets-auto`, `project:accent` (the accent field) with swatches `project:accent:<id>`
    (list `project:accent`) and `project:accent:default`, `project:refresh-coverage`, `project:export`, `project:filter`; table
    bands `project:table:<table>` (list `project-tables`) with `project:collapse:<table>`; the rule sheet
    (`rule-form:sheet`, a sheet in `main`, not a Stage window) `project:form` with `project:form:source-table`, `:source-column`,
    `:when-column`, `:when-value`, `:target-table`, `:target-column`, `:label`, `:columns`, `:metaKeys`,
    `:inMeta`, `:kind`, `:zone`, `:currency`, `:match`, `:value`, `:color:<color>` (list
    `project:form:color`), `:save` and `:cancel`; reference rows `reference:<from>-><to>[#<id>]` (list
    `references`) with `:switch`, `:edit`, `:reset`, `:remove`; value styles `style:<id>` (list `styles`) with
    `:switch`, `:edit`, `:reset`, `:remove`; kinds `kind:<index>` or `kind:<origin>:<scope>` (list `kinds`)
    with `:edit`, `:remove`
  - the readout: `readout` (the panel), `readout:value:<id>` (a value-pinned query's title in the status
    line), `readout:anomaly:<id>` (the anomaly's "Show rows"), `readout:fix:<id>` (the anomaly's fix action),
    `readout:entity:<entity>` (an entity's filter chip in recently created), `readout:created:<row address>`
    (a timeline line's `#key`), `readout:watched:<id>` (a watched value's label, once its row is found),
    `readout:watched-rename:<id>` and `readout:watched-remove:<id>` (its buttons), `readout:pinned:<id>` (a
    pinned query's title), `readout:recent:<row address>` (a recently opened row's `#key`),
    `readout:collapse:<section>` (a band's chevron: `anomalies`, `created`, `watched`, `pinned`, `recent`)
  - `palette:search` and the palette results (list `palette:results`): `palette:item:<key>` with the keys
    `hit:<address>` (a row hit; label `<table> #<key>`), `address:<address>`, `table:<name>`, `saved:<origin>:<id>` (a saved query), `cmd:<id>`,
    `recent:<title>`, and the switch items of ⇧⌘P (`components/palette/useSwitchItems.ts`)
    `connection:<identity>` and `database:<name>`; holding ⌥ shows the selected hit's `peek`
  - the Settings window, which the hook does not collect (only `main` answers Stage), carries Burrow's anchors
    instead of `data-stage`: each page's nav button `data-page="<page>"` and each row and titled group
    `data-anchor="<row id>"` (the ids of the pages' `rows`, e.g. `appearance-theme`, `queries-live-interval`)
  - `value:<table>.<column>:<key>` for values that act on click or reveal (primary keys, references, enums,
    serialized data, secrets) and have a provenance (list `values`; label: the raw value); the hover
    indicator of what a click does is decorative and no anchor
  - chrome: `statusbar`, `statusbar:address`, `toolbar:connection`, `toolbar:database`, `toolbar:back`, `toolbar:forward` (only for a table or
    object tab), `toolbar:search` (opens the palette), `toolbar:connection-health` and `toolbar:retry` (only
    while the active session's connection is lost),
    `statusbar:sidebar` (the ▤ toggle), `statusbar:presets` (opens the Project page),
    `statusbar:pending`, `statusbar:live` (`● live 2 s` while the active column is live; a click ends it)

  Sheets are marked with `data-stage-window`. Only `palette` is a sheet that becomes a Stage window
  (`anchors.ts` `windowOf`); anchors in any other sheet report `main`.

  **Removed anchors.** These anchors, views and commands are gone; a presenter script that uses them needs
  the replacement:
  - `statusbar:theme`, `statusbar:dock`: Settings → Appearance; `statusbar:connection`: `toolbar:connection`;
    `statusbar:site`: the `site_url` pinned query.
  - `settings:wordpress`, `settings-nav:wordpress`: the WordPress settings page is gone.
  - `settings:<page>`, `settings-nav`, `settings-nav:<page>`, `settings:close`, `settings:slug:<identity>`,
    `queries:live-interval`, `appearance:<control>` and `appearance:accent:<id>` in the Settings window:
    `data-page="<page>"` on the nav button and `data-anchor` on the row (Burrow's Settings window, never
    collected by the hook).
  - `inspector`, `inspector:close` and the `view.inspectorDock` command: values open as value columns
    (`value-column:close`); `main.ui.inspector` is `main.ui.valueColumn`.
  - WordPress mode with its entity pages, list screens, options screen, dashboard and snapshot screen: the
    anchors `toolbar:mode`, `toolbar:mode:wp`, `toolbar:mode:db`, `wp:nav`, `wp:nav:<list>`,
    `wp:nav:dashboard`, `wp:nav:snapshots`, `wp:header`, `wp:back`, `wp:forward`, `wp:crumbs`, `wp:search`,
    `wp:content`, `<entity>:<id>` (list `wp:<list>`), `list:search`, `list:previous-page`, `list:next-page`;
    the views `wp:<entity>`, `wp:<list>`, `wp:dashboard`, `wp:snapshots` and `state.mode`; the commands
    `view.wp`, `view.db`, `go.dashboard`, `go.snapshots` and the `go.*` list commands. An entity opens as an
    object tab (`entity:open:<entity>:<id>`, formerly `wp:open:…`), lists are pinned queries, the readout
    replaces the dashboard, and the view is `connect` or `db`.
  - The favorites bar `favorites`, `favorites:add`, `favorite:<id>` (list `favorites`): saved queries.
- **Commands** come from Burrow's page-command registry (`listPageCommands`, `stage/commands.ts`), with `shortcut`
  and `enabled`.
- **Keys.** When a key combination is a command's shortcut, that command runs in the current view, even
  without focus. So ⌘, ⌘K and ⌘T behave like their menu items. Other keys go to the focused element;
  `window=` focuses DataBee first. `hotkeys` is empty, because DataBee has no global shortcuts.

## Limits

- The pickers (`PopUpButton`: the connection and database pickers, the Project page's rule forms) open
  Burrow's menu, whose rows carry no anchors, so a click opens it but cannot pick a row. Use the palette,
  commands or `type` instead.
- Tauri reports physical pixels, and the hook divides them by the window's scale factor. Coordinates are
  exact on one display, or on several displays that share a scale.
