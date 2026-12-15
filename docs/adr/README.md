# Architecture decision records

Each record (`NNNN-<slug>.md`, Nygard format: Status, Context, Decision, Consequences; start from
[0000-template.md](0000-template.md)) explains why, in at most a page; the docs pages explain how.

- One record per decision, always the current one. When a decision changes or gains an exception, update its
  record: the old choice moves to Rejected with the reason it was left, and Status gains a dated line saying
  what changed. The number stays; the title follows the decision. A new record is only for a new topic.
- Status is dated. The Decision names the alternatives it rejected.
- No record is superseded, amended or deprecated. The chains of earlier records were folded on 2026-12-09:
  each topic kept one number, the folded numbers (0008, 0017, 0031, 0038) are gone, and references point to
  the kept record.

Records taken from the family catalog (the `burrow` plugin's `app-blueprint` skill) say so under Status, with
the slug; they state the decision as it holds for DataBee. A record adopted from a sibling app (Taskboard,
Daybook, TimeTracker, Launcher) names the app and its record. The numbers in this table are DataBee's.

| No. | Title | Status |
|---|---|---|
| [0001](0001-rust-owns-the-logic.md) | Rust owns the logic, React only renders | Accepted (2026-10-15) |
| [0002](0002-ipc-in-api-files.md) | IPC only through `api.ts` files, one per module | Accepted (2026-10-15) |
| [0003](0003-errors-as-kinds.md) | Errors cross IPC as `{kind, message, code}` | Accepted (2026-10-15) |
| [0004](0004-passwords-in-secret.md) | Passwords live in `Secret` | Accepted (2026-10-15) |
| [0005](0005-own-single-instance-socket.md) | Own Unix-socket single-instance handoff | Accepted (2026-10-15) |
| [0006](0006-two-channels-per-connection.md) | Two channels per connection | Accepted (2026-10-15) |
| [0007](0007-plan-review-apply-undo.md) | Plan, review, apply in one transaction, undo | Accepted (2026-10-15) |
| [0009](0009-script-as-one-call.md) | A script runs as one multi-statement call | Accepted (2026-10-15) |
| [0010](0010-inline-tauri-plugins.md) | Optional features are inline Tauri plugins with one install line | Accepted (2026-10-16) |
| [0011](0011-database-trait-object.md) | Driver seam is a `Database` trait object with a `Dialect` value | Accepted (2026-10-16) |
| [0012](0012-plans-applied-by-id.md) | Planned changes are stored server-side and applied by id | Accepted (2026-10-16) |
| [0013](0013-session-extensions.md) | Per-session module data lives in `Session.ext` | Accepted (2026-10-16) |
| [0014](0014-generated-ipc-types.md) | TypeScript IPC types are generated from Rust with ts-rs | Accepted (2026-10-16) |
| [0015](0015-frontend-registries.md) | Frontend modules contribute through registries | Accepted (2026-10-16) |
| [0016](0016-module-settings-files.md) | Module settings live in the module's own JSON file | Accepted (2026-10-16) |
| [0018](0018-escaping-follows-sql-mode.md) | Value escaping follows the server's `sql_mode` | Accepted (2026-10-16) |
| [0019](0019-test-doubles-behind-test-util.md) | Test doubles ship behind a `test-util` feature | Accepted (2026-10-16) |
| [0020](0020-everything-is-rows.md) | Everything is rows: one workspace, Document and Rows views of one object | Accepted (2026-10-17) |
| [0021](0021-addresses.md) | Every view has an address | Accepted (2026-10-17) |
| [0022](0022-presets-and-projects.md) | Presets and projects instead of WordPress code | Accepted (2026-10-17) |
| [0023](0023-virtual-foreign-keys.md) | References are virtual foreign keys from four sources | Accepted (2026-10-17) |
| [0024](0024-color-schemes.md) | Color schemes are complete token sets; no color literal outside a scheme | Accepted (2026-10-17) |
| [0025](0025-standalone-mcp-server.md) | A standalone, read-only MCP server (`databee mcp`) | Accepted (2026-10-17) |
| [0026](0026-connection-health.md) | Connection health | Accepted (2026-10-20) |
| [0027](0027-table-live-check.md) | Table live check by per-row checksums | Accepted (2026-10-20) |
| [0028](0028-debug-build-is-a-separate-app-with-demo-data.md) | The debug build is a separate app with demo data | Accepted (2026-11-03) |
| [0029](0029-builds-are-signed-with-an-apple-development-certificate.md) | Builds are signed with an Apple Development certificate | Accepted (2026-11-03) |
| [0030](0030-hardened-runtime-strict-csp-no-navigation.md) | Hardened runtime, a strict CSP and no navigation | Accepted (2026-11-03) |
| [0032](0032-native-overlay-scrollbars.md) | Native overlay scrollbars | Accepted (2026-11-03) |
| [0033](0033-the-app-talks-only-to-hosts-the-user-configured.md) | The app talks only to hosts the user configured | Accepted (2026-11-03) |
| [0034](0034-reads-stay-in-the-store-not-tanstack-query.md) | Reads stay in the store, not TanStack Query | Rejected (2026-11-03) |
| [0035](0035-databee-keeps-its-own-look.md) | DataBee keeps its own look | Rejected (2026-11-03) |
| [0036](0036-commands-live-in-a-rust-catalog.md) | Commands live in a Rust catalog | Accepted (2026-11-03) |
| [0037](0037-closing-the-window-keeps-the-app-running.md) | Closing the window keeps the app running | Accepted (2026-11-03) |
| [0039](0039-every-release-gets-a-new-version.md) | Every release gets a new version; a major one needs the owner's approval | Accepted (2026-11-11) |
| [0040](0040-one-tooltip-host-per-window.md) | One tooltip host per window | Accepted (2026-11-12) |
| [0041](0041-motion-tokens-and-text-contrast.md) | Motion tokens and text contrast in every scheme | Accepted (2026-11-12) |
| [0042](0042-settings-is-a-searchable-window-one-key-per-command.md) | Settings is a window of its own that finds every row; one key per command | Accepted (2026-11-12); amended by [0052](0052-the-shortcuts-page-filters-removes-and-refuses.md) |
| [0043](0043-the-status-bar-stays.md) | The status bar stays | Accepted (2026-11-12) |
| [0044](0044-text-size-stays-two-pixel-sizes.md) | Text size stays two pixel sizes | Accepted (2026-11-12) |
| [0045](0045-pop-up-buttons-and-one-menu-panel.md) | Pop-up buttons and one menu panel | Accepted (2026-11-12) |
| [0046](0046-the-debug-seed-runs-once.md) | The debug seed runs once, no real-source switches | Accepted (2026-11-12) |
| [0047](0047-panics-unwind-and-background-loops-restart.md) | Panics unwind, and background loops restart after a panic | Accepted (2026-11-12) |
| [0048](0048-only-the-app-bundle.md) | Only the app bundle is built | Accepted (2026-11-12) |
| [0049](0049-outside-callers-never-write-on-their-own.md) | Outside callers never write on their own | Accepted (2026-11-27) |
| [0050](0050-the-cli-runs-read-only-sql-on-its-own.md) | The CLI runs read-only SQL in its own process | Accepted (2026-12-04) |
| [0051](0051-process-files-databee-keeps-apart-from-the-family-template.md) | Process files DataBee keeps apart from the family template | Accepted (2026-12-15) |
| [0052](0052-the-shortcuts-page-filters-removes-and-refuses.md) | The Shortcuts page filters, removes and refuses | Accepted (2026-12-09) |
| [0053](0053-databee-imports-burrow-ui-directly.md) | DataBee imports `@burrow/ui` directly | Accepted (2026-12-09) |
| [0054](0054-appearance-keeps-a-scheme-pop-up-and-no-system-accent.md) | Appearance keeps a scheme pop-up and no System accent | Accepted (2026-12-09) |
| [0055](0055-there-is-no-privacy-and-data-page.md) | There is no Privacy & Data page | Accepted (2026-12-09) |
| [0056](0056-the-page-formats-database-times-itself.md) | The page formats database times itself | Accepted (2026-12-09) |
| [0057](0057-the-sidebar-is-tinted-yellow.md) | The sidebar is tinted yellow | Accepted (2026-12-15) |
| [0058](0058-a-usage-log-from-burrow.md) | A usage log from Burrow | Accepted (2026-12-15) |
