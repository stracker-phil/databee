import type { ReactNode } from "react";
import { KeyCaps } from "@burrow/ui";

interface InsetFieldProps {
  icon: ReactNode;
  /** Shown as key caps; stored form, e.g. `Mod+Shift+F`. */
  binding?: string | null;
  className?: string;
  children: ReactNode;
}

/**
 * The macOS field frame (docs/ux.md, Inputs): a leading icon, the control, an optional key cap. The frame is
 * a label, so a click anywhere on it focuses the input.
 */
export function InsetField({ icon, binding, className = "", children }: InsetFieldProps) {
  return (
    <label className={`inset-field ${className}`.trim()}>
      <span className="inset-field-icon" aria-hidden="true">{icon}</span>
      {children}
      <KeyCaps binding={binding} />
    </label>
  );
}
