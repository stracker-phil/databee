//! Plans an action on a row or a table. Structured effects are planned as `where_changes`
//! updates and deletes, which read the rows first and keep their before-image for undo; `set`
//! values are resolved to literals first, so the plan writes what the preview shows. Free SQL is
//! planned as written, without undo, its `preview_sql` result in the description.

use std::collections::BTreeMap;

use super::super::own;
use super::params::{self, ParamValue};
use super::preview::{self, Planned};
use super::rules;
use crate::address::{Address, Target};
use crate::db::browse::equals_sql;
use crate::db::changes::{Plan, restore_literal};
use crate::db::where_changes::{self, RowsDelete, RowsUpdate};
use crate::db::{Write, sql_of};
use crate::error::{AppError, AppResult};
use crate::query::Ctx;
use crate::rules::actions::{ActionEffect, ActionScope, DeleteSpec, SetValue, UpdateStep};
use crate::rules::condition::{conditions_sql, holds};
use crate::rules::effective::RuleAction;
use crate::rules::placeholder::{Placeholder, render, scan};
use crate::value::{ResultValues, Value};

/// What an action's SQL is rendered with.
struct Scope<'a> {
    ctx: &'a Ctx<'a>,
    action: &'a RuleAction,
    /// The row's key filter, for a row action.
    row: Option<String>,
    /// The row's single-column key, for `{id}`.
    id: Option<String>,
    params: BTreeMap<String, ParamValue>,
}

/// How a row action's step finds its rows; a table action selects by `when` and `where` only.
#[derive(Clone, Copy)]
enum Selection<'a> {
    /// The action's row itself.
    Row,
    /// The rows whose `key` (default: the table's primary key) holds `{id}`.
    ByKey(Option<&'a str>),
}

/// The plan of action `name` on the row or table at `address` (a table address without a filter
/// for a table action).
#[cfg(test)]
pub async fn plan(
    ctx: &Ctx<'_>,
    address: &Address,
    name: &str,
    given: &BTreeMap<String, String>,
) -> AppResult<Plan> {
    Ok(planned(ctx, address, name, given).await?.plan)
}

/// The plan of `plan` and the rows and values it writes.
pub async fn planned(
    ctx: &Ctx<'_>,
    address: &Address,
    name: &str,
    given: &BTreeMap<String, String>,
) -> AppResult<Planned> {
    let (table, filter) = match &address.target {
        Target::Table { table, filter } if filter.is_empty() => (table.clone(), None),
        _ => {
            let (table, filter) = own::row_filter(ctx, address)?;
            (table, Some(filter))
        }
    };
    let scope = if filter.is_some() {
        ActionScope::Row
    } else {
        ActionScope::Table
    };
    let action = rules(ctx, &table, scope)
        .find(|a| a.rule.name == name)
        .ok_or_else(|| AppError::InvalidInput(format!("`{table}` has no action `{name}`")))?;
    let (row, id) = match &filter {
        Some(filter) => {
            let loaded = own::load(ctx, &table, filter).await?;
            if !holds(&action.when, |column| loaded.column_text(column)) {
                return Err(AppError::InvalidInput(format!(
                    "`{name}` does not apply to this row"
                )));
            }
            let id = loaded.id(ctx).map(str::to_string);
            (Some(equals_sql(ctx.dialect, filter)), id)
        }
        None => (None, None),
    };
    let params = params::values(ctx, name, &action.rule.params, given).await?;
    let scope = Scope {
        ctx,
        action,
        row,
        id,
        params,
    };
    let (db, database) = (ctx.session.db.as_ref(), ctx.database.as_str());
    let planned = match &action.rule.effect {
        ActionEffect::Update(steps) => {
            let mut updates = scope.updates(steps)?;
            let new_values = resolve(ctx, &mut updates).await?;
            let (plan, befores) =
                where_changes::plan_update(db, database, &updates, ctx.timeout).await?;
            Planned {
                rows: preview::updated_rows(&updates, &befores, &new_values),
                plan,
                sql: Vec::new(),
            }
        }
        ActionEffect::Delete(spec) => {
            let delete = scope.delete(spec)?;
            let (plan, rows) =
                where_changes::plan_delete(db, database, &delete, ctx.timeout).await?;
            Planned {
                rows: preview::deleted_rows(&delete, &rows),
                plan,
                sql: Vec::new(),
            }
        }
        ActionEffect::Sql { sql, preview_sql } => {
            let plan = scope.free_sql(sql, preview_sql.as_deref()).await?;
            Planned {
                sql: sql_of(&plan.statements),
                plan,
                rows: Vec::new(),
            }
        }
    };
    Ok(Planned {
        plan: named(name, planned.plan),
        ..planned
    })
}

