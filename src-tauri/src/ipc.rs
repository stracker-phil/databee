//! Single-instance handoff over `burrow_core::ipc`: a second `databee` process sends its launch request
//! over a Unix socket (mode 0600, same user only) to the running app and exits, so a forwarded password
//! never appears in the running app's argv. The process that becomes the app keeps its own argv,
//! including a password given in the URL.
//!
//! One JSON line per connection. A bare `IpcMessage` (the one-way form) is acknowledged with the line
//! `ok` before it is handled; `{ "id", "message" }` is answered with `{ "id", "ok", "result", "error" }`
//! once it is handled, and a line this build cannot read with an error reply. Errors are plain strings.

use std::io;
use std::os::unix::net::UnixListener;
use std::path::Path;
use std::time::Duration;

use burrow_core::ipc::{self, Handler};
use serde::{Deserialize, Serialize, Serializer};

use crate::cli::Launch;
use burrow_core::secrets::serialize_exposed;

use crate::connection::{ConnectionSpec, Secret};

pub use burrow_core::ipc::bind;

/// The plain password, on the socket to the running app only; Burrow's `serialize_exposed` takes no `Option`.
fn serialize_password<S: Serializer>(
    password: &Option<Secret>,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    match password {
        Some(secret) => serialize_exposed(secret, serializer),
        None => serializer.serialize_none(),
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[cfg_attr(test, derive(PartialEq))]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum IpcMessage {
    #[serde(rename_all = "camelCase")]
    Launch {
        spec: ConnectionSpec,
        #[serde(serialize_with = "serialize_password")]
        password: Option<Secret>,
        save_password: bool,
    },
    Error {
        message: String,
    },
    Activate,
    /// `address` is an address, or an entity shorthand (`order 4711`) in the session of
    /// `connection` (a slug; the active session when `None`).
    Open {
        address: String,
        #[serde(default)]
        connection: Option<String>,
        #[serde(default)]
        focus: bool,
    },
    /// Runs a command of the page's command registry.
    Command {
        id: String,
    },
    /// Replies with the active tab's address, or `null`.
    Current,
    /// Replies with `{"running": true, "windowVisible": …}`; answered by Rust, also while the window is hidden.
    Status,
    /// Quits the app the way the menu does, so it saves its state on the way out.
    Quit,
    /// Runs JavaScript in the window (used by scripts/dev to drive the UI).
    #[cfg(debug_assertions)]
    Eval {
        js: String,
    },
}

impl IpcMessage {
    /// The message type for logs; never its contents (passwords, scripts).
    pub fn kind(&self) -> &'static str {
        match self {
            IpcMessage::Launch { .. } => "Launch",
            IpcMessage::Error { .. } => "Error",
            IpcMessage::Activate => "Activate",
            IpcMessage::Open { .. } => "Open",
            IpcMessage::Command { .. } => "Command",
            IpcMessage::Current => "Current",
            IpcMessage::Status => "Status",
            IpcMessage::Quit => "Quit",
            #[cfg(debug_assertions)]
            IpcMessage::Eval { .. } => "Eval",
        }
    }
}

impl From<Launch> for IpcMessage {
    fn from(l: Launch) -> Self {
        IpcMessage::Launch {
            spec: l.spec,
            password: l.password,
            save_password: l.save_password,
        }
    }
}

/// What handling a message produced: a JSON result, or an error for the sender.
pub type HandlerResult = Result<serde_json::Value, String>;

/// How long either side waits for the other's line.
pub const TIMEOUT: Duration = Duration::from_secs(5);

/// Handles every message with a function, so the app and tests serve the same way.
struct FnHandler<F>(F);

impl<F, Fut> Handler for FnHandler<F>
where
    F: Fn(IpcMessage) -> Fut + Send + Sync + 'static,
    Fut: Future<Output = HandlerResult> + Send,
{
    type Message = IpcMessage;
    type Result = serde_json::Value;
    type Error = String;

    fn kind(message: &IpcMessage) -> &'static str {
        message.kind()
    }

    fn handle(&self, message: IpcMessage) -> impl Future<Output = HandlerResult> + Send {
        (self.0)(message)
    }

    fn malformed(&self) -> String {
        "The running DataBee did not understand the request; this command may be newer than the app"
            .into()
    }
}

