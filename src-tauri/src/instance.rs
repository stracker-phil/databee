//! A new process and the running DataBee: handing a launch over, taking the instance lock, and asking
//! the running app on behalf of a subcommand (Burrow's `instance` and `ipc`, in DataBee's words).

use std::path::Path;

use burrow_core::instance::{self, InstanceLock, Launch, LaunchError, Timeouts};
use burrow_core::ipc::{self as burrow_ipc, Forward};

use crate::fail;
use crate::ipc::{self, IpcMessage, TIMEOUT};

const LOCK_NAME: &str = "databee.lock";
const TIMEOUTS: Timeouts = Timeouts {
    reply: TIMEOUT,
    startup: TIMEOUT,
};

/// Exits when a running instance takes the message; otherwise returns the instance lock, held for the
/// app's lifetime so two launches that both find no listener can't both start. Exits when the lock
/// cannot be taken at all: without it a second process could load and repair the stores beside the
/// running app.
pub fn forward_or_lock(config_dir: &Path, socket: &Path, message: &IpcMessage) -> InstanceLock {
    match instance::forward_or_lock(config_dir, LOCK_NAME, socket, message, TIMEOUTS) {
        Ok(Launch::Forwarded) => std::process::exit(0),
        Ok(Launch::Owner(lock)) => lock,
        Err(LaunchError::Rejected) => fail(REJECTED),
        Err(LaunchError::Unreachable(e)) => fail(&unreachable(e)),
        Err(LaunchError::Lock(e)) => fail(&format!("Cannot lock the DataBee instance: {e}")),
        Err(LaunchError::NoAnswer) => {
            fail("Another DataBee instance is starting but does not answer")
        }
    }
}

const REJECTED: &str = "The running DataBee instance did not accept the request";

fn unreachable(e: impl std::fmt::Display) -> String {
    format!("Could not reach the running DataBee instance: {e}")
}

/// Exits when a running instance answers or refuses the message; returns when none is listening.
pub fn forward(socket: &Path, message: &IpcMessage) {
    match burrow_ipc::try_forward(socket, message, TIMEOUT) {
        Ok(Forward::Delivered) => std::process::exit(0),
        Ok(Forward::NoInstance) => {}
        Ok(Forward::Rejected) => fail(REJECTED),
        Err(e) => fail(&unreachable(e)),
    }
}

/// Exits with the running instance's answer; returns when none is listening.
pub fn ask(socket: &Path, message: &IpcMessage) {
    match ipc::request(socket, message) {
        Ok(None) => {}
        Ok(Some(Ok(result))) => {
            if !result.is_null() {
                println!("{result}");
            }
            std::process::exit(0);
        }
        Ok(Some(Err(error))) => {
            eprintln!("{error}");
            std::process::exit(1);
        }
        Err(e) => fail(&unreachable(e)),
    }
}

/// `databee status`: prints the running app's answer, or that none runs; always exits.
pub fn status(socket: &Path, json: bool) -> ! {
    let reply = match ipc::request(socket, &IpcMessage::Status) {
        Ok(None) => serde_json::json!({ "running": false }),
        Ok(Some(outcome)) => outcome.unwrap_or_else(|error| fail(&error)),
        Err(e) => fail(&unreachable(e)),
    };
    if json {
        println!("{reply}");
    } else if reply["running"] != true {
        println!("DataBee is not running");
    } else if reply["windowVisible"] == true {
        println!("DataBee is running; its window shows");
    } else {
        println!("DataBee is running; its window is hidden");
    }
    std::process::exit(0);
}
