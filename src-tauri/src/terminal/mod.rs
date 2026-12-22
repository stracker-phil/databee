//! `databee query` and `databee connections`: read-only SQL from the terminal. Like `databee mcp`, it
//! runs in this process through `reader::Reader`, with or without the app; the app is only asked for
//! its active tab when no connection is given.

mod format;

use std::io::{IsTerminal, Write};
use std::path::Path;

pub use format::Format;

use burrow_core::cli::AskError;

use crate::address::Address;
use crate::db::ExecuteResponse;
use crate::ipc::{self, IpcMessage};
use crate::reader::{QueryRequest, Reader};

#[derive(Debug)]
#[cfg_attr(test, derive(PartialEq))]
pub struct QueryCommand {
    pub sql: String,
    pub connection: Option<String>,
    pub database: Option<String>,
    pub limit: Option<u32>,
    /// `None`: a table in a terminal, tab-separated values in a pipe.
    pub format: Option<Format>,
}

#[derive(Debug)]
#[cfg_attr(test, derive(PartialEq))]
pub struct Target {
    pub connection: String,
    /// `None`: the connection's default database.
    pub database: Option<String>,
}

const NO_CONNECTION: &str = "No connection: pass --connection <slug> (`databee connections` lists them), \
or open a tab in DataBee";

/// The given connection, else the active tab's; the given database, else the active tab's when its
/// connection is used. `active` returns the active tab's address, `None` without a tab or app.
pub fn resolve_target(
    connection: Option<String>,
    database: Option<String>,
    active: impl FnOnce() -> Result<Option<String>, String>,
) -> Result<Target, String> {
    if let Some(connection) = connection {
        return Ok(Target {
            connection,
            database,
        });
    }
    let address = active()?.ok_or(NO_CONNECTION)?;
    let address = Address::parse(&address).map_err(|e| e.to_string())?;
    let tab_database = (!address.database.is_empty()).then_some(address.database);
    Ok(Target {
        connection: address.connection,
        database: database.or(tab_database),
    })
}

/// What a response prints: the results on stdout, notes and the error on stderr.
#[derive(Debug)]
#[cfg_attr(test, derive(PartialEq))]
pub struct Printout {
    pub stdout: String,
    pub stderr: Vec<String>,
    pub failed: bool,
}

pub fn printout(response: &ExecuteResponse, format: Format) -> Printout {
    let mut stdout = String::new();
    let mut stderr = Vec::new();
    for result in response.results.iter().filter(|r| r.returns_rows) {
        if format == Format::Table && !stdout.is_empty() {
            stdout.push('\n');
        }
        stdout.push_str(&format::render(result, format));
        stderr.extend(format::truncation_note(result));
    }
    if let Some(failure) = &response.failure {
        stderr.push(format!(
            "Statement {} failed: {}",
            failure.index + 1,
            failure.error
        ));
    }
    Printout {
        stdout,
        stderr,
        failed: response.failure.is_some(),
    }
}

pub fn run_query(config_dir: &Path, socket: &Path, command: QueryCommand) -> i32 {
    let target = match resolve_target(command.connection, command.database, || {
        active_address(socket)
    }) {
        Ok(target) => target,
        Err(e) => {
            eprintln!("{e}");
            return 2;
        }
    };
    let runtime = match tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
    {
        Ok(runtime) => runtime,
        Err(e) => {
            eprintln!("Cannot run the query: {e}");
            return 2;
        }
    };
    let reader = reader(config_dir);
    let request = QueryRequest {
        connection: &target.connection,
        database: target.database.as_deref(),
        sql: &command.sql,
        limit: command.limit,
        full_values: true,
    };
    let response = match runtime.block_on(reader.query(request)) {
        Ok(response) => response,
        Err(e) => {
            eprintln!("{e}");
            return 1;
        }
    };
    let printout = printout(&response, output_format(command.format));
    write_printout(&printout);
    i32::from(printout.failed)
}

fn reader(config_dir: &Path) -> Reader {
    Reader::new(config_dir.to_path_buf(), crate::secrets::app_store())
}

