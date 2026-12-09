import { confirm, prompt, type PromptQuestion, type Question } from "@burrow/ui";

/** Burrow's sheet takes attributes only on itself; Stage finds its buttons, Cancel first, through them. */
const stageAttributes = (kind: "confirm" | "prompt") => ({
  "data-stage": "dialog",
  "data-stage-dialog": kind,
  "data-stage-buttons": "dialog:cancel dialog:confirm",
});

/** Burrow's `confirm()` with Stage's `dialog`, `dialog:cancel` and `dialog:confirm` anchors. */
export const askConfirm = (question: Omit<Question, "attributes">) => confirm({ ...question, attributes: stageAttributes("confirm") });

/** Burrow's `prompt()` with the same anchors. */
export const askPrompt = (question: Omit<PromptQuestion, "attributes">) => prompt({ ...question, attributes: stageAttributes("prompt") });

/** The kind of question open in this window, for Stage's state. */
export const openQuestion = (): string | null => document.querySelector("[data-stage-dialog]")?.getAttribute("data-stage-dialog") ?? null;
