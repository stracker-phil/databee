import { PopUpButton } from "@burrow/ui";
import { useEffect, useId, type KeyboardEvent, type ReactNode } from "react";
import type { RuleTable } from "../../api";
import type { ColumnPick, FieldError, FormField } from "../../lib/ruleForms";
import { selectStructure, useStore } from "../../state/store";
import { Modal } from "../Modal";

export function useTableColumns(sessionId: string, database: string, table: string) {
  const entry = useStore((s) => (table ? selectStructure(s, sessionId, database, table) : undefined));
  const dataVersion = useStore((s) => s.dataVersion);
  useEffect(() => {
    if (table) void useStore.getState().loadStructure(sessionId, database, table);
  }, [sessionId, database, table, dataVersion]);
  const structure = entry?.structure;
  return { columns: structure?.columns.map((c) => c.name) ?? [], primaryKey: structure?.primaryKey ?? [] };
}

export function FieldMessage({ error, field }: { error: FieldError | null; field: FormField }) {
  if (error?.field !== field) return null;
  return (
    <span className="field-error" role="alert">
      {error.message}
    </span>
  );
}

interface PickerProps {
  label: string;
  anchor: string;
  sessionId: string;
  database: string;
  tables: RuleTable[];
  value: ColumnPick;
  onChange: (value: ColumnPick) => void;
  /** Selects the primary key once a newly chosen table's columns are known. */
  preferKey?: boolean;
}

/** A table select (tables rules can name) and a column select of that table. */
export function ColumnPicker({ label, anchor, sessionId, database, tables, value, onChange, preferKey = false }: PickerProps) {
  const { columns, primaryKey } = useTableColumns(sessionId, database, value.table);
  useEffect(() => {
    if (value.column || columns.length === 0) return;
    const key = preferKey && primaryKey.length === 1 ? primaryKey[0] : columns[0];
    onChange({ ...value, column: key });
  }, [value, columns, primaryKey, preferKey, onChange]);
  return (
    <span className="picker">
      <PopUpButton
        className="input"
        mono
        aria-label={`${label} table`}
        search="Search tables"
        value={value.table}
        options={[{ value: "", label: "table…" }, ...withCurrent(value.table, tables.map((t) => t.table)).map((t) => ({ value: t, label: t }))]}
        onChange={(table) => onChange({ table, column: "" })}
        attributes={{ "data-stage": `${anchor}-table` }}
      />
      <PopUpButton
        className="input"
        mono
        aria-label={`${label} column`}
        search="Search columns"
        value={value.column}
        options={[{ value: "", label: "column…" }, ...withCurrent(value.column, columns).map((c) => ({ value: c, label: primaryKey.length === 1 && primaryKey[0] === c ? `${c} (primary key)` : c }))]}
        onChange={(column) => onChange({ ...value, column })}
        attributes={{ "data-stage": `${anchor}-column` }}
      />
    </span>
  );
}

/** The choices, led by the stored one when it is not among them, so it still shows. */
export function withCurrent(current: string, choices: string[]): string[] {
  return current && !choices.includes(current) ? [current, ...choices] : choices;
}

interface LabeledProps {
  label: string;
  /** One control, given the id its label points to; or several, which the label names as a group. */
  children: ReactNode | ((id: string) => ReactNode);
}

export function Labeled({ label, children }: LabeledProps) {
  const id = useId();
  if (typeof children === "function") {
    return (
      <div className="form-field">
        <label className="o3" htmlFor={id}>
          {label}
        </label>
        {children(id)}
      </div>
    );
  }
  return (
    <div className="form-field" role="group" aria-labelledby={id}>
      <span id={id} className="o3">
        {label}
      </span>
      {children}
    </div>
  );
}

interface FrameProps {
  title: string;
  opener: string;
  anchor: string;
  children: ReactNode;
  footer: ReactNode;
  saving: boolean;
  error: FieldError | null;
  onCancel: () => void;
  onSave: () => void;
}

/** A modal sheet styled like the palette: ⎋ closes it, ⌘↩ saves from any field. */
export function FormFrame({ title, opener, anchor, children, footer, saving, error, onCancel, onSave }: FrameProps) {
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || !e.metaKey) return;
    e.preventDefault();
    if (!saving) onSave();
  };
  return (
    <Modal onClose={onCancel} variant="panel" className="palette rule-sheet" label={title} stageWindow="rule-form">
      <section className="rule-form" aria-label={title} data-stage={anchor} data-stage-label={title} onKeyDown={onKeyDown}>
        <div className="sheet-head">
          <span className="sheet-title">{title}</span>
          <span className="o3">from {opener}</span>
        </div>
        <div className="form-grid">{children}</div>
        <div className="form-foot">
          {footer}
          <FieldMessage error={error} field="form" />
          <span className="spacer" />
          <button className="act o2" data-stage={`${anchor}:cancel`} onClick={onCancel}>
            Cancel <span className="kbd" aria-hidden="true">⎋</span>
          </button>
          <button className="act" data-stage={`${anchor}:save`} disabled={saving} onClick={onSave}>
            Save to project <span className="kbd" aria-hidden="true">⌘↩</span>
          </button>
        </div>
      </section>
    </Modal>
  );
}
