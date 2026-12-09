use std::io::BufRead;

use super::args::Args;
use super::connection_url;
use crate::connection::{ConnectionSpec, Secret};

const DEFAULT_HOST: &str = "127.0.0.1";
const DEFAULT_USER: &str = "root";

/// A connection request from the command line, including its password if one was given.
#[derive(Debug, Clone)]
#[cfg_attr(test, derive(PartialEq))]
pub struct Launch {
    pub spec: ConnectionSpec,
    pub password: Option<Secret>,
    pub save_password: bool,
}

pub(super) fn build_launch(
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
    use crate::cli::CliOutcome;
    use crate::cli::testing::{launch, run, run_with};
    use crate::connection::Secret;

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
}
