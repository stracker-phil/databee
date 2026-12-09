# 0039. Every release gets a new version; a major one needs the owner's approval

## Status

Accepted (2026-11-11), implemented. Inherited from the family catalog (release-versions; reference:
TimeTracker ADRs 0043 and 0047).
2026-12-09: folded in 0038 (every release gets a new version, adopted from TimeTracker on 2026-11-05), whose
major bump for breaking changes this record replaced.

## Context

Every release build carried 0.1.0. Installs could not be told apart: `databee --version` printed the same
version before and after an update, and the owner could not see which build ran. Releases are built by
`bun run release`, by hand or at the end of a step (`.claude/skills/ship-step/SKILL.md`); most commits are
never released on their own. DataBee is a personal tool: its only consumers are the owner and the owner's own
scripts, so a major version signals breakage to nobody who needs the warning.

## Decision

- **Semantic versions, starting at 1.0.0**, the first release under this rule (after 0.1.0).
- **Every release takes a bump**: `bun run release major|minor|patch|X.Y.Z` (`scripts/release.sh`). A version
  only moves forward; a version with a tag `vX.Y.Z` is never built again. The script needs a clean working
  tree.
- **The version lives in** `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml` (and
  `src-tauri/Cargo.lock`); `version_is_the_same_in_cargo_tauri_config_and_package_json` in
  `src-tauri/src/lib.rs` keeps them equal.
- **Build first, then record**: the script writes the version, builds and installs (`scripts/install.sh`),
  then commits "Release X.Y.Z" and tags `vX.Y.Z` locally, never pushed. A failed build puts the version files
  back, so no version is used twice or skipped.
- **Debug builds** keep the version of the last release and are never released.
- **The bump.** The person releasing (or Claude in ship-step) reads `git log v<last>..HEAD`:
  - **minor**: new features, visible behavior, and changes that break existing use: a removed or changed CLI
    command, flag or output, `databee://` link, MCP tool or Stage API; a changed format of the config files,
    presets, projects or `keybindings.json` that old files no longer load in; a removed feature or command id.
  - **patch**: fixes, polish, performance and docs only.
  - **major**: only with the owner's explicit approval, asked before releasing; never chosen from the log alone.
- Rejected: semver's strict major for breakage (the 2026-11-05 rule: it signals breakage to consumers DataBee
  does not have, and the family moved away from it after TimeTracker released a major the owner did not
  want); one fixed version (installs can't be told apart); a build number or a date (says nothing about
  compatibility); deriving the bump from commit prefixes (the commit rules forbid prefixes,
  `.claude/rules/commits.md`); bumping in every commit (most commits aren't released).

## Consequences

- `databee --version` names the build that runs, and `git log v1.2.0..v1.3.0` lists what a release brought.
- Every release adds a commit and a tag to `main`; a release made at the end of a step follows the step's
  commit.
- `.claude/skills/ship-step/SKILL.md` picks minor or patch from the log and asks before a major;
  `scripts/release.sh` takes the bump it is given.
- The bump is a judgment from the log; a wrong one is fixed by the next release, never by moving a tag.
