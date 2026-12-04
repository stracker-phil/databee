use std::io::BufRead;

use clap::{CommandFactory, Parser, Subcommand};

mod connection_url;

use crate::address::{Address, SCHEME};
use crate::bus;
use crate::connection::{ConnectionSpec, Secret};
use crate::ipc::IpcMessage;
use crate::store::settings::LogLevel;
use crate::terminal::{Format, QueryCommand};

const DEFAULT_HOST: &str = "127.0.0.1";
const DEFAULT_USER: &str = "root";

#[derive(Parser, Debug)]
#[command(
    name = "databee",
    version,
    about = "Minimalistic SQL client",
    args_conflicts_with_subcommands = true,
    after_help = "Examples:\n  databee mysql://wp@127.0.0.1:3306/site --password-env DB_PASS\n  echo secret | databee -u wp -d site --password-stdin\n  databee --socket ~/Library/.../mysqld.sock -u root -d local\n  databee open databee://shop/site/wp_posts/42\n  databee open order 4711 --connection shop\n  databee command view.sidebar\n  databee show\n  databee status --json\n  databee query -c shop \"SELECT ID, post_title FROM wp_posts LIMIT 5\"\n  echo \"SHOW TABLES\" | databee query -c shop -d wordpress --format json\n  databee quit\n  claude mcp add databee -- databee mcp"
)]
struct Args {
    #[command(subcommand)]
    command: Option<CliCommand>,
    /// Connection URL: mysql://user[:password]@host[:port][/database][?socket=path].
    /// A password in the URL stays visible in the process list while this process runs the
    /// app; prefer --password-stdin or --password-env
    url: Option<String>,
    /// Server host (default 127.0.0.1)
    #[arg(short = 'H', long)]
    host: Option<String>,
    /// Server port (default from settings, usually 3306)
    #[arg(short = 'P', long)]
    port: Option<u16>,
    /// Unix socket path, e.g. for Local or MAMP
    #[arg(short = 'S', long)]
    socket: Option<String>,
    /// User name (default root)
    #[arg(short, long)]
    user: Option<String>,
    /// Database to open
    #[arg(short, long, visible_alias = "db")]
    database: Option<String>,
    /// Label shown in the UI
    #[arg(short, long)]
    name: Option<String>,
    /// Password (visible in the process list; prefer --password-stdin or --password-env)
    #[arg(short, long, group = "pw", value_parser = parse_secret)]
    password: Option<Secret>,
    /// Read the password from the first line of stdin
    #[arg(long, group = "pw")]
    password_stdin: bool,
    /// Read the password from this environment variable
    #[arg(long, value_name = "VAR", group = "pw")]
    password_env: Option<String>,
    /// Store the password in the macOS Keychain after a successful connect
    #[arg(long)]
    save_password: bool,
    /// Log level for this run
    #[arg(long, value_enum)]
    log_level: Option<LogLevel>,
    /// Start with the window hidden (scripts/install.sh restarts a hidden app this way); does nothing while
    /// DataBee runs
    #[arg(long)]
    hidden: bool,
}

