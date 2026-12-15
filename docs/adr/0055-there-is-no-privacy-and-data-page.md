# 0055. There is no Privacy & Data page

## Status

Accepted (2026-12-09). Deviates from the family catalog (settings-window: the generic pages Appearance,
Shortcuts, Status, About, Privacy & Data).

## Context

The family's Privacy & Data page lists what an app keeps about its owner and offers to remove it. DataBee's
data folder holds settings, keybindings, saved connections and their slugs, projects, saved queries, the query
history, snapshots and the view state; passwords are in the Keychain. The databases it opens are the user's,
not DataBee's, and hold dummy data on local sites ([presets.md](../../.claude/rules/presets.md)).

## Decision

Settings has no Privacy & Data page. About's "Data" row opens the data folder (Show Data Folder), Help holds the
same, and data is removed where it is managed: a recent connection on the connect screen (asking first when
project rules, snapshots or recent objects go with it), a snapshot in its list, a project rule on the Project
page.

- Rejected: a Privacy & Data page with a "remove everything" action (it would list one folder that About
  already opens, and a wholesale delete of projects and saved queries is a loss nobody asked for);
  privacy features for the data shown (blurring, masking: the data is dummy data, presets rules).

## Consequences

- `docs/ux.md` → Settings names the exception.
- If DataBee ever keeps something about the owner beyond the data folder (usage, telemetry, a remote
  account), this record is revisited.
- Revisited (2026-12-15): the usage log ([0058](0058-a-usage-log-from-burrow.md)) keeps interaction ids in the
  log folder. Its two rows (Record usage, Show Usage Log) sit on the Status page beside the log level; the
  decision stands.