/// Evaluates every `set` value in one `SELECT` and puts its result in as a literal, so
/// `UTC_TIMESTAMP()` is the same moment in every step and in the preview. The values, per update
/// and column.
async fn resolve(ctx: &Ctx<'_>, updates: &mut [RowsUpdate]) -> AppResult<Vec<Vec<Value>>> {
    let exprs: Vec<&str> = updates
        .iter()
        .flat_map(|u| u.set.iter().map(|(_, expr)| expr.as_str()))
        .collect();
    if exprs.is_empty() {
        return Ok(vec![Vec::new(); updates.len()]);
    }
    let result = ctx.fetch(&format!("SELECT {}", exprs.join(", "))).await?;
    let row = result
        .rows
        .first()
        .filter(|row| row.len() == exprs.len())
        .ok_or_else(|| AppError::InvalidInput("The `set` values did not resolve".into()))?;
    let values = ResultValues::new(&result);
    let mut index = 0;
    let mut resolved = Vec::with_capacity(updates.len());
    for update in updates.iter_mut() {
        let mut news = Vec::with_capacity(update.set.len());
        for (column, expr) in &mut update.set {
            *expr = restore_literal(ctx.dialect, &row[index]).ok_or_else(|| {
                AppError::InvalidInput(format!("`{column}` resolves to a binary value"))
            })?;
            news.push(values.value(0, index, None));
            index += 1;
        }
        resolved.push(news);
    }
    Ok(resolved)
}

fn named(name: &str, plan: Plan) -> Plan {
    Plan {
        description: format!("{name}: {}", plan.description),
        ..plan
    }
}

/// A value placeholder that is the whole text. A lone `{p}` is text, not a value.
fn is_lone_placeholder(text: &str) -> bool {
    match scan(text).as_slice() {
        [(range, placeholder)] => {
            range.len() == text.len()
                && !matches!(
                    placeholder,
                    Placeholder::Prefix | Placeholder::NetworkPrefix
                )
        }
        _ => false,
    }
}