fn output_format(requested: Option<Format>) -> Format {
    requested.unwrap_or_else(|| {
        if std::io::stdout().is_terminal() {
            Format::Table
        } else {
            Format::Tsv
        }
    })
}

fn write_printout(printout: &Printout) {
    // A closed pipe (`| head`) is not an error.
    let _ = std::io::stdout()
        .lock()
        .write_all(printout.stdout.as_bytes());
    for line in &printout.stderr {
        eprintln!("{line}");
    }
}

fn active_address(socket: &Path) -> Result<Option<String>, String> {
    match ipc::request(socket, &IpcMessage::Current) {
        Ok(None) => Ok(None),
        Ok(Some(outcome)) => Ok(outcome?.as_str().map(str::to_owned)),
        Err(e) => Err(AskError::Unreachable(e).sentence("DataBee")),
    }
}

/// `databee connections`: slug, name, host, port and default database per line, or JSON.
pub fn connections(config_dir: &Path, json: bool) -> String {
    let connections = reader(config_dir).connections();
    if json {
        return format!(
            "{}\n",
            serde_json::to_string(&connections).unwrap_or_default()
        );
    }
    connections
        .iter()
        .map(|c| {
            format!(
                "{}\t{}\t{}\t{}\t{}\n",
                c.slug,
                c.name,
                c.host,
                c.port,
                c.database.as_deref().unwrap_or("")
            )
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{Cell, ColumnMeta, ResultSet, StatementFailure};
    use crate::error::AppError;
    use serde_json::{Value, json};
    use tempfile::tempdir;

    fn column(name: &str) -> ColumnMeta {
        ColumnMeta {
            name: name.into(),
            type_name: "TEXT".into(),
            origin: None,
        }
    }

    fn text(s: &str) -> Cell {
        Cell::Text(s.into())
    }

    fn number(s: &str) -> Cell {
        Cell::Number(s.into())
    }

    fn result(columns: &[&str], rows: Vec<Vec<Cell>>) -> ResultSet {
        ResultSet {
            columns: columns.iter().map(|c| column(c)).collect(),
            total_rows: rows.len() as u64,
            rows,
            returns_rows: true,
            ..ResultSet::default()
        }
    }

    fn response(results: Vec<ResultSet>) -> ExecuteResponse {
        ExecuteResponse {
            results,
            elapsed_ms: 0,
            database: None,
            failure: None,
        }
    }

    fn print(result: ResultSet, format: Format) -> String {
        printout(&response(vec![result]), format).stdout
    }

    fn never_asked() -> Result<Option<String>, String> {
        panic!("the active tab must not be asked")
    }

    #[test]
    fn explicit_connection_wins_without_asking_the_active_tab() {
        let target = resolve_target(Some("blog".into()), Some("wp".into()), never_asked);

        assert_eq!(
            target,
            Ok(Target {
                connection: "blog".into(),
                database: Some("wp".into())
            })
        );
    }

    #[test]
    fn explicit_connection_without_database_keeps_the_default_database() {
        let target = resolve_target(Some("blog".into()), None, never_asked);

        assert_eq!(
            target,
            Ok(Target {
                connection: "blog".into(),
                database: None
            })
        );
    }

    #[test]
    fn active_tab_gives_connection_and_database() {
        let target = resolve_target(None, None, || {
            Ok(Some("databee://shop/wordpress/wp_posts/42".into()))
        });

        assert_eq!(
            target,
            Ok(Target {
                connection: "shop".into(),
                database: Some("wordpress".into())
            })
        );
    }

    #[test]
    fn explicit_database_overrides_the_active_tabs() {
        let target = resolve_target(None, Some("other".into()), || {
            Ok(Some("databee://shop/wordpress/wp_posts/42".into()))
        });

        assert_eq!(
            target,
            Ok(Target {
                connection: "shop".into(),
                database: Some("other".into())
            })
        );
    }

    #[test]
    fn no_active_tab_is_an_error_naming_the_connection_flag() {
        let err = resolve_target(None, None, || Ok(None)).unwrap_err();

        assert!(err.contains("--connection"), "{err}");
    }

    #[test]
    fn active_tab_failure_is_returned_as_is() {
        let err = resolve_target(None, None, || Err("socket closed".into())).unwrap_err();

        assert_eq!(err, "socket closed");
    }

    #[test]
    fn invalid_active_tab_address_is_an_error() {
        let err =
            resolve_target(None, None, || Ok(Some("https://example.com".into()))).unwrap_err();

        assert!(err.starts_with("Not a DataBee address"), "{err}");
    }

    #[test]
    fn table_aligns_columns_under_a_header_and_rule() {
        let out = print(
            result(
                &["id", "title"],
                vec![
                    vec![number("1"), text("Hello")],
                    vec![number("22"), Cell::Null],
                ],
            ),
            Format::Table,
        );

        assert_eq!(out, "id  title\n--  -----\n1   Hello\n22  NULL\n2 rows\n");
    }

    #[test]
    fn table_counts_a_single_row_in_the_singular() {
        let out = print(result(&["a"], vec![vec![text("x")]]), Format::Table);

        assert_eq!(out, "a\n-\nx\n1 row\n");
    }

    #[test]
    fn table_without_rows_prints_header_and_zero_rows() {
        let out = print(result(&["a", "b"], vec![]), Format::Table);

        assert_eq!(out, "a  b\n-  -\n0 rows\n");
    }

    #[test]
    fn table_prints_tab_and_newline_escaped() {
        let out = print(result(&["v"], vec![vec![text("a\tb\nc")]]), Format::Table);

        assert_eq!(out, "v\n-------\na\\tb\\nc\n1 row\n");
    }

    #[test]
    fn table_results_are_separated_by_a_blank_line() {
        let out = printout(
            &response(vec![
                result(&["a"], vec![vec![text("x")]]),
                result(&["b"], vec![vec![text("y")]]),
            ]),
            Format::Table,
        )
        .stdout;

        assert_eq!(out, "a\n-\nx\n1 row\n\nb\n-\ny\n1 row\n");
    }

    #[test]
    fn tsv_prints_a_header_then_one_line_per_row_without_a_count() {
        let out = print(
            result(
                &["id", "title"],
                vec![
                    vec![number("1"), text("Hello")],
                    vec![number("2"), Cell::Null],
                ],
            ),
            Format::Tsv,
        );

        assert_eq!(out, "id\ttitle\n1\tHello\n2\tNULL\n");
    }

    #[test]
    fn tsv_escapes_tab_newline_carriage_return_and_backslash() {
        let out = print(
            result(&["v"], vec![vec![text("a\tb\nc\rd\\e")]]),
            Format::Tsv,
        );

        assert_eq!(out, "v\na\\tb\\nc\\rd\\\\e\n");
    }

    #[test]
    fn json_prints_one_array_of_row_objects_per_result_line() {
        let out = printout(
            &response(vec![
                result(&["id", "name"], vec![vec![number("1"), text("Ann")]]),
                result(&["n"], vec![vec![number("2")], vec![number("3")]]),
            ]),
            Format::Json,
        )
        .stdout;

        let lines: Vec<Value> = out
            .lines()
            .map(|l| serde_json::from_str(l).unwrap())
            .collect();
        assert_eq!(
            lines,
            vec![
                json!([{"id": 1, "name": "Ann"}]),
                json!([{"n": 2}, {"n": 3}]),
            ]
        );
    }

    #[test]
    fn json_keeps_decimals_as_strings_and_maps_null_and_large_unsigned() {
        let out = print(
            result(
                &["price", "big", "negative", "missing"],
                vec![vec![
                    number("1.50"),
                    number("18446744073709551615"),
                    number("-7"),
                    Cell::Null,
                ]],
            ),
            Format::Json,
        );

        let parsed: Value = serde_json::from_str(out.trim_end()).unwrap();
        assert_eq!(
            parsed,
            json!([{
                "price": "1.50",
                "big": 18446744073709551615u64,
                "negative": -7,
                "missing": null
            }])
        );
    }

    #[test]
    fn complete_binary_preview_prints_as_hex() {
        let bytes = Cell::Bytes {
            len: 2,
            hex_preview: "abcd".into(),
        };

        let out = print(result(&["b"], vec![vec![bytes]]), Format::Tsv);

        assert_eq!(out, "b\n0xabcd\n");
    }

    #[test]
    fn cut_binary_preview_prints_ellipsis_and_byte_length() {
        let bytes = Cell::Bytes {
            len: 10,
            hex_preview: "abcd".into(),
        };

        let out = print(result(&["b"], vec![vec![bytes]]), Format::Tsv);

        assert_eq!(out, "b\n0xabcd… (10 bytes)\n");
    }

    #[test]
    fn results_without_rows_print_nothing() {
        let mut update = result(&["a"], vec![vec![text("x")]]);
        update.returns_rows = false;

        for format in [Format::Table, Format::Tsv, Format::Json] {
            let out = printout(&response(vec![update.clone()]), format);

            assert_eq!(
                out,
                Printout {
                    stdout: String::new(),
                    stderr: vec![],
                    failed: false
                },
                "{format:?}"
            );
        }
    }

    #[test]
    fn truncated_result_notes_shown_and_total_rows_and_the_limit_flag() {
        let mut cut = result(&["a"], vec![vec![text("x")], vec![text("y")]]);
        cut.truncated = true;
        cut.total_rows = 5;

        let out = printout(&response(vec![cut]), Format::Tsv);

        assert_eq!(
            out.stderr,
            vec!["Showing 2 of 5 rows; --limit raises the cap (at most 1000)"]
        );
        assert!(!out.failed);
    }

    #[test]
    fn untruncated_result_adds_no_note() {
        let out = printout(
            &response(vec![result(&["a"], vec![vec![text("x")]])]),
            Format::Table,
        );

        assert!(out.stderr.is_empty());
    }

    #[test]
    fn failed_statement_keeps_earlier_results_and_reports_its_position() {
        let mut failing = response(vec![result(&["a"], vec![vec![text("x")]])]);
        failing.failure = Some(StatementFailure {
            index: 1,
            error: AppError::InvalidInput("Unknown column 'b'".into()),
        });

        let out = printout(&failing, Format::Tsv);

        assert_eq!(
            out,
            Printout {
                stdout: "a\nx\n".into(),
                stderr: vec!["Statement 2 failed: Unknown column 'b'".into()],
                failed: true
            }
        );
    }

    fn saved_connection(dir: &std::path::Path) {
        std::fs::write(
            dir.join("connections.json"),
            r#"[
                {
                    "identity": "root@db.example.com:3307/shop",
                    "spec": {"name": "Shop", "host": "db.example.com", "port": 3307, "user": "root", "database": "shop"},
                    "lastUsed": "2024-01-02T00:00:00Z",
                    "slug": "shop"
                },
                {
                    "identity": "root@cache.example.com:3306/",
                    "spec": {"name": "Cache", "host": "cache.example.com", "port": 3306, "user": "root"},
                    "lastUsed": "2024-01-01T00:00:00Z",
                    "slug": "cache"
                }
            ]"#,
        )
        .unwrap();
    }

    #[test]
    fn connections_print_one_tab_separated_line_per_saved_connection() {
        let dir = tempdir().unwrap();
        saved_connection(dir.path());

        let out = connections(dir.path(), false);

        assert_eq!(
            out,
            "shop\tShop\tdb.example.com\t3307\tshop\ncache\tCache\tcache.example.com\t3306\t\n"
        );
    }

    #[test]
    fn connections_as_json_print_an_array() {
        let dir = tempdir().unwrap();
        saved_connection(dir.path());

        let out = connections(dir.path(), true);

        let parsed: Value = serde_json::from_str(out.trim_end()).unwrap();
        assert_eq!(
            parsed,
            json!([
                {"slug": "shop", "name": "Shop", "host": "db.example.com", "port": 3307, "database": "shop"},
                {"slug": "cache", "name": "Cache", "host": "cache.example.com", "port": 3306, "database": null},
            ])
        );
    }

    #[test]
    fn no_saved_connections_print_nothing_or_an_empty_array() {
        let dir = tempdir().unwrap();

        assert_eq!(connections(dir.path(), false), "");
        assert_eq!(connections(dir.path(), true), "[]\n");
    }
}
