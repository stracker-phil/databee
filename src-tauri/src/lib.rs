mod address;
mod bus;
mod cli;
mod commands;
pub mod connection;
pub mod db;
mod db_commands;
pub mod decode;
mod deep_link;
#[cfg(debug_assertions)]
mod dev;
mod diagnostics;
mod document;
pub mod error;
mod folders;
mod health;
mod instance;
mod ipc;
mod launch;
mod lens;
mod mcp;
mod menu;
mod query;
mod reader;
mod readout;
mod remote;
mod rules;
mod save_paths;
mod saved;
mod schema;
mod search;
mod secrets;
mod session;
mod stage;
mod state;
#[cfg(test)]
mod statement_counts;
mod store;
mod table_check;
mod terminal;
#[cfg(any(test, debug_assertions, feature = "test-util"))]
pub mod test_support;
mod usage;
mod value;
mod value_counts;
mod window;

use std::path::{Path, PathBuf};

use std::os::unix::net::UnixListener;

use burrow_core::fs::create_private_dir;
use burrow_core::instance::InstanceLock;
use tauri::{AppHandle, Manager};

use crate::cli::CliOutcome;
use crate::ipc::IpcMessage;
use crate::state::{AppState, LostFile};
use crate::store::settings::{LogLevel, Settings};

/// Each build is its own app with its own data (docs/adr/0028).
const IDENTIFIER: &str = if cfg!(debug_assertions) {
    "com.philippstracker.databee.debug"
} else {
    "com.philippstracker.databee"
};
pub const APP_NAME: &str = if cfg!(debug_assertions) {
    "DataBee (Debug)"
} else {
    "DataBee"
};
/// The URL scheme the build registers; `databee://` addresses follow it.
pub const LINK_SCHEME: &str = if cfg!(debug_assertions) {
    "databee-debug"
} else {
    "databee"
};

/// Same directory Tauri resolves as `app_config_dir`, but available before the app starts.
fn config_dir() -> PathBuf {
    home_dir()
        .join("Library/Application Support")
        .join(IDENTIFIER)
}

fn home_dir() -> PathBuf {
    std::env::home_dir()
        .unwrap_or_else(|| fail("Cannot locate the home directory for DataBee's settings"))
}

pub(crate) fn fail(message: &str) -> ! {
    eprintln!("{message}");
    std::process::exit(2);
}

/// Burrow's log plugin; sqlx logs statements at info, and SQL text must not reach the log by default.
fn log_plugin(level: log::LevelFilter) -> tauri::plugin::TauriPlugin<tauri::Wry> {
    let builder = burrow_tauri::log::log_builder().level_for("sqlx", log::LevelFilter::Warn);
    burrow_tauri::log::plugin_with(builder, level)
}

/// The debug build starts with the demo connections (their passwords are in `secrets::app_store`).
#[cfg(debug_assertions)]
fn seed_demo(state: &AppState) {
    if state.config_dir.join("connections.json").exists() {
        return;
    }
    for (spec, _) in test_support::demo_connections() {
        if let Err(e) = tauri::async_runtime::block_on(state.touch_connection(&spec)) {
            log::warn!("Could not add the demo connection: {}", e.log_summary());
        }
    }
}

/// Without the socket the app still runs, only without single-instance handoff.
fn start_ipc(handle: AppHandle, listener: std::io::Result<UnixListener>) {
    let listener = match listener {
        Ok(listener) => listener,
        Err(e) => {
            log::warn!("Cannot listen on the IPC socket: {:?}", e.kind());
            return;
        }
    };
    tauri::async_runtime::spawn(ipc::serve(listener, move |message| {
        launch::on_ipc_message(handle.clone(), message)
    }));
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let config_dir = config_dir();
    if let Err(e) = create_private_dir(&config_dir) {
        eprintln!("Cannot create {}: {e}", config_dir.display());
    }
    let socket = config_dir.join("databee.sock");
    let stored = Settings::peek(&config_dir);

    let outcome = cli::parse(
        std::env::args_os(),
        stored.default_port,
        &mut std::io::stdin().lock(),
        &|key| std::env::var(key).ok(),
    );
    let (message, log_override, hidden) = match outcome {
        Ok(CliOutcome::Exit { message }) => {
            print!("{message}");
            std::process::exit(0);
        }
        Ok(CliOutcome::Run {
            launch,
            log_level,
            hidden,
        }) => (
            launch.map(IpcMessage::from).unwrap_or(IpcMessage::Activate),
            log_level,
            hidden,
        ),
        Ok(CliOutcome::Mcp) => std::process::exit(mcp::run(&config_dir, socket)),
        Ok(CliOutcome::Quit) => {
            instance::forward(&socket, &IpcMessage::Quit);
            fail("DataBee is not running");
        }
        Ok(CliOutcome::Status { json }) => instance::status(&socket, json),
        Ok(CliOutcome::Query(command)) => {
            std::process::exit(terminal::run_query(&config_dir, &socket, command))
        }
        Ok(CliOutcome::Connections { json }) => {
            print!("{}", terminal::connections(&config_dir, json));
            std::process::exit(0);
        }
        Ok(CliOutcome::Remote { message }) => {
            instance::ask(&socket, &message);
            if !matches!(message, IpcMessage::Open { .. }) {
                fail("DataBee is not running");
            }
            (message, None, false)
        }
        Err(message) => {
            eprintln!("error: {message}\n\n{}", cli::help_for(std::env::args_os()));
            std::process::exit(2);
        }
    };

    // `--hidden` leaves a running instance alone: it only asks for the status.
    let forwarded = if hidden {
        &IpcMessage::Status
    } else {
        &message
    };
    let instance_lock = instance::forward_or_lock(&config_dir, &socket, forwarded);

    start_app(
        config_dir,
        &socket,
        &instance_lock,
        message,
        log_override,
        stored.log_level,
        hidden,
    );
}

