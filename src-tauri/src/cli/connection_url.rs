use url::{Host, Url};

use crate::connection::Secret;

#[derive(Default)]
pub(super) struct UrlParts {
    pub host: Option<String>,
    pub port: Option<u16>,
    pub socket: Option<String>,
    pub user: Option<String>,
    pub database: Option<String>,
}

pub(super) fn parse_url(raw: &str) -> Result<(UrlParts, Option<Secret>), String> {
    if !raw.contains("://") {
        return Err(format!("`{raw}` is neither a command nor a connection URL"));
    }
    let url = Url::parse(raw).map_err(|e| format!("Invalid connection URL: {e}"))?;
    if !matches!(url.scheme(), "mysql" | "mariadb") {
        return Err(format!(
            "Unsupported URL scheme '{}', expected mysql:// or mariadb://",
            url.scheme()
        ));
    }
    let decode = |s: &str| {
        percent_decode(s)
            .map_err(|_| "Connection URL contains invalid percent-encoding".to_string())
    };
    let non_empty = |s: String| (!s.is_empty()).then_some(s);

    let user = non_empty(decode(url.username())?);
    let password = url.password().map(decode).transpose()?.map(Secret::new);
    let segments: Vec<&str> = url
        .path_segments()
        .map(|s| s.filter(|s| !s.is_empty()).collect())
        .unwrap_or_default();
    let database = match segments.as_slice() {
        [] => None,
        [db] => non_empty(decode(db)?),
        _ => return Err("Connection URL path must name a single database".into()),
    };
    let socket = url
        .query_pairs()
        .find(|(k, _)| k == "socket")
        .and_then(|(_, v)| non_empty(v.into_owned()));
    let host = url.host().and_then(|h| match h {
        // `Host::to_string` keeps the brackets, which sqlx can't resolve.
        Host::Ipv6(addr) => Some(addr.to_string()),
        other => non_empty(other.to_string()),
    });

    Ok((
        UrlParts {
            host,
            port: url.port(),
            socket,
            user,
            database,
        },
        password,
    ))
}

fn percent_decode(s: &str) -> Result<String, std::str::Utf8Error> {
    percent_encoding::percent_decode_str(s)
        .decode_utf8()
        .map(|c| c.into_owned())
}
