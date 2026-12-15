# The plan folder

`docs/plan/` (gitignored) holds the work still to do, nothing else. It is a working folder, not a record:
what was done is in git, what stays true about the app is in `docs/` and the ADRs.

## Layout

- `README.md`: the plan's goal in a few lines and a table of the steps with their status
  (`| 03 | Settings window | WORKING |`): PENDING until a session starts it, WORKING while it is in
  development, DONE once it is committed. Only one step is WORKING at a time.
- `NN-<slug>.md`, one per pending or in-progress step (`03-settings-window.md`): what it builds, the files
  it touches, the tests that change, what to check in the running app. A step starts from the last commit
  and leaves what the next step needs in that step's file, so any session can pick it up.
- `review.md`: what the owner should see at the end, one line each: open questions, decisions taken on
  their behalf, what was checked by tests only, catalog candidates.
- `hand-checks.md`: what to check by hand in the running app before the last step (both appearance modes,
  hover and pressed states, native menus, a ticking tray, release-only paths, links, a covered window);
  every adoption, upgrade or alignment plan starts it from the template, and a checked line is deleted.
- `input/`: material from the owner that pending steps work from (a spec, mockups, screenshots).

## Keeping it small

- When a session starts a step, it sets the step to WORKING. When the step is committed: set it to DONE,
  delete its step file, and move anything a later step needs into that step's file. What stays true about
  the app goes into `docs/` or an ADR in the step's commit, never into the plan.
- An item in `review.md` goes once the owner has seen or answered it; an answer that changes the app
  becomes a step or an ADR.
- A file in `input/` goes when no pending step refers to it, after anything still true about the app has
  moved to `docs/`.
- One plan at a time: new work joins the open step list. When the last step is DONE and `review.md` is
  empty, empty the folder.
- No dated reports, status lines or logs of what happened: the plan says what is left.