/// Opens the stores once logging is up, so what they log while opening (a file moved aside) is kept.
fn open_state(
    config_dir: PathBuf,
    log_override: Option<LogLevel>,
) -> tauri::plugin::TauriPlugin<tauri::Wry> {
    burrow_tauri::log::after_logging(move |app| {
        let mut state = AppState::open(&config_dir, secrets::app_store());
        #[cfg(debug_assertions)]
        seed_demo(&state);
        state.log_override = log_override;
        app.manage(state);
        Ok(())
    })
}

/// The socket is bound before the app is built, so a client connecting meanwhile waits instead of finding
/// no instance; only the holder of `instance_lock` may bind it.
fn start_app(
    config_dir: PathBuf,
    socket: &Path,
    instance_lock: &InstanceLock,
    initial: IpcMessage,
    log_override: Option<LogLevel>,
    stored_level: LogLevel,
    hidden: bool,
) {
    let log_level = log_override.unwrap_or(stored_level).into();
    burrow_tauri::log::start(log_level);
    let listener = ipc::bind(socket, instance_lock);
    tauri::Builder::default()
        .manage(remote::Bridge::default())
        .plugin(log_plugin(log_level))
        .plugin(open_state(config_dir.clone(), log_override))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(burrow_tauri::navigation::guard())
        .plugin(stage::init(&config_dir))
        .on_menu_event(|app, event| bus::run_from_menu(app, event.id().as_ref()))
        .on_window_event(|window, event| {
            menu::wake_keys_on(window.app_handle(), event);
            if let tauri::WindowEvent::CloseRequested { api, .. } = event
                && window::hide_instead_of_close(window.app_handle(), window.label())
            {
                api.prevent_close();
            }
        })
        .setup(move |app| {
            log::info!("DataBee {} started", env!("CARGO_PKG_VERSION"));
            let state = app.state::<AppState>();
            if let Some(backup) = app.state::<stage::Stage>().lost_settings() {
                state.report_lost(LostFile::moved(
                    "stage.json",
                    backup,
                    "presentations are off; switch them on in Settings → Presentations and give Stage the new token",
                ));
            }
            let how = usage::launch_how(&initial, hidden);
            usage::manage(app.handle(), state.settings.get().record_usage);
            usage::record(app.handle(), usage::UsageEvent::Launch { how });
            menu::show_first(app.handle());
            state.launches.push(initial);
            state.history.start_writer();
            commands::apply_settings(app.handle(), None, &state.settings.get());
            #[cfg(debug_assertions)]
            dev::apply_window_frame(app.handle());
            if !hidden {
                window::show_main(app.handle());
            }
            start_ipc(app.handle().clone(), listener);
            deep_link::listen(app.handle());
            health::watch::start(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_settings,
            usage::usage_record,
            commands::update_settings,
            commands::get_keybindings,
            commands::edit_keybinding,
            menu::pause_menu_keys,
            menu::check_shortcut,
            commands::get_ui_state,
            commands::set_ui_state,
            commands::open_log_folder,
            diagnostics::app_status,
            commands::open_url,
            commands::open_settings,
            commands::hide_settings,
            bus::run_command,
            commands::choose_save_path,
            commands::take_launch_events,
            commands::list_recents,
            commands::remove_recent,
            commands::connection_footprint,
            commands::take_lost_files,
            commands::rename_connection_slug,
            commands::list_history,
            commands::clear_history,
            commands::log_frontend_error,
            remote::remote_reply,
            db_commands::connect,
            db_commands::disconnect,
            db_commands::list_databases,
            db_commands::list_tables,
            db_commands::describe_table,
            db_commands::refresh_schema,
            db_commands::completion_schema,
            db_commands::use_database,
            db_commands::execute,
            db_commands::cancel_query,
            db_commands::browse_table,
            db_commands::resolve_address,
            db_commands::table_references,
            db_commands::value_condition,
            db_commands::narrow_refusal,
            db_commands::narrow_query,
            db_commands::fetch_cell,
            db_commands::table_select_sql,
            db_commands::plan_change,
            db_commands::discard_change,
            db_commands::apply_changes,
            db_commands::undo_batch,
            health::commands::reconnect_session,
            decode::commands::decode_value,
            decode::commands::edit_serialized,
            rules::commands::presets_list,
            rules::commands::rules_info,
            rules::commands::project_update,
            rules::commands::project_accents,
            rules::commands::project_set_accent,
            rules::commands::project_export,
            rules::commands::project_export_to,
            rules::commands::project_rules,
            rules::commands::table_rules,
            rules::commands::rule_draft,
            rules::commands::coverage_preview,
            rules::commands::reference_coverage,
            document::commands::document,
            document::commands::peek,
            document::commands::table_actions,
            document::commands::preview_action,
            document::commands::queue_action_preview,
            document::commands::watch_start,
            document::commands::watch_poll,
            document::commands::watch_stop,
            document::commands::compare,
            document::commands::snapshot_take,
            document::commands::snapshot_list,
            document::commands::snapshot_diff,
            document::commands::snapshot_delete,
            search::commands::palette_search,
            saved::commands::saved_queries,
            saved::commands::save_query,
            saved::commands::update_saved_query,
            saved::commands::remove_saved_query,
            saved::commands::copy_preset_query_to_project,
            value_counts::value_counts,
            table_check::table_check,
            table_check::table_check_rows,
            readout::commands::readout,
            readout::commands::remember_object,
            readout::commands::readout_watch,
            readout::commands::readout_unwatch,
            readout::commands::readout_watch_label,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| match event {
            // Hiding the last window must not end the app; only Quit does (with an exit code).
            tauri::RunEvent::ExitRequested {
                code: None, api, ..
            } => api.prevent_exit(),
            tauri::RunEvent::Reopen { .. } => window::bring_to_front(app),
            tauri::RunEvent::Exit => {
                if let Err(e) = app.state::<AppState>().history.flush() {
                    log::warn!("Could not save the query history: {}", e.log_summary());
                }
                usage::record(app, usage::UsageEvent::Quit);
                usage::close(app);
            }
            _ => {}
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn configs() -> (serde_json::Value, serde_json::Value) {
        let release = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let debug = serde_json::from_str(include_str!("../tauri.debug.conf.json")).unwrap();
        (release, debug)
    }

    fn manifest_path() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("Cargo.toml")
    }

    #[test]
    fn no_network_crate_is_declared() {
        let manifest = std::fs::read_to_string(manifest_path()).unwrap();
        assert_eq!(
            burrow_core::no_network::declared_network_dependencies(&manifest),
            Vec::<String>::new()
        );
    }

    #[test]
    fn no_network_crate_resolves_into_the_dependency_tree() {
        assert_eq!(
            burrow_core::no_network::resolved_network_crates(&manifest_path()).unwrap(),
            Vec::<String>::new()
        );
    }

    #[test]
    fn version_is_the_same_in_cargo_tauri_config_and_package_json() {
        let (release, _) = configs();
        let package: serde_json::Value = serde_json::from_str(
            &std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../package.json"))
                .unwrap(),
        )
        .unwrap();
        let cargo = env!("CARGO_PKG_VERSION");

        assert_eq!(
            release["version"],
            serde_json::json!(cargo),
            "tauri.conf.json"
        );
        assert_eq!(package["version"], serde_json::json!(cargo), "package.json");
        let parts: Vec<&str> = cargo.split('.').collect();
        assert!(
            parts.len() == 3
                && parts
                    .iter()
                    .all(|part| !part.is_empty() && part.chars().all(|c| c.is_ascii_digit())),
            "{cargo}"
        );
    }

    fn this_build() -> serde_json::Value {
        let (release, debug) = configs();
        if cfg!(debug_assertions) {
            debug
        } else {
            release
        }
    }

    #[test]
    fn identifier_matches_the_tauri_config() {
        assert_eq!(this_build()["identifier"], serde_json::json!(IDENTIFIER));
    }

    #[test]
    fn app_name_matches_the_product_name_in_the_tauri_config() {
        assert_eq!(this_build()["productName"], serde_json::json!(APP_NAME));
    }

    #[test]
    fn link_scheme_matches_the_deep_link_scheme_in_the_tauri_config() {
        assert_eq!(
            this_build()["plugins"]["deep-link"]["desktop"]["schemes"],
            serde_json::json!([LINK_SCHEME])
        );
    }

    #[test]
    fn the_debug_build_differs_from_the_release_build_in_name_identifier_and_scheme() {
        let (release, debug) = configs();
        assert_eq!(release["productName"], "DataBee");
        assert_eq!(release["identifier"], "com.philippstracker.databee");
        assert_eq!(debug["productName"], "DataBee (Debug)");
        assert_eq!(
            debug["identifier"],
            serde_json::json!(format!("{}.debug", release["identifier"].as_str().unwrap()))
        );
        let schemes = |config: &serde_json::Value| {
            config["plugins"]["deep-link"]["desktop"]["schemes"].clone()
        };
        assert_eq!(schemes(&release), serde_json::json!(["databee"]));
        assert_eq!(schemes(&debug), serde_json::json!(["databee-debug"]));
    }
}
