use std::time::Duration;

use burrow_core::chosen_paths::NotChosen;
use burrow_core::error::ErrorClass;
use burrow_core::error_json::FieldJson;
use burrow_core::instance::LaunchError;
use burrow_core::json_file::SaveError;
use burrow_core::keybindings::KeyError;
use burrow_core::secrets::SecretError;
use burrow_tauri::file_panel::PanelError;
use serde::{Serialize, Serializer};
use ts_rs::TS;

pub type AppResult<T> = Result<T, AppError>;

/// Every error that crosses the Tauri boundary. Serialized as
/// `{ kind, message, code: string | null, account: string | null }` so the UI can decide how to present it.
#[derive(Debug, Clone, PartialEq, thiserror::Error)]
pub enum AppError {
    #[error("{message}")]
    Database {
        message: String,
        code: Option<String>,
    },
    #[error("Could not connect: {0}")]
    Connection(String),
    /// The session's server stopped answering; refused without asking it until a retry reconnects.
    #[error("Connection lost: {0}")]
    ConnectionLost(String),
    #[error("{0}")]
    AuthFailed(String),
    #[error("A password is required for {0}")]
    PasswordRequired(String),
    /// The server rejected a connect; `account` lets the UI prompt for that Keychain entry.
    #[error("{message}")]
    LoginFailed { account: String, message: String },
    #[error("Query timed out after {}", human_duration(*limit))]
    Timeout {
        limit: Duration,
        /// The editor connection was replaced, so its session state is gone.
        session_reset: bool,
    },
    #[error("Query was cancelled")]
    Cancelled,
    #[error("This statement needs confirmation: {0}")]
    ConfirmationRequired(String),
    #[error("Unknown session {0}")]
    SessionNotFound(String),
    #[error("{0}")]
    InvalidInput(String),
    /// Invalid input in one field of a rule form; `field` is its path (`reference.from`, `kind.in[0]`).
    #[error("`{field}`: {message}")]
    InvalidField { field: String, message: String },
    #[error("Keychain error: {0}")]
    Keychain(String),
    #[error("File error: {0}")]
    Io(String),
}

impl AppError {
    pub fn timeout(limit: Duration) -> Self {
        AppError::Timeout {
            limit,
            session_reset: false,
        }
    }

    pub fn kind(&self) -> ErrorKind {
        match self {
            AppError::Database { .. } => ErrorKind::Database,
            AppError::Connection(_) => ErrorKind::Connection,
            AppError::ConnectionLost(_) => ErrorKind::ConnectionLost,
            AppError::AuthFailed(_) => ErrorKind::AuthFailed,
            AppError::PasswordRequired(_) => ErrorKind::PasswordRequired,
            AppError::LoginFailed { .. } => ErrorKind::AuthFailed,
            AppError::Timeout { .. } => ErrorKind::Timeout,
            AppError::Cancelled => ErrorKind::Cancelled,
            AppError::ConfirmationRequired(_) => ErrorKind::ConfirmationRequired,
            AppError::SessionNotFound(_) => ErrorKind::SessionNotFound,
            AppError::InvalidInput(_) | AppError::InvalidField { .. } => ErrorKind::InvalidInput,
            AppError::Keychain(_) => ErrorKind::Keychain,
            AppError::Io(_) => ErrorKind::Io,
        }
    }

    /// What a log line at info or above says about the error: its kind and the server's code.
    /// The message stays out because the server's text can quote a value or the SQL.
    pub fn log_summary(&self) -> String {
        match self.code() {
            Some(code) => format!("kind={:?} code={code}", self.kind()),
            None => format!("kind={:?}", self.kind()),
        }
    }

    pub fn code(&self) -> Option<&str> {
        match self {
            AppError::Database { code, .. } => code.as_deref(),
            _ => None,
        }
    }

    pub fn reason(&self) -> Option<&str> {
        match self {
            AppError::ConfirmationRequired(reason) => Some(reason),
            _ => None,
        }
    }

