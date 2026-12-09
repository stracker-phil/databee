# Sourced by scripts that start or stop DataBee. `app_pids path/to/databee` lists the app process ids of the
# release or the debug build, whichever the path names, wherever it runs from: a process named `databee`
# started by the bundle's binary, with any launch arguments (a connection URL, `--hidden`; a first `open`,
# `show` or `focus` becomes the app), except the CLI client subcommands in `clients`, which ask the running
# app or answer themselves and never become it. Only processes named `databee` count, so a shell whose command
# line merely mentions the path does not. `cli::tests` checks that every subcommand clap knows is either a
# client here or one of those that become the app.
app_pids() {
  local bundle='DataBee'
  [[ "$1" == *"DataBee (Debug).app/"* ]] && bundle='DataBee \(Debug\)'
  local clients='mcp|command|commands|quit|query|connections|status|help'
  local pid cmd found=1
  for pid in $(pgrep -x databee); do
    cmd=$(ps -o command= -p "$pid") || continue
    [[ "$cmd" =~ "^/.*/${bundle}\.app/Contents/MacOS/databee( |\$)" ]] || continue
    [[ "$cmd" =~ "/databee( -[^ ]+)* (${clients})( |\$)" ]] && continue
    echo "$pid"
    found=0
  done
  return $found
}
