import { useState } from "react";
import { usePresence } from "@burrow/ui";

/** Keeps the last non-null `value` for Burrow's exit time after it turns null, so what showed it can fade out. */
export function useLeaving<T>(value: T | null): { shown: T | null; leaving: boolean } {
  const [last, setLast] = useState(value);
  if (value !== null && value !== last) setLast(value);
  const { mounted, state } = usePresence(value !== null);
  return { shown: mounted ? (value ?? last) : null, leaving: mounted && state === "leaving" };
}