    pub fn field(&self) -> Option<FieldJson<'_>> {
        match self {
            AppError::InvalidField { field, message } => Some(FieldJson {
                path: field,
                message,
            }),
            _ => None,
        }
    }

    /// Session state (temporary tables, variables, transactions) was lost on the way.
    pub fn session_reset(&self) -> bool {
        matches!(
            self,
            AppError::Timeout {
                session_reset: true,
                ..
            }
        )
    }

    /// The server may be gone: worth a ping to find out. A timeout counts, because a paused or
    /// unreachable server times out instead of refusing.
    pub fn suggests_connection_loss(&self) -> bool {
        matches!(self, AppError::Connection(_) | AppError::Timeout { .. })
    }

    /// The Keychain account a login error is about.
    pub fn account(&self) -> Option<&str> {
        match self {
            AppError::PasswordRequired(account) | AppError::LoginFailed { account, .. } => {
                Some(account)
            }
            _ => None,
        }
    }
}

impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        ErrorJson {
            kind: self.kind(),
            message: self.to_string(),
            code: self.code(),
            account: self.account(),
            reason: self.reason(),
            session_reset: self.session_reset(),
            field: self.field(),
        }
        .serialize(serializer)
    }
}

/// The JSON shape of an `AppError`.
#[derive(Serialize, TS)]
#[ts(export, export_to = "src/api/types.gen.ts", rename = "AppError")]
struct ErrorJson<'a> {
    kind: ErrorKind,
    message: String,
    code: Option<&'a str>,
    account: Option<&'a str>,
    /// Why a statement needs confirmation (`confirmation_required` only).
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    reason: Option<&'a str>,
    /// The editor connection was replaced after a timeout (`timeout` only).
    #[serde(rename = "sessionReset", skip_serializing_if = "std::ops::Not::not")]
    #[ts(as = "Option<bool>", optional)]
    session_reset: bool,
    /// The form field the error is about (`invalid_input` from a rule form only).
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    field: Option<FieldJson<'a>>,
}

#[derive(Serialize, TS, Debug, Clone, Copy, PartialEq, Eq)]
#[ts(export, export_to = "src/api/types.gen.ts")]
#[serde(rename_all = "snake_case")]
pub enum ErrorKind {
    Database,
    Connection,
    ConnectionLost,
    AuthFailed,
    PasswordRequired,
    Timeout,
    Cancelled,
    ConfirmationRequired,
    SessionNotFound,
    InvalidInput,
    Keychain,
    Io,
}

/// `500 ms` below one second, whole seconds (`30 s`) otherwise.
pub fn human_duration(duration: Duration) -> String {
    if duration < Duration::from_secs(1) {
        format!("{} ms", duration.as_millis())
    } else {
        format!("{} s", duration.as_secs())
    }
}

impl From<std::io::Error> for AppError {
    fn from(e: std::io::Error) -> Self {
        AppError::Io(e.to_string())
    }
}

/// Burrow's errors in DataBee's kinds; the wire format stays DataBee's.
fn from_burrow(class: ErrorClass, message: String) -> AppError {
    match class {
        ErrorClass::InvalidInput | ErrorClass::NotFound => AppError::InvalidInput(message),
        ErrorClass::Io | ErrorClass::Unavailable | ErrorClass::Internal => AppError::Io(message),
    }
}

burrow_core::from_burrow_errors!(AppError, from_burrow; SaveError, KeyError, LaunchError, NotChosen, PanelError);

/// By hand, so a Keychain failure keeps its own kind: Burrow classes it `Unavailable`, like a read-only file
/// (Burrow gap R6).
impl From<SecretError> for AppError {
    fn from(e: SecretError) -> Self {
        match e {
            SecretError::Keychain(message) => AppError::Keychain(message),
            SecretError::NotText => AppError::Keychain(e.to_string()),
        }
    }
}

const MYSQL_ACCESS_DENIED: &str = "1045";
const MYSQL_QUERY_INTERRUPTED: &str = "1317";
/// Server shutdown, server gone, lost during query, connection killed, idle timeout: the
/// connection is unusable, so the session must reconnect.
const MYSQL_CONNECTION_LOST: &[&str] = &["1053", "2006", "2013", "1927", "4031"];

