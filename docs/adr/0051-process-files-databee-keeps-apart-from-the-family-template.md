# 0051. Process files DataBee keeps apart from the family template

## Status

Proposed (2026-12-09). Lists the "Confirm" files of the Burrow adoption (step 07): the owner accepts or rejects
each entry; a rejected entry becomes a step that takes the template's version.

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
- **`.gitignore`**: the same entries; `docs/plan/` sits in a later block with another comment. No reason
  recorded; candidate to take the template.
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
- **`.claude/skills/clean-up-code/SKILL.md`**: "dialogue" for "dialog", and the 400-line rule excludes inline
  `mod tests` blocks explicitly. Why: Rust modules keep their tests inline; the spelling has no reason
  recorded, candidate to take the template.
- **`scripts/install.sh`**: the same steps, written with `$1` instead of `REPLACE_CLI` and one combined
  "installed" message. No reason recorded; candidate to take the template.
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
- **`docs/testing.md`**: adds `test:db` and the Docker fixtures section, the detailed lint line, and the
  driving and signing scripts in one table; it has no separate Demo data or Signing sections. Why: the
  fixtures replace the demo seed; the layout difference has no reason recorded, candidate to take the
  template's sections.

- Rejected: taking every template file as is (DataBee's tests, fixtures and Stage would lose their
  instructions); one ADR per file (sixteen records for small differences).

## Consequences

- A Burrow upgrade compares these files with the template and keeps the entries listed here.
- Entries marked "candidate to take the template" are taken once the owner says so.