/// Calls `handler` for every message on the listener and writes each request's result back to its client.
pub async fn serve<F, Fut>(listener: UnixListener, handler: F)
where
    F: Fn(IpcMessage) -> Fut + Send + Sync + 'static,
    Fut: Future<Output = HandlerResult> + Send,
{
    ipc::serve(listener, FnHandler(handler), TIMEOUT).await;
}

/// Sends `message` as a request and waits for its outcome; `None` when nothing listens.
pub fn request(socket: &Path, message: &IpcMessage) -> io::Result<Option<HandlerResult>> {
    ipc::request(socket, message, TIMEOUT).map_err(|e| {
        if ipc::is_unusable_reply(&e) {
            io::Error::other(
                "the running DataBee instance did not answer the request; it may be older than this command",
            )
        } else {
            e
        }
    })
}

/// Binds `socket` under a fresh instance lock, which the caller keeps while the listener serves.
#[cfg(test)]
pub(crate) fn bind_for_test(socket: &Path) -> (UnixListener, burrow_core::instance::InstanceLock) {
    let dir = socket.parent().unwrap();
    let lock = burrow_core::instance::lock(dir, "test.lock")
        .unwrap()
        .unwrap();
    (ipc::bind(socket, &lock).unwrap(), lock)
}

#[cfg(test)]
mod tests {
    use std::io::{BufRead, BufReader, Write};

    use burrow_core::instance::InstanceLock;
    use burrow_core::ipc::Forward;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::sync::mpsc;

    use super::*;

    fn spec() -> ConnectionSpec {
        ConnectionSpec {
            name: None,
            host: "127.0.0.1".into(),
            port: 3306,
            socket: None,
            user: "wp".into(),
            database: Some("site".into()),
        }
    }

    fn serve_into_channel(socket: &Path) -> (mpsc::UnboundedReceiver<IpcMessage>, InstanceLock) {
        let (tx, rx) = mpsc::unbounded_channel();
        let (listener, lock) = bind_for_test(socket);
        tokio::spawn(serve(listener, move |m| {
            let _ = tx.send(m);
            async { Ok(serde_json::Value::Null) }
        }));
        (rx, lock)
    }

    fn serve_answering(socket: &Path) -> InstanceLock {
        let (listener, lock) = bind_for_test(socket);
        tokio::spawn(serve(listener, |m| async move {
            match m {
                IpcMessage::Command { id } => Ok(serde_json::json!({ "ran": id })),
                other => Err(format!("cannot handle {}", other.kind())),
            }
        }));
        lock
    }

    async fn ask(socket: &Path, message: IpcMessage) -> io::Result<Option<HandlerResult>> {
        let socket = socket.to_path_buf();
        tokio::task::spawn_blocking(move || request(&socket, &message))
            .await
            .unwrap()
    }

    async fn forward(socket: &Path, message: IpcMessage) -> Forward {
        let socket = socket.to_path_buf();
        tokio::task::spawn_blocking(move || ipc::try_forward(&socket, &message, TIMEOUT))
            .await
            .unwrap()
            .unwrap()
    }

    /// Sends raw bytes and returns whatever the server answers before closing.
    async fn raw_exchange(socket: &Path, bytes: &[u8]) -> String {
        let mut stream = tokio::net::UnixStream::connect(socket).await.unwrap();
        let _ = stream.write_all(bytes).await;
        let mut reply = String::new();
        let _ = stream.read_to_string(&mut reply).await;
        reply
    }

    #[tokio::test]
    async fn successful_request_is_answered_with_the_handler_result() {
        let dir = tempfile::tempdir().unwrap();
        let socket = dir.path().join("db.sock");
        let _lock = serve_answering(&socket);

        let reply = ask(
            &socket,
            IpcMessage::Command {
                id: "view.sidebar".into(),
            },
        )
        .await
        .unwrap();

        assert_eq!(
            reply,
            Some(Ok(serde_json::json!({ "ran": "view.sidebar" })))
        );
    }

    #[tokio::test]
    async fn failing_request_is_answered_with_the_handler_error() {
        let dir = tempfile::tempdir().unwrap();
        let socket = dir.path().join("db.sock");
        let _lock = serve_answering(&socket);

        let reply = ask(&socket, IpcMessage::Current).await.unwrap();

        assert_eq!(reply, Some(Err("cannot handle Current".to_string())));
    }