#[derive(Subcommand, Debug)]
enum CliCommand {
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

/// A connection request from the command line, including its password if one was given.
#[derive(Debug, Clone)]
#[cfg_attr(test, derive(PartialEq))]
pub struct Launch {
    pub spec: ConnectionSpec,
    pub password: Option<Secret>,
    pub save_password: bool,
}

#[derive(Debug)]
#[cfg_attr(test, derive(PartialEq))]
pub enum CliOutcome {
    Run {
        launch: Option<Launch>,
        log_level: Option<LogLevel>,
        hidden: bool,
    },
    /// `--help` / `--version`: print and exit without starting the app.
    Exit { message: String },
    /// A subcommand for the running app (`open`, `command`).
    Remote { message: IpcMessage },
    /// `databee mcp`: serve MCP on stdio instead of starting the app.
    Mcp,
    /// `databee quit`: sent one-way, since the app exits before it could reply.
    Quit,
    /// `databee status`: asks the running app, answers itself when none runs.
    Status { json: bool },
    /// `databee query`: runs read-only SQL in this process and prints the rows.
    Query(QueryCommand),
    /// `databee connections`: lists the saved connections without asking the app.
    Connections { json: bool },
}

/// Parses the full argv (including the program name).
/// `env` looks up environment variables; `stdin` is read only with `--password-stdin`.
pub fn parse<I, S>(
    args: I,
    default_port: u16,
    stdin: &mut dyn BufRead,
    env: &dyn Fn(&str) -> Option<String>,
) -> Result<CliOutcome, String>
where
    I: IntoIterator<Item = S>,
    S: Into<std::ffi::OsString> + Clone,
{
    let args = match Args::try_parse_from(args) {
        Ok(args) => args,
        Err(e) => {
            return match e.kind() {
                clap::error::ErrorKind::DisplayHelp | clap::error::ErrorKind::DisplayVersion => {
                    Ok(CliOutcome::Exit {
                        message: e.to_string(),
                    })
                }
                _ => Err(error_line(&e)),
            };
        }
    };
    if let Some(command) = args.command {
        return subcommand_outcome(command, stdin);
    }
    let log_level = args.log_level;
    let hidden = args.hidden;
    let launch = build_launch(args, default_port, stdin, env)?;
    Ok(CliOutcome::Run {
        launch,
        log_level,
        hidden,
    })
}

/// Clap's message without its `error:` prefix and usage lines; `help_for` prints the full help.
fn error_line(e: &clap::Error) -> String {
    let text = e.to_string();
    let text = text.strip_prefix("error: ").unwrap_or(&text);
    let end = ["\n\nUsage:", "\n\nFor more information"]
        .iter()
        .filter_map(|marker| text.find(marker))
        .min()
        .unwrap_or(text.len());
    text[..end].trim_end().to_string()
}

/// The help of the subcommand that `args` names, else the top-level help.
pub fn help_for<I, S>(args: I) -> String
where
    I: IntoIterator<Item = S>,
    S: Into<std::ffi::OsString>,
{
    let mut command = Args::command();
    command.build();
    let words: Vec<String> = args
        .into_iter()
        .skip(1)
        .filter_map(|arg| arg.into().into_string().ok())
        .collect();
    let subcommand = words.iter().find_map(|word| {
        command
            .get_subcommands()
            .find(|sub| sub.get_name() == word)
            .map(|sub| sub.get_name().to_string())
    });
    match subcommand.and_then(|name| command.find_subcommand_mut(&name).cloned()) {
        Some(mut sub) => sub.render_help().to_string(),
        None => command.render_help().to_string(),
    }
}

fn subcommand_outcome(command: CliCommand, stdin: &mut dyn BufRead) -> Result<CliOutcome, String> {
    let message = match command {
        CliCommand::Open {
            target,
            id,
            connection,
            background,
        } => {
            let address = match id {
                Some(id) => entity_target(&target, &id)?,
                None => address_target(target, connection.is_some())?,
            };
            IpcMessage::Open {
                address,
                connection,
                focus: !background,
            }
        }
        CliCommand::Command { id } => {
            if bus::find(&id).is_none() {
                return Err(format!("No command {id}; `databee commands` lists them"));
            }
            IpcMessage::Command { id }
        }
        CliCommand::Commands { json } => {
            let message = if json {
                bus::catalog::catalog_json()
            } else {
                bus::catalog::catalog_text()
            };
            return Ok(CliOutcome::Exit { message });
        }
        CliCommand::Show | CliCommand::Focus => {
            return Ok(CliOutcome::Run {
                launch: None,
                log_level: None,
                hidden: false,
            });
        }
        CliCommand::Mcp => return Ok(CliOutcome::Mcp),
        CliCommand::Quit => return Ok(CliOutcome::Quit),
        CliCommand::Status { json } => return Ok(CliOutcome::Status { json }),
        CliCommand::Query {
            sql,
            connection,
            database,
            limit,
            format,
        } => {
            return Ok(CliOutcome::Query(QueryCommand {
                sql: query_sql(sql, stdin)?,
                connection,
                database,
                limit,
                format,
            }));
        }
        CliCommand::Connections { json } => return Ok(CliOutcome::Connections { json }),
    };
    Ok(CliOutcome::Remote { message })
}

/// The SQL argument, or all of stdin when it is left out or `-`.
fn query_sql(sql: Option<String>, stdin: &mut dyn BufRead) -> Result<String, String> {
    let sql = match sql.filter(|s| s != "-") {
        Some(sql) => sql,
        None => {
            let mut sql = String::new();
            stdin
                .read_to_string(&mut sql)
                .map_err(|e| format!("Cannot read SQL from stdin: {e}"))?;
            sql
        }
    };
    if sql.trim().is_empty() {
        return Err("No SQL: pass it as an argument or on stdin".into());
    }
    Ok(sql)
}

fn address_target(target: String, has_connection: bool) -> Result<String, String> {
    if !target.starts_with(SCHEME) {
        return Err(format!(
            "Expected a {SCHEME} address or `<entity> <id>`, got `{target}`"
        ));
    }
    if has_connection {
        return Err(
            "--connection applies to `<entity> <id>`; an address names its own connection".into(),
        );
    }
    Address::parse(&target).map_err(|e| e.to_string())?;
    Ok(target)
}

/// `<entity> <id>` as the shorthand the app resolves.
fn entity_target(entity: &str, id: &str) -> Result<String, String> {
    let id = id.trim();
    if entity.starts_with(SCHEME) {
        return Err(format!("An address takes no id: {entity} {id}"));
    }
    if entity.contains(char::is_whitespace) || id.is_empty() {
        return Err(format!("Expected `<entity> <id>`, got `{entity} {id}`"));
    }
    Ok(format!("{entity} {id}"))
}

fn build_launch(
    args: Args,
    default_port: u16,
    stdin: &mut dyn BufRead,
    env: &dyn Fn(&str) -> Option<String>,
) -> Result<Option<Launch>, String> {
    let from_url = match &args.url {
        Some(raw) => Some(connection_url::parse_url(raw)?),
        None => None,
    };
    let wants_connection = from_url.is_some()
        || args.host.is_some()
        || args.port.is_some()
        || args.socket.is_some()
        || args.user.is_some()
        || args.database.is_some()
        || args.name.is_some()
        || args.password.is_some()
        || args.password_stdin
        || args.password_env.is_some();
    if !wants_connection {
        return Ok(None);
    }
    let (url_spec, url_password) = from_url.unwrap_or_default();

    let spec = ConnectionSpec {
        name: args.name,
        host: args
            .host
            .or(url_spec.host)
            .unwrap_or_else(|| DEFAULT_HOST.into()),
        port: args.port.or(url_spec.port).unwrap_or(default_port),
        socket: args.socket.or(url_spec.socket),
        user: args
            .user
            .or(url_spec.user)
            .unwrap_or_else(|| DEFAULT_USER.into()),
        database: args.database.or(url_spec.database),
    };

    let password = if args.password.is_some() {
        args.password
    } else if args.password_stdin {
        Some(read_password_line(stdin)?)
    } else if let Some(var) = args.password_env {
        Some(Secret::new(env(&var).ok_or_else(|| {
            format!("Environment variable {var} is not set")
        })?))
    } else {
        url_password
    };

    Ok(Some(Launch {
        spec,
        password,
        save_password: args.save_password,
    }))
}

fn parse_secret(raw: &str) -> Result<Secret, std::convert::Infallible> {
    Ok(Secret::new(raw))
}

fn read_password_line(stdin: &mut dyn BufRead) -> Result<Secret, String> {
    let mut line = String::new();
    let read = stdin
        .read_line(&mut line)
        .map_err(|e| format!("Cannot read password from stdin: {e}"))?;
    if read == 0 {
        return Err("--password-stdin was given but stdin is empty".into());
    }
    let line = line.strip_suffix('\n').unwrap_or(&line);
    Ok(Secret::new(line.strip_suffix('\r').unwrap_or(line)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(args: &[&str]) -> Result<CliOutcome, String> {
        run_with(args, "", &|_| None)
    }

    fn run_with(
        args: &[&str],
        stdin: &str,
        env: &dyn Fn(&str) -> Option<String>,
    ) -> Result<CliOutcome, String> {
        let argv = std::iter::once("databee").chain(args.iter().copied());
        parse(argv, 3306, &mut stdin.as_bytes(), env)
    }

    fn launch(args: &[&str]) -> Launch {
        match run(args).unwrap() {
            CliOutcome::Run {
                launch: Some(l), ..
            } => l,
            other => panic!("expected a launch, got {other:?}"),
        }
    }

    fn assert_bare_error(message: &str, args: &[&str]) {
        for stripped in ["error:", "Usage:", "For more information"] {
            assert!(
                !message.contains(stripped),
                "{args:?} left {stripped:?} in {message:?}"
            );
        }
    }

    #[test]
    fn unknown_flags_name_the_flag_without_clap_boilerplate() {
        for (args, flag) in [
            (&["query", "--bogus"][..], "--bogus"),
            (&["--nope"][..], "--nope"),
        ] {
            let message = run(args).unwrap_err();
            assert!(message.contains(flag), "{args:?}: {message:?}");
            assert_bare_error(&message, args);
        }
    }

    #[test]
    fn invalid_option_value_names_the_value_without_clap_boilerplate() {
        let args = ["query", "-f", "xml", "SELECT"];
        let message = run(&args).unwrap_err();
        assert!(message.contains("xml"), "{message:?}");
        assert_bare_error(&message, &args);
    }

    #[test]
    fn mistyped_subcommand_is_neither_a_command_nor_a_url() {
        assert_eq!(
            run(&["quiet"]).unwrap_err(),
            "`quiet` is neither a command nor a connection URL"
        );
    }

    #[test]
    fn help_for_a_subcommand_is_that_subcommands_help() {
        for (args, about, usage) in [
            (
                &["databee", "query", "--bogus"][..],
                "Run read-only SQL",
                "Usage: databee query",
            ),
            (
                &["databee", "open", "--nope"][..],
                "Open an address",
                "Usage: databee open",
            ),
            (
                &["databee", "command"][..],
                "Run a command of the running DataBee",
                "Usage: databee command",
            ),
        ] {
            let help = help_for(args.iter().copied());
            assert!(help.starts_with(about), "{args:?}: {help}");
            assert!(help.contains(usage), "{args:?}: {help}");
            assert!(!help.contains("Commands:"), "{args:?}: {help}");
        }
    }

    #[test]
    fn help_for_without_a_known_subcommand_is_the_top_level_help() {
        for args in [&["databee", "quiet"][..], &["databee"][..]] {
            let help = help_for(args.iter().copied());
            assert!(
                help.contains("Usage: databee [OPTIONS] [URL]"),
                "{args:?}: {help}"
            );
            assert!(help.contains("Commands:"), "{args:?}: {help}");
        }
    }

    #[test]
    fn no_arguments_starts_without_connection() {
        assert_eq!(
            run(&[]).unwrap(),
            CliOutcome::Run {
                launch: None,
                log_level: None,
                hidden: false
            }
        );
    }

    #[test]
    fn show_and_focus_parse_like_a_bare_launch() {
        for command in ["show", "focus"] {
            assert_eq!(
                run(&[command]).unwrap(),
                CliOutcome::Run {
                    launch: None,
                    log_level: None,
                    hidden: false
                },
                "{command}"
            );
        }
    }

    #[test]
    fn hidden_flag_starts_the_app_with_the_window_hidden() {
        assert_eq!(
            run(&["--hidden"]).unwrap(),
            CliOutcome::Run {
                launch: None,
                log_level: None,
                hidden: true
            }
        );
    }

    #[test]
    fn hidden_flag_combines_with_a_connection_url() {
        let CliOutcome::Run {
            launch: Some(l),
            hidden,
            ..
        } = run(&["--hidden", "mysql://wp@db.local/site"]).unwrap()
        else {
            panic!("expected a launch")
        };
        assert!(hidden);
        assert_eq!(l.spec.host, "db.local");
        assert_eq!(l.spec.database.as_deref(), Some("site"));
    }

    #[test]
    fn a_connection_url_alone_does_not_hide_the_window() {
        let CliOutcome::Run { hidden, .. } = run(&["mysql://wp@db.local/site"]).unwrap() else {
            panic!("expected a run")
        };
        assert!(!hidden);
    }

    #[test]
    fn status_subcommand_asks_the_running_app_for_its_state() {
        for (args, json) in [(&["status"][..], false), (&["status", "--json"], true)] {
            assert_eq!(run(args).unwrap(), CliOutcome::Status { json }, "{args:?}");
        }
    }

    #[test]
    fn url_provides_all_connection_parts() {
        let l = launch(&["mysql://wp:s%40cret@db.local:3307/site"]);
        assert_eq!(l.spec.host, "db.local");
        assert_eq!(l.spec.port, 3307);
        assert_eq!(l.spec.user, "wp");
        assert_eq!(l.spec.database.as_deref(), Some("site"));
        assert_eq!(l.password, Some(Secret::new("s@cret")));
    }

    #[test]
    fn flags_override_url_parts() {
        let l = launch(&["mysql://wp@db.local/site", "-d", "shop", "-P", "33306"]);
        assert_eq!(l.spec.database.as_deref(), Some("shop"));
        assert_eq!(l.spec.port, 33306);
        assert_eq!(l.spec.host, "db.local");
    }

    #[test]
    fn missing_parts_use_defaults() {
        let l = launch(&["-d", "site"]);
        assert_eq!(l.spec.host, "127.0.0.1");
        assert_eq!(l.spec.port, 3306);
        assert_eq!(l.spec.user, "root");
        assert_eq!(l.password, None);
    }

    #[test]
    fn socket_can_come_from_flag_or_url() {
        assert_eq!(
            launch(&["-S", "/tmp/mysql.sock"]).spec.socket.as_deref(),
            Some("/tmp/mysql.sock")
        );
        assert_eq!(
            launch(&["mysql://root@localhost/local?socket=/tmp/m.sock"])
                .spec
                .socket
                .as_deref(),
            Some("/tmp/m.sock")
        );
    }

    #[test]
    fn password_is_read_from_first_stdin_line() {
        let outcome = run_with(
            &["-u", "wp", "--password-stdin"],
            "pa ss\nignored\n",
            &|_| None,
        );
        let CliOutcome::Run {
            launch: Some(l), ..
        } = outcome.unwrap()
        else {
            panic!()
        };
        assert_eq!(l.password, Some(Secret::new("pa ss")));
    }

    #[test]
    fn password_is_read_from_named_env_var() {
        let env = |k: &str| (k == "DB_PASS").then(|| "envpw".to_string());
        let CliOutcome::Run {
            launch: Some(l), ..
        } = run_with(&["-u", "wp", "--password-env", "DB_PASS"], "", &env).unwrap()
        else {
            panic!()
        };
        assert_eq!(l.password, Some(Secret::new("envpw")));
    }

    #[test]
    fn unset_password_env_var_is_an_error() {
        let err = run(&["-u", "wp", "--password-env", "NOPE"]).unwrap_err();
        assert!(err.contains("NOPE"));
    }

    #[test]
    fn explicit_password_flag_beats_url_password() {
        let l = launch(&["mysql://wp:urlpw@h/db", "-p", "flagpw"]);
        assert_eq!(l.password, Some(Secret::new("flagpw")));
    }

    #[test]
    fn password_sources_are_mutually_exclusive() {
        let pairs: [&[&str]; 3] = [
            &["-p", "x", "--password-stdin"],
            &["-p", "x", "--password-env", "V"],
            &["--password-stdin", "--password-env", "V"],
        ];
        for args in pairs {
            assert!(run(args).is_err(), "{args:?}");
        }
    }

    #[test]
    fn ipv6_url_host_is_kept_without_brackets() {
        let l = launch(&["mysql://u@[::1]:3307/db"]);
        assert_eq!(l.spec.host, "::1");
        assert_eq!(l.spec.port, 3307);
    }

    #[test]
    fn mariadb_scheme_is_accepted() {
        let l = launch(&["mariadb://u@h/db"]);
        assert_eq!(l.spec.host, "h");
        assert_eq!(l.spec.database.as_deref(), Some("db"));
    }

    #[test]
    fn invalid_percent_encoding_in_url_is_an_error() {
        let err = run(&["mysql://u:%ff@h/db"]).unwrap_err();
        assert!(err.contains("percent-encoding"), "{err}");
    }

    #[test]
    fn empty_url_user_falls_back_to_root() {
        assert_eq!(launch(&["mysql://@h/db"]).spec.user, "root");
    }

    #[test]
    fn password_stdin_with_empty_stdin_is_an_error() {
        let err = run_with(&["--password-stdin"], "", &|_| None).unwrap_err();
        assert!(err.contains("stdin"), "{err}");
    }

    #[test]
    fn crlf_is_stripped_from_the_stdin_password() {
        let CliOutcome::Run {
            launch: Some(l), ..
        } = run_with(&["--password-stdin"], "pw\r\n", &|_| None).unwrap()
        else {
            panic!()
        };
        assert_eq!(l.password, Some(Secret::new("pw")));
    }

    #[test]
    fn name_flag_is_carried_into_the_spec() {
        assert_eq!(
            launch(&["-n", "Shop", "-d", "db"]).spec.name.as_deref(),
            Some("Shop")
        );
    }

    #[test]
    fn save_password_flag_is_carried() {
        assert!(launch(&["-d", "db", "--save-password"]).save_password);
        assert!(!launch(&["-d", "db"]).save_password);
    }

    #[test]
    fn port_flag_alone_requests_a_connection() {
        let l = launch(&["-P", "3307"]);
        assert_eq!(l.spec.port, 3307);
        assert_eq!(l.spec.host, "127.0.0.1");
    }

    #[test]
    fn empty_socket_query_is_no_socket() {
        assert_eq!(launch(&["mysql://u@h/db?socket="]).spec.socket, None);
    }

    #[test]
    fn host_flag_overrides_url_host() {
        assert_eq!(
            launch(&["mysql://u@h/db", "-H", "other"]).spec.host,
            "other"
        );
    }

    #[test]
    fn password_env_beats_url_password() {
        let env = |k: &str| (k == "V").then(|| "envpw".to_string());
        let CliOutcome::Run {
            launch: Some(l), ..
        } = run_with(&["mysql://u:urlpw@h/db", "--password-env", "V"], "", &env).unwrap()
        else {
            panic!()
        };
        assert_eq!(l.password, Some(Secret::new("envpw")));
    }

    #[test]
    fn url_path_with_several_segments_is_rejected() {
        assert!(run(&["mysql://h/db/extra"]).is_err());
    }

    #[test]
    fn unsupported_scheme_is_rejected() {
        let err = run(&["postgres://u@h/db"]).unwrap_err();
        assert!(err.contains("postgres"));
    }

    #[test]
    fn help_and_version_exit_without_launching() {
        assert!(matches!(run(&["--help"]).unwrap(), CliOutcome::Exit { .. }));
        assert!(matches!(
            run(&["--version"]).unwrap(),
            CliOutcome::Exit { .. }
        ));
    }

    fn remote(args: &[&str]) -> IpcMessage {
        match run(args).unwrap() {
            CliOutcome::Remote { message } => message,
            other => panic!("expected a remote message, got {other:?}"),
        }
    }

    fn open(address: &str, connection: Option<&str>, focus: bool) -> IpcMessage {
        IpcMessage::Open {
            address: address.into(),
            connection: connection.map(Into::into),
            focus,
        }
    }

    #[test]
    fn positional_connection_url_still_starts_the_app() {
        let outcome = run(&["mysql://wp@h/db"]).unwrap();
        assert!(matches!(
            outcome,
            CliOutcome::Run {
                launch: Some(_),
                ..
            }
        ));
    }

    #[test]
    fn open_with_an_address_sends_it_and_focuses() {
        let address = "databee://shop/site/wp_posts/42";
        assert_eq!(remote(&["open", address]), open(address, None, true));
    }

    #[test]
    fn open_with_entity_and_id_joins_them_into_one_address() {
        assert_eq!(
            remote(&["open", "order", "4711"]),
            open("order 4711", None, true)
        );
    }

    #[test]
    fn connection_flag_sets_the_connection_in_both_spellings() {
        for flag in ["-c", "--connection"] {
            assert_eq!(
                remote(&["open", "order", "4711", flag, "shop"]),
                open("order 4711", Some("shop"), true),
                "{flag}"
            );
        }
    }

    #[test]
    fn background_flag_opens_without_focus() {
        assert_eq!(
            remote(&["open", "order", "4711", "--background"]),
            open("order 4711", None, false)
        );
    }

    #[test]
    fn command_subcommand_sends_the_command_id() {
        assert_eq!(
            remote(&["command", "view.sidebar"]),
            IpcMessage::Command {
                id: "view.sidebar".into()
            }
        );
    }

    #[test]
    fn command_subcommand_rejects_an_id_outside_the_catalog() {
        let err = run(&["command", "nope.unknown"]).unwrap_err();
        assert_eq!(
            err,
            "No command nope.unknown; `databee commands` lists them"
        );
    }

    #[test]
    fn commands_subcommand_lists_id_title_and_binding_per_line() {
        let CliOutcome::Exit { message } = run(&["commands"]).unwrap() else {
            panic!("expected a listing")
        };
        let lines: Vec<&str> = message.lines().collect();
        assert_eq!(lines.len(), bus::catalog::CATALOG.len());
        assert!(
            lines.contains(&"tabs.close\tClose tab or window\tMod+W"),
            "{message}"
        );
        assert!(lines.contains(&"readout.open\tReadout\t"), "{message}");
    }

    #[test]
    fn commands_json_prints_the_catalog() {
        let CliOutcome::Exit { message } = run(&["commands", "--json"]).unwrap() else {
            panic!("expected a listing")
        };
        assert_eq!(message, bus::catalog::catalog_json());
    }

    #[test]
    fn mcp_subcommand_serves_instead_of_starting_the_app() {
        assert_eq!(run(&["mcp"]).unwrap(), CliOutcome::Mcp);
    }

    #[test]
    fn connection_flags_cannot_be_mixed_with_mcp() {
        assert!(run(&["-d", "db", "mcp"]).is_err());
    }

    #[test]
    fn quit_subcommand_asks_the_running_app_to_quit() {
        assert_eq!(run(&["quit"]).unwrap(), CliOutcome::Quit);
    }

    #[test]
    fn connection_flags_cannot_be_mixed_with_quit() {
        assert!(run(&["-d", "db", "quit"]).is_err());
    }

    #[test]
    fn invalid_open_targets_are_rejected() {
        for args in [
            &["open", "databee://x"][..],
            &["open", "order"],
            &["open", "databee://shop/db/wp_posts/1", "42"],
            &[
                "open",
                "databee://shop/db/wp_posts/1",
                "--connection",
                "shop",
            ],
            &["open", "order", " "],
            &["open", "two words", "1"],
        ] {
            assert!(run(args).is_err(), "{args:?} should be rejected");
        }
    }

    #[test]
    fn connection_flags_cannot_be_mixed_with_a_subcommand() {
        assert!(run(&["-d", "db", "open", "databee://shop/db/wp_posts/1"]).is_err());
    }

    #[test]
    fn open_help_exits_without_sending() {
        assert!(matches!(
            run(&["open", "--help"]).unwrap(),
            CliOutcome::Exit { .. }
        ));
    }

    fn query_command(sql: &str) -> QueryCommand {
        QueryCommand {
            sql: sql.into(),
            connection: None,
            database: None,
            limit: None,
            format: None,
        }
    }

    #[test]
    fn query_takes_the_sql_argument_with_everything_else_unset() {
        assert_eq!(
            run(&["query", "SELECT 1"]).unwrap(),
            CliOutcome::Query(query_command("SELECT 1"))
        );
    }

    #[test]
    fn query_flags_are_carried_in_every_spelling() {
        for args in [
            &[
                "query", "SELECT 1", "-c", "shop", "-d", "site", "-l", "5", "-f", "json",
            ][..],
            &[
                "query",
                "SELECT 1",
                "--connection",
                "shop",
                "--database",
                "site",
                "--limit",
                "5",
                "--format",
                "json",
            ],
            &[
                "query", "SELECT 1", "-c", "shop", "--db", "site", "-l", "5", "-f", "json",
            ],
        ] {
            assert_eq!(
                run(args).unwrap(),
                CliOutcome::Query(QueryCommand {
                    connection: Some("shop".into()),
                    database: Some("site".into()),
                    limit: Some(5),
                    format: Some(Format::Json),
                    ..query_command("SELECT 1")
                }),
                "{args:?}"
            );
        }
    }

    #[test]
    fn query_formats_are_table_tsv_and_json() {
        for (name, format) in [
            ("table", Format::Table),
            ("tsv", Format::Tsv),
            ("json", Format::Json),
        ] {
            assert_eq!(
                run(&["query", "SELECT 1", "--format", name]).unwrap(),
                CliOutcome::Query(QueryCommand {
                    format: Some(format),
                    ..query_command("SELECT 1")
                }),
                "{name}"
            );
        }
    }

    #[test]
    fn query_without_an_sql_argument_or_with_a_dash_reads_all_of_stdin() {
        let script = "SELECT ID\nFROM wp_posts\nLIMIT 3\n";
        for args in [
            &["query"][..],
            &["query", "-"],
            &["query", "-c", "shop", "-"],
        ] {
            let CliOutcome::Query(command) = run_with(args, script, &|_| None).unwrap() else {
                panic!("expected a query for {args:?}")
            };
            assert_eq!(command.sql, script, "{args:?}");
        }
    }

    #[test]
    fn query_sql_argument_wins_over_stdin() {
        let outcome = run_with(&["query", "SELECT 1"], "SELECT 2", &|_| None).unwrap();

        assert_eq!(outcome, CliOutcome::Query(query_command("SELECT 1")));
    }

    #[test]
    fn query_with_blank_sql_is_an_error() {
        for (args, stdin) in [
            (&["query", ""][..], ""),
            (&["query", "  \n\t"], ""),
            (&["query"], ""),
            (&["query"], " \n\n"),
            (&["query", "-"], "\t\n"),
        ] {
            let err = run_with(args, stdin, &|_| None).unwrap_err();

            assert_eq!(
                err, "No SQL: pass it as an argument or on stdin",
                "{args:?} {stdin:?}"
            );
        }
    }

    #[test]
    fn query_with_an_unknown_format_is_an_error() {
        let err = run(&["query", "SELECT 1", "--format", "xml"]).unwrap_err();

        assert!(err.contains("xml"), "{err}");
    }

    #[test]
    fn connection_flags_cannot_be_mixed_with_query() {
        assert!(run(&["-H", "x", "query", "SELECT 1"]).is_err());
    }

    #[test]
    fn connections_subcommand_lists_the_saved_connections() {
        for (args, json) in [
            (&["connections"][..], false),
            (&["connections", "--json"], true),
        ] {
            assert_eq!(
                run(args).unwrap(),
                CliOutcome::Connections { json },
                "{args:?}"
            );
        }
    }

    #[test]
    fn log_level_is_passed_through() {
        let CliOutcome::Run { log_level, .. } = run(&["--log-level", "debug"]).unwrap() else {
            panic!()
        };
        assert_eq!(log_level, Some(LogLevel::Debug));
    }
}
