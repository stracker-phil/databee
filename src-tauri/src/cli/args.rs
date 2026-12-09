use clap::{Parser, Subcommand};

use crate::connection::Secret;
use crate::store::settings::LogLevel;
use crate::terminal::Format;

#[derive(Parser, Debug)]
#[command(
    name = "databee",
    version,
    about = "Minimalistic SQL client",
    args_conflicts_with_subcommands = true,
    after_help = "Examples:\n  databee mysql://wp@127.0.0.1:3306/site --password-env DB_PASS\n  echo secret | databee -u wp -d site --password-stdin\n  databee --socket ~/Library/.../mysqld.sock -u root -d local\n  databee open databee://shop/site/wp_posts/42\n  databee open order 4711 --connection shop\n  databee command view.sidebar\n  databee show\n  databee status --json\n  databee query -c shop \"SELECT ID, post_title FROM wp_posts LIMIT 5\"\n  echo \"SHOW TABLES\" | databee query -c shop -d wordpress --format json\n  databee quit\n  claude mcp add databee -- databee mcp"
)]
pub(super) struct Args {
    #[command(subcommand)]
    pub(super) command: Option<CliCommand>,
    /// Connection URL: mysql://user[:password]@host[:port][/database][?socket=path].
    /// A password in the URL stays visible in the process list while this process runs the
    /// app; prefer --password-stdin or --password-env
    pub(super) url: Option<String>,
    /// Server host (default 127.0.0.1)
    #[arg(short = 'H', long)]
    pub(super) host: Option<String>,
    /// Server port (default from settings, usually 3306)
    #[arg(short = 'P', long)]
    pub(super) port: Option<u16>,
    /// Unix socket path, e.g. for Local or MAMP
    #[arg(short = 'S', long)]
    pub(super) socket: Option<String>,
    /// User name (default root)
    #[arg(short, long)]
    pub(super) user: Option<String>,
    /// Database to open
    #[arg(short, long, visible_alias = "db")]
    pub(super) database: Option<String>,
    /// Label shown in the UI
    #[arg(short, long)]
    pub(super) name: Option<String>,
    /// Password (visible in the process list; prefer --password-stdin or --password-env)
    #[arg(short, long, group = "pw", value_parser = parse_secret)]
    pub(super) password: Option<Secret>,
    /// Read the password from the first line of stdin
    #[arg(long, group = "pw")]
    pub(super) password_stdin: bool,
    /// Read the password from this environment variable
    #[arg(long, value_name = "VAR", group = "pw")]
    pub(super) password_env: Option<String>,
    /// Store the password in the macOS Keychain after a successful connect
    #[arg(long)]
    pub(super) save_password: bool,
    /// Log level for this run
    #[arg(long, value_enum)]
    pub(super) log_level: Option<LogLevel>,
    /// Start with the window hidden (scripts/install.sh restarts a hidden app this way); does nothing while
    /// DataBee runs
    #[arg(long)]
    pub(super) hidden: bool,
}

#[derive(Subcommand, Debug)]
pub(super) enum CliCommand {
    /// Open an address, or `<entity> <id>`, in the running DataBee
    Open {
        /// A databee:// address, or an entity name such as `order`
        target: String,
        /// The entity's key, when TARGET is an entity name
        id: Option<String>,
        /// Connection slug for `<entity> <id>` (default: the active connection)
        #[arg(short, long)]
        connection: Option<String>,
        /// Open without bringing DataBee to the front
        #[arg(long)]
        background: bool,
    },
    /// Serve a read-only MCP server on stdio (for Claude Code: `claude mcp add databee -- databee mcp`)
    Mcp,
    /// Run a command of the running DataBee by its id, e.g. `view.sidebar`
    Command {
        /// The command id, as `databee commands` lists it
        id: String,
    },
    /// List every command: id, title and default key
    Commands {
        /// Print the catalog as JSON
        #[arg(long)]
        json: bool,
    },
    /// Show the window, starting DataBee if it isn't running
    Show,
    /// Bring DataBee to the front, starting it if it isn't running (same as `show`)
    Focus,
    /// Quit the running DataBee
    Quit,
    /// Run read-only SQL (SELECT, SHOW, DESCRIBE, EXPLAIN, WITH … SELECT) and print the rows; works
    /// without the app
    Query {
        /// The SQL; read from stdin when left out or `-`
        sql: Option<String>,
        /// Connection slug, as `databee connections` lists them (default: the active tab's)
        #[arg(short, long)]
        connection: Option<String>,
        /// Database to run in (default: the active tab's when its connection is used, else the
        /// connection's own)
        #[arg(short, long, visible_alias = "db")]
        database: Option<String>,
        /// At most this many rows per result (default 200, at most 1000)
        #[arg(short, long)]
        limit: Option<u32>,
        /// Output format (default: table in a terminal, tsv in a pipe)
        #[arg(short, long, value_enum)]
        format: Option<Format>,
    },
    /// List the saved connections: slug, name, host, port and default database
    Connections {
        /// Print them as JSON
        #[arg(long)]
        json: bool,
    },
    /// Whether DataBee runs and its window shows
    Status {
        /// Print `{"running": …, "windowVisible": …}`
        #[arg(long)]
        json: bool,
    },
}

fn parse_secret(raw: &str) -> Result<Secret, std::convert::Infallible> {
    Ok(Secret::new(raw))
}