impl From<sqlx::Error> for AppError {
    fn from(e: sqlx::Error) -> Self {
        match e {
            sqlx::Error::Database(db) => {
                // Prefer the MySQL error number (e.g. 1146) over the generic SQLSTATE.
                let code = db
                    .try_downcast_ref::<sqlx::mysql::MySqlDatabaseError>()
                    .map(|e| e.number().to_string())
                    .or_else(|| db.code().map(|c| c.into_owned()));
                match code.as_deref() {
                    Some(MYSQL_ACCESS_DENIED) => AppError::AuthFailed(db.message().to_string()),
                    Some(MYSQL_QUERY_INTERRUPTED) => AppError::Cancelled,
                    Some(c) if MYSQL_CONNECTION_LOST.contains(&c) => {
                        AppError::Connection(db.message().to_string())
                    }
                    _ => AppError::Database {
                        message: db.message().to_string(),
                        code,
                    },
                }
            }
            sqlx::Error::Io(io) => AppError::Connection(io.to_string()),
            sqlx::Error::Tls(tls) => AppError::Connection(tls.to_string()),
            sqlx::Error::PoolTimedOut => AppError::Connection("connection pool timed out".into()),
            sqlx::Error::PoolClosed => AppError::Connection("connection was closed".into()),
            sqlx::Error::Protocol(message) => AppError::Connection(message),
            sqlx::Error::WorkerCrashed => AppError::Connection("connection worker crashed".into()),
            other => AppError::Database {
                message: other.to_string(),
                code: None,
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn serializes_kind_message_and_code() {
        let err = AppError::Database {
            message: "Table 'wp.x' doesn't exist".into(),
            code: Some("1146".into()),
        };
        assert_eq!(
            serde_json::to_value(&err).unwrap(),
            json!({
                "kind": "database",
                "message": "Table 'wp.x' doesn't exist",
                "code": "1146",
                "account": null
            })
        );
    }

    #[test]
    fn login_errors_serialize_their_account() {
        for (err, kind, message) in [
            (
                AppError::LoginFailed {
                    account: "root@127.0.0.1:3306".into(),
                    message: "Access denied".into(),
                },
                ErrorKind::AuthFailed,
                "Access denied",
            ),
            (
                AppError::PasswordRequired("root@127.0.0.1:3306".into()),
                ErrorKind::PasswordRequired,
                "A password is required for root@127.0.0.1:3306",
            ),
        ] {
            assert_eq!(
                serde_json::to_value(&err).unwrap(),
                json!({
                    "kind": kind,
                    "message": message,
                    "code": null,
                    "account": "root@127.0.0.1:3306"
                }),
                "{kind:?}"
            );
        }
    }

    #[test]
    fn non_database_errors_have_null_code() {
        let value = serde_json::to_value(AppError::timeout(Duration::from_secs(30))).unwrap();
        assert_eq!(value["kind"], "timeout");
        assert_eq!(value["message"], "Query timed out after 30 s");
        assert!(value["code"].is_null());
        assert!(value["account"].is_null());
    }

    #[test]
    fn confirmation_required_serializes_its_reason() {
        let err = AppError::ConfirmationRequired("DELETE without WHERE".into());

        assert_eq!(err.reason(), Some("DELETE without WHERE"));
        assert_eq!(
            serde_json::to_value(&err).unwrap(),
            json!({
                "kind": "confirmation_required",
                "message": "This statement needs confirmation: DELETE without WHERE",
                "code": null,
                "account": null,
                "reason": "DELETE without WHERE"
            })
        );
    }

    #[test]
    fn invalid_field_serializes_its_path_and_message() {
        let err = AppError::InvalidField {
            field: "reference.from".into(),
            message: "no table `wp_x` in this database".into(),
        };

        assert_eq!(err.kind(), ErrorKind::InvalidInput);
        assert_eq!(
            err.to_string(),
            "`reference.from`: no table `wp_x` in this database"
        );
        assert_eq!(
            serde_json::to_value(&err).unwrap(),
            json!({
                "kind": "invalid_input",
                "message": "`reference.from`: no table `wp_x` in this database",
                "code": null,
                "account": null,
                "field": {
                    "path": "reference.from",
                    "message": "no table `wp_x` in this database"
                }
            })
        );
    }

    #[test]
    fn errors_other_than_invalid_field_have_no_field_key() {
        let err = AppError::InvalidInput("bad".into());
        let value = serde_json::to_value(&err).unwrap();

        assert!(err.field().is_none());
        assert!(!value.as_object().unwrap().contains_key("field"));
    }

    #[test]
    fn errors_other_than_confirmation_required_have_no_reason_key() {
        for err in [
            AppError::Cancelled,
            AppError::InvalidInput("bad".into()),
            AppError::Connection("down".into()),
            AppError::timeout(Duration::from_secs(1)),
        ] {
            let value = serde_json::to_value(&err).unwrap();

            assert_eq!(err.reason(), None, "{err:?}");
            assert!(
                !value.as_object().unwrap().contains_key("reason"),
                "{err:?}"
            );
        }
    }

    #[test]
    fn timeout_after_a_session_reset_serializes_session_reset() {
        let err = AppError::Timeout {
            limit: Duration::from_secs(30),
            session_reset: true,
        };

        assert!(err.session_reset());
        assert_eq!(
            serde_json::to_value(&err).unwrap(),
            json!({
                "kind": "timeout",
                "message": "Query timed out after 30 s",
                "code": null,
                "account": null,
                "sessionReset": true
            })
        );
    }

    #[test]
    fn errors_without_a_session_reset_have_no_session_reset_key() {
        for err in [
            AppError::timeout(Duration::from_secs(30)),
            AppError::Cancelled,
            AppError::Connection("down".into()),
        ] {
            let value = serde_json::to_value(&err).unwrap();

            assert!(!err.session_reset(), "{err:?}");
            assert!(
                !value.as_object().unwrap().contains_key("sessionReset"),
                "{err:?}"
            );
        }
    }

    #[test]
    fn connection_lost_serializes_with_its_own_kind() {
        let err = AppError::ConnectionLost("Could not connect: refused".into());

        assert_eq!(err.kind(), ErrorKind::ConnectionLost);
        assert_eq!(
            serde_json::to_value(&err).unwrap(),
            json!({
                "kind": "connection_lost",
                "message": "Connection lost: Could not connect: refused",
                "code": null,
                "account": null
            })
        );
    }

    #[test]
    fn only_connection_and_timeout_errors_suggest_a_lost_connection() {
        for (err, suggests) in [
            (AppError::Connection("reset".into()), true),
            (AppError::timeout(Duration::from_secs(30)), true),
            (
                AppError::Timeout {
                    limit: Duration::from_secs(30),
                    session_reset: true,
                },
                true,
            ),
            (AppError::ConnectionLost("down".into()), false),
            (
                AppError::Database {
                    message: "no table".into(),
                    code: Some("1146".into()),
                },
                false,
            ),
            (AppError::InvalidInput("bad".into()), false),
            (AppError::Cancelled, false),
            (AppError::AuthFailed("denied".into()), false),
            (AppError::SessionNotFound("a".into()), false),
            (AppError::Io("disk full".into()), false),
        ] {
            assert_eq!(err.suggests_connection_loss(), suggests, "{err:?}");
        }
    }

    #[test]
    fn io_failures_map_to_connection_errors() {
        let io = std::io::Error::new(std::io::ErrorKind::ConnectionRefused, "refused");
        let err = AppError::from(sqlx::Error::Io(io));
        assert_eq!(err.kind(), ErrorKind::Connection);
    }

    #[derive(Debug, thiserror::Error)]
    #[error("{message}")]
    struct FakeDatabaseError {
        message: String,
        code: String,
    }

    impl sqlx::error::DatabaseError for FakeDatabaseError {
        fn message(&self) -> &str {
            &self.message
        }

        fn code(&self) -> Option<std::borrow::Cow<'_, str>> {
            Some(std::borrow::Cow::Borrowed(&self.code))
        }

        fn as_error(&self) -> &(dyn std::error::Error + Send + Sync + 'static) {
            self
        }

        fn as_error_mut(&mut self) -> &mut (dyn std::error::Error + Send + Sync + 'static) {
            self
        }

        fn into_error(self: Box<Self>) -> Box<dyn std::error::Error + Send + Sync + 'static> {
            self
        }

        fn kind(&self) -> sqlx::error::ErrorKind {
            sqlx::error::ErrorKind::Other
        }
    }

    fn database_error(code: &str) -> AppError {
        AppError::from(sqlx::Error::Database(Box::new(FakeDatabaseError {
            message: "server said no".into(),
            code: code.into(),
        })))
    }

    #[test]
    fn server_codes_map_to_error_kinds() {
        for (code, kind) in [
            ("42S02", ErrorKind::Database),
            ("1045", ErrorKind::AuthFailed),
            ("1317", ErrorKind::Cancelled),
            ("1053", ErrorKind::Connection),
            ("2006", ErrorKind::Connection),
            ("2013", ErrorKind::Connection),
            ("1927", ErrorKind::Connection),
            ("4031", ErrorKind::Connection),
        ] {
            assert_eq!(database_error(code).kind(), kind, "{code}");
        }
    }

    #[test]
    fn database_errors_keep_their_code_and_message() {
        match database_error("42S02") {
            AppError::Database { message, code } => {
                assert_eq!(message, "server said no");
                assert_eq!(code.as_deref(), Some("42S02"));
            }
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn pool_and_protocol_failures_are_connection_errors() {
        for err in [
            sqlx::Error::PoolTimedOut,
            sqlx::Error::PoolClosed,
            sqlx::Error::Protocol("bad packet".into()),
        ] {
            let label = format!("{err:?}");
            assert_eq!(AppError::from(err).kind(), ErrorKind::Connection, "{label}");
        }
    }

    #[test]
    fn std_io_errors_map_to_io() {
        let err = AppError::from(std::io::Error::other("disk full"));
        assert_eq!(err.kind(), ErrorKind::Io);
        assert_eq!(err.to_string(), "File error: disk full");
    }

    #[test]
    fn auth_failed_message_has_no_prefix() {
        let err = AppError::AuthFailed("Access denied for user 'x'".into());
        assert_eq!(err.to_string(), "Access denied for user 'x'");
    }

    #[test]
    fn log_summary_names_the_kind_and_code_but_not_the_message() {
        let err = AppError::Database {
            message: "Duplicate entry 'jane@example.com' for key 'email'".into(),
            code: Some("1062".into()),
        };

        assert_eq!(err.log_summary(), "kind=Database code=1062");
    }

    #[test]
    fn log_summary_without_a_code_names_only_the_kind() {
        let err = AppError::Connection("refused by db.example.com".into());

        assert_eq!(err.log_summary(), "kind=Connection");
    }

    #[test]
    fn timeout_message_uses_milliseconds_below_a_second_and_seconds_above() {
        for (duration, message) in [
            (Duration::from_millis(500), "Query timed out after 500 ms"),
            (Duration::from_secs(30), "Query timed out after 30 s"),
        ] {
            assert_eq!(AppError::timeout(duration).to_string(), message);
        }
    }

    #[test]
    fn burrow_errors_keep_their_message_and_get_databee_kinds() {
        let read_only = AppError::from(SaveError::ReadOnly("/tmp/demo/settings.json".into()));
        let no_command = AppError::from(KeyError::NoCommand);

        assert_eq!(read_only.kind(), ErrorKind::Io);
        assert_eq!(
            read_only.to_string(),
            "File error: settings.json is open read-only"
        );
        assert_eq!(no_command.kind(), ErrorKind::InvalidInput);
        assert_eq!(no_command.to_string(), KeyError::NoCommand.to_string());
    }

    #[test]
    fn file_panel_errors_get_databee_kinds() {
        for (err, kind, message) in [
            (
                AppError::from(NotChosen("/tmp/demo/export.csv".into())),
                ErrorKind::InvalidInput,
                "/tmp/demo/export.csv was not chosen in a panel",
            ),
            (
                AppError::from(PanelError::NoAnswer),
                ErrorKind::Io,
                "File error: The panel closed without an answer.",
            ),
        ] {
            assert_eq!(err.kind(), kind, "{message}");
            assert_eq!(err.to_string(), message);
        }
    }

    #[test]
    fn keychain_errors_keep_the_keychain_kind() {
        let refused = AppError::from(SecretError::Keychain("The Keychain is locked".into()));
        let not_text = AppError::from(SecretError::NotText);

        assert_eq!(refused.kind(), ErrorKind::Keychain);
        assert_eq!(
            refused.to_string(),
            "Keychain error: The Keychain is locked"
        );
        assert_eq!(not_text.kind(), ErrorKind::Keychain);
        assert_eq!(
            not_text.to_string(),
            "Keychain error: The stored secret is not text"
        );
    }
}