impl Scope<'_> {
    fn updates(&self, steps: &[UpdateStep]) -> AppResult<Vec<RowsUpdate>> {
        steps
            .iter()
            .filter_map(|step| self.update(step).transpose())
            .collect()
    }

    fn delete(&self, spec: &DeleteSpec) -> AppResult<RowsDelete> {
        let table = &self.action.rule.table;
        Ok(RowsDelete {
            table: table.clone(),
            key_columns: self.key_columns(table)?,
            filter: self.filter(table, Selection::Row, spec.r#where.as_deref())?,
        })
    }

    /// `None` for a step on a table this database does not have.
    fn update(&self, step: &UpdateStep) -> AppResult<Option<RowsUpdate>> {
        let table = match &step.table {
            None => self.action.rule.table.clone(),
            Some(name) => {
                let Some(table) = self.ctx.rules.applied.existing_table(name) else {
                    return Ok(None);
                };
                table
            }
        };
        let key = step.key.as_deref();
        let selection = if step.table.is_none() && key.is_none() {
            Selection::Row
        } else {
            Selection::ByKey(key)
        };
        let set = step
            .set
            .iter()
            .map(|(column, value)| {
                let expr = match value {
                    SetValue::Text(text) => self.text(text)?,
                    SetValue::Sql { sql } => self.sql(sql)?,
                };
                Ok((column.clone(), expr))
            })
            .collect::<AppResult<Vec<_>>>()?;
        Ok(Some(RowsUpdate {
            key_columns: self.key_columns(&table)?,
            filter: self.filter(&table, selection, step.r#where.as_deref())?,
            table,
            set,
        }))
    }

    fn key_columns(&self, table: &str) -> AppResult<Vec<String>> {
        let key = self.ctx.primary_key(table);
        if key.is_empty() {
            return Err(AppError::InvalidInput(format!(
                "`{table}` has no primary key"
            )));
        }
        Ok(key.to_vec())
    }

    /// The `selection` on a row action, the action's `when` on its own table, the step's `where`.
    fn filter(
        &self,
        table: &str,
        selection: Selection<'_>,
        r#where: Option<&str>,
    ) -> AppResult<String> {
        let ctx = self.ctx;
        let mut parts = Vec::new();
        if let Some(row) = &self.row {
            match selection {
                Selection::Row => parts.push(row.clone()),
                Selection::ByKey(key) => {
                    let column = match key {
                        Some(key) => key,
                        None => ctx.schema.key_column(table)?,
                    };
                    parts.push(format!("{} = {}", ctx.ident(column), self.id_literal()?));
                }
            }
        }
        if table == self.action.rule.table {
            let table_ref = ctx.table_ref(table);
            parts.extend(conditions_sql(ctx.dialect, &table_ref, &self.action.when));
        }
        if let Some(w) = r#where {
            parts.push(format!("({})", self.sql(w)?));
        }
        if parts.is_empty() {
            return Err(AppError::InvalidInput(
                "A table action selects its rows by `where`".into(),
            ));
        }
        Ok(parts.join(" AND "))
    }

    /// `{id}` as a number when it is stored as one, else as a string literal: `0123` stays text, so
    /// it never matches other keys by numeric comparison.
    fn id_literal(&self) -> AppResult<String> {
        let id = self.id.as_deref().ok_or_else(|| {
            AppError::InvalidInput("`{id}` needs a row with a single-column key".into())
        })?;
        Ok(match id.parse::<u64>() {
            Ok(n) if n.to_string() == id => n.to_string(),
            _ => self.ctx.literal(id),
        })
    }

    /// Preset SQL with every placeholder as an SQL literal.
    fn sql(&self, sql: &str) -> AppResult<String> {
        self.render(sql, true)
    }

    /// A text `set` value: a lone placeholder is its literal (NULL stays NULL); otherwise the
    /// placeholders are filled in as text and the whole is one string literal.
    fn text(&self, text: &str) -> AppResult<String> {
        if is_lone_placeholder(text) {
            return self.render(text, true);
        }
        Ok(self.ctx.literal(&self.render(text, false)?))
    }

    fn render(&self, sql: &str, literals: bool) -> AppResult<String> {
        let sql = if literals {
            self.ctx.preset_sql(sql)
        } else {
            self.ctx.rules.applied.expand(sql)
        };
        render(&sql, |placeholder| self.value(placeholder, literals))
            .map_err(|missing| AppError::InvalidInput(format!("`{missing}` has no value here")))
    }

    fn value(&self, placeholder: Placeholder<'_>, literal: bool) -> Option<String> {
        match placeholder {
            Placeholder::Id if literal => self.id_literal().ok(),
            Placeholder::Id => self.id.clone(),
            Placeholder::Param(name) => {
                let value = self.params.get(name)?;
                Some(if literal {
                    value.literal(self.ctx)
                } else {
                    value.text()
                })
            }
            Placeholder::Prefix
            | Placeholder::NetworkPrefix
            | Placeholder::Owner(_)
            | Placeholder::Meta(_) => None,
        }
    }

    async fn free_sql(&self, sql: &str, preview_sql: Option<&str>) -> AppResult<Plan> {
        let ctx = self.ctx;
        let statement = self.sql(sql)?;
        let preview = match preview_sql {
            Some(preview) => {
                let result = ctx.fetch(&self.sql(preview)?).await?;
                let value = result
                    .rows
                    .first()
                    .and_then(|row| row.first()?.as_text().map(str::to_string))
                    .unwrap_or_else(|| "NULL".into());
                format!("; preview_sql: {value}")
            }
            None => String::new(),
        };
        Ok(Plan {
            description: format!("free SQL on {} (no undo{preview})", self.action.rule.table),
            statements: vec![Write::unchecked(statement)],
            undo: Vec::new(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Cell;
    use crate::document::actions::preview::{PreviewRow, Previews, RowChange};
    use crate::query::testing::{Rig, count, num, result, shop, text};

    const ACTIONS: &str = r#"
[[action]]
name = "rename"
table = "orders"
params = [{ name = "status" }]
update = [{ set = { status = "{param.status}" } }]

[[action]]
name = "purge"
table = "log"
scope = "table"
params = [{ name = "msg" }]
sql = "DELETE FROM {p}log WHERE msg = {param.msg}"
preview_sql = "SELECT COUNT(*) FROM {p}log WHERE msg = {param.msg}"

[[action]]
name = "touch"
table = "orders"
params = [{ name = "status" }]
update = [
  { set = { status = "{param.status}", created_gmt = { sql = "UTC_TIMESTAMP()" } } },
  { table = "log", key = "order_id", set = { at_gmt = { sql = "UTC_TIMESTAMP()" } } },
]

[[action]]
name = "forget"
table = "people"
scope = "table"
delete = { where = "name = ''" }
"#;

    fn given(name: &str, value: &str) -> BTreeMap<String, String> {
        BTreeMap::from([(name.to_string(), value.to_string())])
    }

    #[tokio::test]
    async fn a_quote_in_a_param_value_is_escaped_in_an_update_statement() {
        let db = shop()
            .on("SELECT 'it''s'", result(&["v"], vec![vec![text("it's")]]))
            .on(
                "SELECT t.*",
                result(&["id", "status"], vec![vec![num("1"), text("open")]]),
            )
            .on(
                "SELECT `id`, `status`",
                result(&["id", "status"], vec![vec![num("1"), text("open")]]),
            );
        let rig = Rig::new(db, ACTIONS);
        let ctx = rig.ctx().await;
        let address = ctx.row_address("f_orders", "1");

        let plan = plan(&ctx, &address, "rename", &given("status", "it's"))
            .await
            .unwrap();

        assert_eq!(plan.description, "rename: Update 1 f_orders row");
        assert_eq!(
            sql_of(&plan.statements),
            ["UPDATE `wp`.`f_orders` SET `status` = 'it''s' WHERE `id` IN ('1')"]
        );
        assert_eq!(
            sql_of(&plan.undo),
            ["UPDATE `wp`.`f_orders` SET `status` = 'open' WHERE `id` = '1'"]
        );
    }

    #[tokio::test]
    async fn a_quote_in_a_param_value_is_escaped_in_free_sql_and_its_preview() {
        let rig = Rig::new(shop().on("SELECT COUNT(*)", count(3)), ACTIONS);
        let ctx = rig.ctx().await;
        let address = ctx.address(Target::Table {
            table: "f_log".into(),
            filter: Vec::new(),
        });

        let plan = plan(&ctx, &address, "purge", &given("msg", "it's"))
            .await
            .unwrap();

        assert_eq!(
            sql_of(&plan.statements),
            ["DELETE FROM `wp`.f_log WHERE msg = 'it''s'"]
        );
        assert!(plan.undo.is_empty());
        assert_eq!(
            plan.description,
            "purge: free SQL on f_log (no undo; preview_sql: 3)"
        );
        assert_eq!(
            rig.db.queries(),
            ["SELECT COUNT(*) FROM `wp`.f_log WHERE msg = 'it''s'"]
        );
    }

    fn columns(row: &PreviewRow) -> Vec<(String, Cell, Cell)> {
        match &row.change {
            RowChange::Update { columns } => columns
                .iter()
                .map(|c| (c.column.clone(), c.old.raw.clone(), c.new.raw.clone()))
                .collect(),
            RowChange::Delete => Vec::new(),
        }
    }

    fn key(row: &PreviewRow) -> Vec<(&str, &str)> {
        row.key
            .0
            .iter()
            .map(|part| (part.column.as_str(), part.value.as_str()))
            .collect()
    }

    #[tokio::test]
    async fn an_update_preview_shows_each_rows_old_and_new_values_and_writes_the_resolved_ones() {
        let now = "2026-10-17 12:34:56";
        let db = shop()
            .on(
                "SELECT UTC_TIMESTAMP(), 'done', UTC_TIMESTAMP()",
                result(
                    &["a", "b", "c"],
                    vec![vec![text(now), text("done"), text(now)]],
                ),
            )
            .on(
                "SELECT t.*",
                result(&["id", "status"], vec![vec![num("7"), text("open")]]),
            )
            .on(
                "SELECT `id`, `created_gmt`, `status`",
                result(
                    &["id", "created_gmt", "status"],
                    vec![vec![num("7"), text("2026-01-01 00:00:00"), text("open")]],
                ),
            )
            .on(
                "SELECT `log_id`, `at_gmt`",
                result(
                    &["log_id", "at_gmt"],
                    vec![
                        vec![num("1"), Cell::Null],
                        vec![num("2"), text("2026-02-02 00:00:00")],
                    ],
                ),
            );
        let rig = Rig::new(db, ACTIONS);
        let ctx = rig.ctx().await;
        let address = ctx.row_address("f_orders", "7");

        let planned = planned(&ctx, &address, "touch", &given("status", "done"))
            .await
            .unwrap();

        let rows: Vec<_> = planned
            .rows
            .iter()
            .map(|row| (row.table.as_str(), key(row), columns(row)))
            .collect();
        let at = |old: Cell| ("at_gmt".to_string(), old, text(now));
        assert_eq!(
            rows,
            [
                (
                    "f_orders",
                    vec![("id", "7")],
                    vec![
                        ("created_gmt".into(), text("2026-01-01 00:00:00"), text(now)),
                        ("status".into(), text("open"), text("done")),
                    ]
                ),
                ("f_log", vec![("log_id", "1")], vec![at(Cell::Null)]),
                (
                    "f_log",
                    vec![("log_id", "2")],
                    vec![at(text("2026-02-02 00:00:00"))]
                ),
            ]
        );
        assert_eq!(
            sql_of(&planned.plan.statements),
            [
                format!(
                    "UPDATE `wp`.`f_orders` SET `created_gmt` = '{now}', `status` = 'done' \
                     WHERE `id` IN ('7')"
                ),
                format!("UPDATE `wp`.`f_log` SET `at_gmt` = '{now}' WHERE `log_id` IN ('1', '2')"),
            ]
        );
        assert!(planned.sql.is_empty());
    }

    #[tokio::test]
    async fn a_delete_preview_lists_the_rows_it_deletes() {
        let db = shop().on(
            "SELECT * FROM `wp`.`f_people`",
            result(
                &["person_id", "name"],
                vec![vec![num("3"), text("")], vec![num("4"), text("")]],
            ),
        );
        let rig = Rig::new(db, ACTIONS);
        let ctx = rig.ctx().await;
        let address = ctx.address(Target::Table {
            table: "f_people".into(),
            filter: Vec::new(),
        });

        let planned = planned(&ctx, &address, "forget", &BTreeMap::new())
            .await
            .unwrap();

        let rows: Vec<_> = planned
            .rows
            .iter()
            .map(|row| (row.table.as_str(), key(row), row.change.clone()))
            .collect();
        assert_eq!(
            rows,
            [
                ("f_people", vec![("person_id", "3")], RowChange::Delete),
                ("f_people", vec![("person_id", "4")], RowChange::Delete),
            ]
        );
        assert!(!planned.plan.undo.is_empty());
    }

    #[tokio::test]
    async fn id_is_a_bare_number_only_when_the_key_text_is_exactly_that_number() {
        let actions = r#"
[[action]]
name = "clear_log"
table = "orders"
sql = "DELETE FROM {p}log WHERE order_id = {id}"
"#;
        for (key, rendered) in [("4711", "4711"), ("0123", "'0123'"), ("a'b", "'a''b'")] {
            let db = shop().on(
                "SELECT t.*",
                result(&["id", "status"], vec![vec![text(key), text("open")]]),
            );
            let rig = Rig::new(db, actions);
            let ctx = rig.ctx().await;
            let address = ctx.row_address("f_orders", key);

            let plan = plan(&ctx, &address, "clear_log", &BTreeMap::new())
                .await
                .unwrap();

            assert_eq!(
                sql_of(&plan.statements),
                [format!(
                    "DELETE FROM `wp`.f_log WHERE order_id = {rendered}"
                )],
                "{key}"
            );
        }
    }

    #[tokio::test]
    async fn a_free_sql_preview_has_its_statements_and_no_rows() {
        let rig = Rig::new(shop().on("SELECT COUNT(*)", count(3)), ACTIONS);
        let ctx = rig.ctx().await;
        let address = ctx.address(Target::Table {
            table: "f_log".into(),
            filter: Vec::new(),
        });

        let planned = planned(&ctx, &address, "purge", &given("msg", "x"))
            .await
            .unwrap();

        assert!(planned.rows.is_empty());
        assert_eq!(planned.sql, ["DELETE FROM `wp`.f_log WHERE msg = 'x'"]);
        assert_eq!(planned.sql, sql_of(&planned.plan.statements));
    }

    #[tokio::test]
    async fn the_latest_preview_is_queued_once_and_an_older_one_is_refused() {
        let rig = Rig::new(shop().on("SELECT COUNT(*)", count(3)), ACTIONS);
        let ctx = rig.ctx().await;
        let address = ctx.address(Target::Table {
            table: "f_log".into(),
            filter: Vec::new(),
        });
        let previews = Previews::default();
        let older = previews.keep(
            planned(&ctx, &address, "purge", &given("msg", "a"))
                .await
                .unwrap(),
        );
        let latest = previews.keep(
            planned(&ctx, &address, "purge", &given("msg", "b"))
                .await
                .unwrap(),
        );

        assert!(previews.take(older.id).is_err());
        let plan = previews.take(latest.id).unwrap();
        assert_eq!(sql_of(&plan.statements), latest.sql);
        assert!(!latest.can_undo);
        assert!(previews.take(latest.id).is_err());
    }

    #[tokio::test]
    async fn an_action_the_table_does_not_have_is_refused() {
        let rig = Rig::new(shop(), ACTIONS);
        let ctx = rig.ctx().await;
        let address = ctx.address(Target::Table {
            table: "f_log".into(),
            filter: Vec::new(),
        });

        let err = plan(&ctx, &address, "rename", &BTreeMap::new())
            .await
            .unwrap_err();

        assert!(
            matches!(&err, AppError::InvalidInput(m) if m == "`f_log` has no action `rename`"),
            "{err:?}"
        );
    }
}
