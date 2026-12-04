//! How `databee query` prints a result: aligned columns, tab-separated values or JSON.

use std::borrow::Cow;
use std::fmt::Write;

use clap::ValueEnum;
use serde_json::{Map, Value};

use crate::db::{Cell, ResultSet};

#[derive(ValueEnum, Clone, Copy, Debug, PartialEq, Eq)]
pub enum Format {
    /// Aligned columns under a header, then the row count
    Table,
    /// A header line, then one line per row; tab, newline, carriage return and backslash are
    /// escaped as `\t`, `\n`, `\r` and `\\`
    Tsv,
    /// One array of row objects per result, one per line
    Json,
}

const NULL: &str = "NULL";

pub fn render(result: &ResultSet, format: Format) -> String {
    match format {
        Format::Table => table(result),
        Format::Tsv => tsv(result),
        Format::Json => json(result),
    }
}

/// The note for a result the row limit cut, for stderr.
pub fn truncation_note(result: &ResultSet) -> Option<String> {
    result.truncated.then(|| {
        format!(
            "Showing {} of {} rows; --limit raises the cap (at most {})",
            result.rows.len(),
            result.total_rows,
            crate::reader::MAX_ROWS
        )
    })
}

fn text(cell: &Cell) -> Cow<'_, str> {
    match cell {
        Cell::Null => NULL.into(),
        Cell::Number(s) | Cell::Text(s) | Cell::Temporal(s) | Cell::Json(s) => s.into(),
        Cell::LongText { preview, .. } => format!("{preview}…").into(),
        Cell::Bytes { len, hex_preview } => bytes_text(*len, hex_preview).into(),
    }
}

fn bytes_text(len: usize, hex_preview: &str) -> String {
    let complete = hex_preview.len() / 2 >= len;
    if complete {
        format!("0x{hex_preview}")
    } else {
        format!("0x{hex_preview}… ({len} bytes)")
    }
}

fn escape(text: &str, backslash: bool) -> Cow<'_, str> {
    let special = |c: char| matches!(c, '\t' | '\n' | '\r') || (backslash && c == '\\');
    if !text.contains(special) {
        return text.into();
    }
    let mut escaped = String::with_capacity(text.len() + 8);
    for c in text.chars() {
        match c {
            '\t' => escaped.push_str("\\t"),
            '\n' => escaped.push_str("\\n"),
            '\r' => escaped.push_str("\\r"),
            '\\' if backslash => escaped.push_str("\\\\"),
            c => escaped.push(c),
        }
    }
    escaped.into()
}

fn table(result: &ResultSet) -> String {
    let header: Vec<String> = result
        .columns
        .iter()
        .map(|c| escape(&c.name, false).into_owned())
        .collect();
    let rows: Vec<Vec<String>> = result
        .rows
        .iter()
        .map(|row| {
            row.iter()
                .map(|cell| escape(&text(cell), false).into_owned())
                .collect()
        })
        .collect();
    let mut widths: Vec<usize> = header.iter().map(|h| h.chars().count()).collect();
    for row in &rows {
        for (width, value) in widths.iter_mut().zip(row) {
            *width = (*width).max(value.chars().count());
        }
    }
    let line = |values: &[String]| {
        let padded: Vec<String> = values
            .iter()
            .zip(&widths)
            .map(|(value, width)| format!("{value:<width$}"))
            .collect();
        padded.join("  ").trim_end().to_string()
    };
    let mut out = String::new();
    out.push_str(&line(&header));
    out.push('\n');
    let rule: Vec<String> = widths.iter().map(|w| "-".repeat(*w)).collect();
    out.push_str(&rule.join("  "));
    out.push('\n');
    for row in &rows {
        out.push_str(&line(row));
        out.push('\n');
    }
    let count = result.rows.len();
    let _ = writeln!(out, "{count} row{}", if count == 1 { "" } else { "s" });
    out
}

fn tsv(result: &ResultSet) -> String {
    let mut out = String::new();
    let header: Vec<Cow<str>> = result
        .columns
        .iter()
        .map(|c| escape(&c.name, true))
        .collect();
    out.push_str(&header.join("\t"));
    out.push('\n');
    for row in &result.rows {
        let values: Vec<String> = row
            .iter()
            .map(|cell| escape(&text(cell), true).into_owned())
            .collect();
        out.push_str(&values.join("\t"));
        out.push('\n');
    }
    out
}

/// Integers become JSON numbers; decimals stay strings, so no digit is lost.
fn json_value(cell: &Cell) -> Value {
    match cell {
        Cell::Null => Value::Null,
        Cell::Number(s) => s
            .parse::<i64>()
            .map(Value::from)
            .or_else(|_| s.parse::<u64>().map(Value::from))
            .unwrap_or_else(|_| Value::String(s.clone())),
        cell => Value::String(text(cell).into_owned()),
    }
}

fn json(result: &ResultSet) -> String {
    let rows: Vec<Value> = result
        .rows
        .iter()
        .map(|row| {
            let object: Map<String, Value> = result
                .columns
                .iter()
                .zip(row)
                .map(|(column, cell)| (column.name.clone(), json_value(cell)))
                .collect();
            Value::Object(object)
        })
        .collect();
    format!("{}\n", Value::Array(rows))
}
