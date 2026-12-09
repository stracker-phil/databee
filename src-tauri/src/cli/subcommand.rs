use std::io::BufRead;

use super::CliOutcome;
use super::args::CliCommand;
use crate::address::{Address, SCHEME};
use crate::bus;
use crate::ipc::IpcMessage;
use crate::terminal::QueryCommand;

pub(super) fn subcommand_outcome(
    command: CliCommand,
    stdin: &mut dyn BufRead,
) -> Result<CliOutcome, String> {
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cli::testing::{run, run_with};
    use crate::terminal::Format;

    #[test]
    fn status_subcommand_asks_the_running_app_for_its_state() {
        for (args, json) in [(&["status"][..], false), (&["status", "--json"], true)] {
            assert_eq!(run(args).unwrap(), CliOutcome::Status { json }, "{args:?}");
        }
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
}
