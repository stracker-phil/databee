use std::io::BufRead;

use clap::{CommandFactory, Parser};

mod args;
mod connection_url;
mod launch;
mod subcommand;
#[cfg(test)]
mod testing;

use crate::ipc::IpcMessage;
use crate::store::settings::LogLevel;
use crate::terminal::QueryCommand;
use args::Args;
pub use launch::Launch;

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
        return subcommand::subcommand_outcome(command, stdin);
    }
    let log_level = args.log_level;
    let hidden = args.hidden;
    let launch = launch::build_launch(args, default_port, stdin, env)?;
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

#[cfg(test)]
mod tests {
    use super::testing::run;
    use super::*;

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
    fn app_pids_skips_every_client_subcommand_and_counts_the_rest_as_the_app() {
        let script = include_str!("../../../scripts/app-pids.sh");
        let clients: Vec<&str> = script
            .split("local clients='")
            .nth(1)
            .and_then(|rest| rest.split('\'').next())
            .expect("app-pids.sh names its clients")
            .split('|')
            .collect();
        let becomes_app = ["open", "show", "focus"];
        let mut command = Args::command();
        command.build();
        let names: Vec<&str> = command.get_subcommands().map(|s| s.get_name()).collect();
        for name in &names {
            assert!(
                clients.contains(name) != becomes_app.contains(name),
                "`{name}` must be either a client in app-pids.sh or start the app"
            );
        }
        for client in &clients {
            assert!(
                names.contains(client),
                "app-pids.sh names unknown `{client}`"
            );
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
    fn help_and_version_exit_without_launching() {
        assert!(matches!(run(&["--help"]).unwrap(), CliOutcome::Exit { .. }));
        assert!(matches!(
            run(&["--version"]).unwrap(),
            CliOutcome::Exit { .. }
        ));
    }

    #[test]
    fn log_level_is_passed_through() {
        let CliOutcome::Run { log_level, .. } = run(&["--log-level", "debug"]).unwrap() else {
            panic!()
        };
        assert_eq!(log_level, Some(LogLevel::Debug));
    }
}