    #[tokio::test]
    async fn one_way_message_is_acknowledged_with_ok_and_reaches_the_handler() {
        let dir = tempfile::tempdir().unwrap();
        let socket = dir.path().join("db.sock");
        let (mut rx, _lock) = serve_into_channel(&socket);

        let line = format!(
            "{}\n",
            serde_json::to_string(&IpcMessage::Activate).unwrap()
        );
        assert_eq!(raw_exchange(&socket, line.as_bytes()).await, "ok\n");
        assert_eq!(rx.recv().await.unwrap(), IpcMessage::Activate);
    }

    #[tokio::test]
    async fn malformed_request_is_answered_with_an_error_under_its_id() {
        let dir = tempfile::tempdir().unwrap();
        let socket = dir.path().join("db.sock");
        let _lock = serve_answering(&socket);

        let reply =
            raw_exchange(&socket, b"{\"id\":\"1\",\"message\":{\"type\":\"nope\"}}\n").await;
        let reply: serde_json::Value = serde_json::from_str(&reply).unwrap();

        assert_eq!(reply["id"], "1");
        assert_eq!(reply["ok"], false);
        assert!(
            reply["error"]
                .as_str()
                .unwrap()
                .contains("did not understand")
        );
    }

    #[tokio::test]
    async fn malformed_line_is_answered_with_an_error_and_reaches_no_handler() {
        let dir = tempfile::tempdir().unwrap();
        let socket = dir.path().join("db.sock");
        let (mut rx, _lock) = serve_into_channel(&socket);

        let reply = raw_exchange(&socket, b"{\"type\": nope\n").await;
        let reply: serde_json::Value = serde_json::from_str(&reply).unwrap();
        assert_eq!(reply["ok"], false);

        assert_eq!(
            forward(&socket, IpcMessage::Activate).await,
            Forward::Delivered
        );
        assert_eq!(rx.recv().await.unwrap(), IpcMessage::Activate);
    }

    #[test]
    fn request_without_a_socket_returns_none() {
        let dir = tempfile::tempdir().unwrap();
        let reply = request(&dir.path().join("none.sock"), &IpcMessage::Current).unwrap();
        assert_eq!(reply, None);
    }

    #[test]
    fn an_answer_that_is_no_reply_says_the_instance_may_be_older() {
        let dir = tempfile::tempdir().unwrap();
        let socket = dir.path().join("db.sock");
        let listener = UnixListener::bind(&socket).unwrap();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut line = String::new();
            BufReader::new(stream.try_clone().unwrap())
                .read_line(&mut line)
                .unwrap();
            stream.write_all(b"ok\n").unwrap();
        });

        let error = request(&socket, &IpcMessage::Current).unwrap_err();

        server.join().unwrap();
        assert_eq!(
            error.to_string(),
            "the running DataBee instance did not answer the request; it may be older than this command"
        );
    }

    #[tokio::test]
    async fn status_and_quit_are_sent_by_type_and_reach_the_handler() {
        let dir = tempfile::tempdir().unwrap();
        let socket = dir.path().join("db.sock");
        let (mut rx, _lock) = serve_into_channel(&socket);

        for (message, wire) in [(IpcMessage::Status, "status"), (IpcMessage::Quit, "quit")] {
            assert_eq!(
                serde_json::to_value(&message).unwrap(),
                serde_json::json!({ "type": wire })
            );
            assert_eq!(forward(&socket, message.clone()).await, Forward::Delivered);
            assert_eq!(rx.recv().await.unwrap(), message);
        }
    }

    #[test]
    fn debug_output_redacts_the_launch_password() {
        let message = IpcMessage::Launch {
            spec: spec(),
            password: Some(Secret::new("pw-secret")),
            save_password: false,
        };
        assert!(!format!("{message:?}").contains("pw-secret"));
    }

    #[tokio::test]
    async fn running_instance_receives_forwarded_launch_with_password() {
        let dir = tempfile::tempdir().unwrap();
        let socket = dir.path().join("db.sock");
        let (mut rx, _lock) = serve_into_channel(&socket);

        let launch = Launch {
            spec: spec(),
            password: Some(Secret::new("pw")),
            save_password: true,
        };
        let forwarded = forward(&socket, IpcMessage::from(launch.clone())).await;

        assert_eq!(forwarded, Forward::Delivered);
        assert_eq!(rx.recv().await.unwrap(), IpcMessage::from(launch));
    }
}
