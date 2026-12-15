---
name: ship-step
description: Finish a development step in DataBee - clean up and review the code, run tests and lint through the ci agent, build and launch the app, then commit. Use at the end of every feature or change.
---

1. Run the `burrow:clean-up-code` skill on the uncommitted changes.
2. Spawn one `review-code-cleanliness` agent per changed source file (`review CHANGES in <file>`), in
   parallel. Apply the findings that hold; weigh the `Consider` questions and mention open ones in the report.
   Read the diff once against `.claude/rules/robustness.md`: a new command (async when it does I/O?), a new
   lock, timer, subprocess, file write, log line, link action, key handler, store read or draft field.
3. Run `cargo fmt --manifest-path src-tauri/Cargo.toml`, then spawn the `ci` agent for "All unit tests", then
   "Lint" (one after the other: both regenerate `src/api/types.gen.ts` and `src/stage/types.gen.ts`, and two
   runs at once corrupt them; start neither while an edit is still in flight). If the change touches `db/`,
   `rules/`, `document/` or another module with `server_tests`, also run "Integration" (needs Docker). Fix
   failures (test fixes go back to the `write-*-unit-test` agent) and run `ci` again until green.
4. `bun run build:app`, then `scripts/dev/launch.sh [args]` (flags or what the app starts with, such as a
   `mysql://` address; a CLI client subcommand such as `query` or `connections` never becomes the app,
   `scripts/app-pids.sh`). This restarts the debug app on the user's terminal screen without taking focus;
   never use `bun run app` or `open` (they steal focus on the user's other screen). The debug app is never
   installed: call its CLI by path (`src-tauri/target/debug/bundle/macos/DataBee (Debug).app/Contents/MacOS/databee`),
   not `databee`. Connect via CLI args, e.g. the Docker fixture
   (`docker compose -f dev/docker-compose.yml up -d --wait`):
   `scripts/dev/launch.sh mysql://root:root@127.0.0.1:33306/wp_test` (`wp_write` for writes). The debug app
   runs on demo data only, never on the user's own sites (ADR 0028).
   Drive the UI with `scripts/dev/js.sh '<js>'` (fire-and-forget; wrap code in an IIFE, the store is
   `window.databee`) and check it with `scripts/dev/screenshot.sh <png> [--overlay]`. Never use AppleScript
   clicks or keystrokes; they need focus. For UI changes, click every new or changed control twice and check
   nothing beside it moved (`.claude/rules/stable-controls.md`), and run `scripts/dev/e2e.sh` on the fixture:
   it fails when the sidebar, toolbar, main area, first grid row or a clicked control moved. When the checks
   are done, quit the debug app fully (`scripts/stop-app.sh` with the CLI path above). Where the debug build
   replaces a real path with a stand-in (passwords in memory instead of the Keychain), say in the report that
   the release path was covered by tests only.
5. Update the affected `docs/` page if behavior, commands, files or extension points changed (a new module
   goes into the repository map in `docs/architecture.md`; a new timer into its timer list); add an ADR for a
   new decision, or update the ADR of one that changed (`docs/adr/README.md`). Check that no real data slipped
   into code, docs or screenshots (`.claude/rules/demo-data.md`).
6. Stage the step's files by path (check `git status` for stray files), then commit following
   `.claude/rules/commits.md`. Never push. Then update `docs/plan/` (`.claude/rules/plan.md`): set the
   step to DONE, delete its file, and add what the owner should see to `review.md`.
7. Choose the bump from `git log v<last>..HEAD` (`git describe --tags --abbrev=0` names the last; with no
   tag yet, release `1.0.0`) per ADR 0039: minor for new features, visible behavior and changes that break
   existing use, patch otherwise. Major only with the owner's explicit approval, asked first. Output another
   app or script reads (`databee commands --json`, `databee query -f json`, their arguments) stays compatible:
   a new field is fine; renaming, removing or retyping a field or changing an argument needs the owner's
   approval, asked first, and goes into the report with what the reader has to change.
   Run `bun run release major|minor|patch` (or `bun run release 1.0.0`; in the background, it takes minutes):
   `scripts/install.sh` installs the release build as `~/Applications/DataBee.app` and `databee`, and
   restarts the release app if it runs, so the user's app always matches the last commit; then the script
   commits "Release X.Y.Z" and tags `vX.Y.Z` (never pushed).
8. If this step added an ADR that other apps of the family could share, name it in the report as a catalog
   candidate for a Burrow session (the `burrow` plugin's `app-blueprint` skill, mode `record`); never edit the
   catalog from here.
9. Report to the user: what changed, the `ci` summary, open review questions, what was checked in the running
   app and what by tests only, any step that was skipped and why, the open items of `docs/plan/review.md`,
   that the debug app was quit, and that the release app was installed with its new version.
