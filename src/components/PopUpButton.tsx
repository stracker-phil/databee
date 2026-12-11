import { ChevronsUpDown } from "lucide-react";
import { useState } from "react";
import { openMenu, useMenuOpenOn, type MenuEntry } from "@burrow/ui";

export interface PopUpOption<T extends string> {
  value: T;
  label: string;
}

/** Options under a caption, e.g. the "Light" and "Dark" schemes. */
export interface PopUpGroup<T extends string> {
  caption: string;
  options: readonly PopUpOption<T>[];
}

interface Props<T extends string> {
  value: T;
  options: readonly (PopUpOption<T> | PopUpGroup<T>)[];
  onChange: (value: T) => void;
  "aria-label"?: string;
  /** For a `<label htmlFor>` naming it. */
  id?: string;
  className?: string;
  /** The button and its menu in the data font, for table and column names. */
  mono?: boolean;
  /** Reads as plain text (the toolbar): no chevron, as wide as the current label. */
  plain?: boolean;
  disabled?: boolean;
  /** A search field's placeholder, for a long list of choices from the data (tables, columns, databases). */
  search?: string;
  "data-stage"?: string;
  "data-stage-label"?: string;
}

const isGroup = <T extends string>(o: PopUpOption<T> | PopUpGroup<T>): o is PopUpGroup<T> => "caption" in o;

/** The app's replacement for a native `<select>`: the current choice and a chevron, as wide as its widest choice,
 *  opening the choices in Burrow's menu with a check on the current one. Own rather than Burrow's `PopUpButton`
 *  for `plain` (Burrow gap U3). */
export function PopUpButton<T extends string>(props: Props<T>) {
  const { value, options, onChange, id, className, mono, plain, disabled, search } = props;
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const open = useMenuOpenOn(button);
  const flat = options.flatMap((o) => (isGroup(o) ? o.options : [o]));
  const current = flat.find((o) => o.value === value);

  const show = () => {
    if (!button) return;
    const entry = (o: PopUpOption<T>): MenuEntry => ({ text: o.label, checked: o.value === value, run: () => o.value !== value && onChange(o.value) });
    const entries = options.flatMap((o): MenuEntry[] => (isGroup(o) ? [{ caption: o.caption }, ...o.options.map(entry)] : [entry(o)]));
    openMenu(entries, button, props["aria-label"] ?? button.labels?.[0]?.textContent ?? undefined, { mono, search });
  };
  const classes = ["popup-button", plain ? "popup-button--plain" : "", mono ? "popup-button--mono" : "", className ?? ""].filter(Boolean).join(" ");

  return (
    <button
      ref={setButton}
      type="button"
      id={id}
      className={classes}
      aria-label={props["aria-label"]}
      aria-haspopup="menu"
      aria-expanded={open}
      disabled={disabled}
      data-stage={props["data-stage"]}
      data-stage-label={props["data-stage-label"]}
      onClick={show}
      onKeyDown={(e) => {
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        e.preventDefault();
        if (!open) show();
      }}
    >
      <span className="popup-button-value">
        <span>{current?.label ?? ""}</span>
        {!plain &&
          flat.map((o) => (
            <span key={o.value} className="popup-button-sizer" data-label={o.label} aria-hidden />
          ))}
      </span>
      {!plain && <ChevronsUpDown className="popup-button-chevron" size="0.846rem" strokeWidth={2.2} aria-hidden />}
    </button>
  );
}
