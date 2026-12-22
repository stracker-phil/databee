# 0051. Process files DataBee keeps apart from the family template

## Status

Accepted (2026-12-15). Proposed 2026-12-09 for the Burrow adoption (step 07). The owner set Burrow as the
newer rule set: each entry whose difference follows from DataBee's job stays; the entries with no recorded
reason took the template's version (`.gitignore`, the spelling in `clean-up-code`, `scripts/install.sh`).
Changed (2026-12-15, Burrow 0.12.0): `clean-up-code` moved into the `burrow` plugin; DataBee uses
`burrow:clean-up-code` and keeps no copy.
Changed (2026-12-22, Burrow 0.14.1): the owner confirmed the differences found by the align audit.

## Context

The family template (the `burrow` plugin's `app-blueprint` skill, `templates/`) gives every app the same process
files. DataBee took most of them in step 07. The files below differ from the template beyond the app's name and
ids. Each difference either follows from DataBee's job (a database client tested against Docker servers, the
Stage module, presets) or has no recorded reason.

## Decision

DataBee keeps these files apart from the template:

- **`AGENTS.md`**: adds the Stage types and the command catalog to the generated files, Docker as an optional
  prerequisite, `bun run test:db` and the fixtures in Verify, what `bun run release` and `install.sh` do, and
  porting starters (Linux, Windows, presets). Why: DataBee's tests need database servers and its port notes
  name the Keychain, socket and presets.
- **`.claude/rules/demo-data.md`**: sites and orders instead of projects and tasks; the debug build starts with
  connections to the Docker fixtures (not a seed); the owner's databases are read-only and writes go to
  `wp_write` and `databee_test`; screenshots come from `scripts/dev/screenshot.sh`. Why: DataBee's demo data
  are servers, not a seed ([ADR 0028](0028-debug-build-is-a-separate-app-with-demo-data.md)).
- **`.claude/rules/rust-test-conventions.md`**: its paths name `server_tests.rs`, `test_support.rs` (a file,
  not a folder) and `dev/fixture.sql`. Why: where DataBee's server tests and fixtures live.
- **`.claude/agents/ci.md`**: the integration suite is `bun run test:db` on Docker (per test file or module
  filter), lint names the catalog drift check, "Docker down" counts as could-not-run. Why: the Docker fixtures.
- **`.claude/agents/review-code-cleanliness.md`**: DataBee's boundaries: no SQL or value parsing in the page,
  passwords only in `Secret`, writes only through plan, review and apply (ADR 0007, 0012), presets show stored
  names, colors only in `src/styles/schemes/` and `theme.css`, the named test seams. Why: DataBee's rules.
- **`.claude/agents/write-rust-unit-test.md`**: server tests against MariaDB and MySQL through
  `test_support::sessions`, write fixtures, `dev/fixture.sql`, the `real_data` exception, SQL asserted as
  full strings. Why: DataBee's data layer is a database client, not a store on temp folders.
- **`.claude/agents/write-ts-unit-test.md`**: DataBee's fixtures (`fixtures.ts`, `connectedStore`, the area
  fixture files), the Stage API mock, database examples. Why: names DataBee's test helpers.
- **`scripts/stop-app.sh`**: matches the template, plus a `running` helper and a comment that `databee mcp` and
  other CLI processes keep running. Why: the MCP server is a long-lived CLI process.
- **`scripts/release.sh`**: matches the template apart from the comment wording, which names
  [0039](0039-every-release-gets-a-new-version.md).
- **`scripts/create-signing-cert.sh`**: its last line asks for Keychain access per build instead of an
  Accessibility grant. Why: DataBee needs no Accessibility; the Keychain holds the saved passwords
  ([ADR 0029](0029-builds-are-signed-with-an-apple-development-certificate.md)).
- **`scripts/dev/launch.sh`**: a wider staleness check: it also watches `src-tauri/presets/` (compiled-in
  presets) and skips `test_support.rs`, `server_tests.rs` and `.DS_Store`. Why: a changed built-in preset needs
  a rebuild; test-only files do not.
- **`package.json` scripts**: lint also checks `src/stage/types.gen.ts` and `src/commands/catalog.gen.json`
  for drift; `test:db` recreates the Docker fixtures and runs the ignored tests without `real_data`. Why: the
  Stage module's types, the catalog generated for the page ([ADR 0036](0036-commands-live-in-a-rust-catalog.md)),
  and the server tests.
- **`src-tauri/tauri.conf.json`**: the CSP has no `style-src-elem`, because CodeMirror and `TableFocus.tsx`
  insert `<style>` elements ([ADR 0030](0030-hardened-runtime-strict-csp-no-navigation.md)); the main window
  is 1280×820 (min 800×500) with a transparent background, the `sidebar` vibrancy and `macOSPrivateApi`, and
  the traffic lights at 16/20 ([ADR 0035](0035-databee-keeps-its-own-look.md)). Why: the editor and DataBee's
  own look; the smaller minimum suits a data tool beside an editor (no reason recorded for the sizes).
- **`docs/testing.md`**: adds `test:db` and the Docker fixtures section and the detailed lint line. Why: the
  fixtures replace the demo seed.
- **`CLAUDE.md`** and **`.claude/rules/robustness.md`**: DataBee's audience, stack and ADRs; the rules for a tray, a
  SQLite store and subprocesses are left out, and writes to a database go through plan, review and apply. Why:
  DataBee has none of the three, and it writes to the user's databases.
- **`.claude/rules/stable-controls.md`**: names the Burrow hooks and what `scripts/dev/e2e.sh` checks in DataBee.
- **`.claude/rules/testing.md`**: server tests are `#[ignore]` tests on the Docker fixtures. Why: they need servers.
- **`.claude/skills/ship-step/SKILL.md`**: connects the debug app to a Docker fixture, names both generated type
  files and when the integration suite runs. Why: the fixtures and the Stage module.
- **`vite.config.ts`**: Vitest transforms `@burrow/ui` (`server.deps.inline`). Why: it ships TypeScript source.
- **`scripts/app-pids.sh`**: skips the CLI client subcommands. Why: `databee mcp` and a long query are CLI
  processes that outlive a check and must not be taken for the app.
- **`scripts/sign-app.sh`**: its comments and its ad-hoc note name the Keychain instead of Accessibility. Why:
  DataBee needs no Accessibility.

- Rejected: taking every template file as is (DataBee's tests, fixtures and Stage would lose their
  instructions); one ADR per file (many records for small differences).

## Consequences

- A Burrow upgrade compares these files with the template and keeps the entries listed here.
