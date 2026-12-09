use sqlx::mysql::MySqlConnectOptions;

use crate::connection::{ConnectionSpec, Secret};

/// Without TLS support compiled in, `caching_sha2_password` fetches the server's RSA key in
/// plain text; sqlx has no switch to refuse that, so it is only safe on loopback or sockets.
pub(super) fn connect_options(
    spec: &ConnectionSpec,
    password: Option<&Secret>,
) -> MySqlConnectOptions {
    let mut options = MySqlConnectOptions::new()
        .username(&spec.user)
        // Keep server defaults: a SQL client must not alter sql_mode or time_zone.
        .pipes_as_concat(false)
        .no_engine_substitution(false)
        .timezone(None);
    options = match &spec.socket {
        Some(socket) => options.socket(socket),
        None => options.host(&spec.host).port(spec.port),
    };
    if let Some(password) = password {
        options = options.password(password.expose());
    }
    options
}

pub(super) fn with_database(
    options: &MySqlConnectOptions,
    database: Option<&str>,
) -> MySqlConnectOptions {
    match database {
        Some(db) => options.clone().database(db),
        None => options.clone(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn spec(socket: Option<&str>) -> ConnectionSpec {
        ConnectionSpec {
            name: None,
            host: "db.test".into(),
            port: 3307,
            socket: socket.map(Into::into),
            user: "dev".into(),
            database: None,
        }
    }

    #[test]
    fn socket_in_the_spec_is_used_instead_of_host_and_port() {
        let options = connect_options(&spec(Some("/tmp/mysql.sock")), None);
        assert_eq!(
            options.get_socket().and_then(|p| p.to_str()),
            Some("/tmp/mysql.sock")
        );
    }

    #[test]
    fn without_a_socket_host_and_port_come_from_the_spec() {
        let options = connect_options(&spec(None), None);
        assert_eq!(options.get_host(), "db.test");
        assert_eq!(options.get_port(), 3307);
        assert!(options.get_socket().is_none());
    }

    #[test]
    fn username_comes_from_the_spec() {
        let options = connect_options(&spec(None), Some(&Secret::new("pw")));
        assert_eq!(options.get_username(), "dev");
    }

    #[test]
    fn connect_options_select_no_database_until_one_is_given() {
        let options = connect_options(&spec(None), None);
        assert_eq!(options.get_database(), None);
        assert_eq!(
            with_database(&options, Some("wp")).get_database(),
            Some("wp")
        );
        assert_eq!(with_database(&options, None).get_database(), None);
    }
}
