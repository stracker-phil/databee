import { ConfirmHost, MenuHost, PromptHost } from "@burrow/ui";
import { render, type RenderOptions } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";

function Hosts({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <MenuHost />
      <ConfirmHost />
      <PromptHost />
    </>
  );
}

/** `render` with Burrow's `MenuHost`, `ConfirmHost` and `PromptHost` beside the subject, as the window root mounts them; for components rendered without `<App />`. */
export const renderWithHosts = (ui: ReactElement, options?: Omit<RenderOptions, "wrapper">) => render(ui, { wrapper: Hosts, ...options });
