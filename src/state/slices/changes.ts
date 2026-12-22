import { api, type ChangeRequest, type PlannedChange } from "../../api";
import { fail } from "../requests";
import { selectActivePending, selectActiveSession, selectLastBatch } from "../selectors";
import type { Slice } from "../store";
import { blockedWhileLost } from "./health";

/** The table a planned row edit writes; a rule action's plan has none, as it may write any table. */
export interface ChangeTarget {
  database: string;
  table: string;
}

export interface ChangesSlice {
  /** Planned edits waiting for review, and applied batches that can be undone. */
  pending: (PlannedChange & { sessionId: string; target?: ChangeTarget })[];
  /** `dismissed`: the tray hides its undo; the command still undoes the batch. */
  applied: { sessionId: string; batchId: number; canUndo: boolean; dismissed?: boolean }[];
  /** An apply or undo is in flight; both refuse to start another. */
  applying: boolean;
  /** Bumped to move focus to the pending tray's Apply button. */
  trayFocusRequest: number;
  /** Plans `change` for review; resolves to the plan's id, or null when it was refused or is already being planned. */
  queueChange: (change: ChangeRequest) => Promise<number | null>;
  /** Queues the plan of an action preview (`api.previewAction`). */
  queueActionPreview: (sessionId: string, id: number) => Promise<boolean>;
  discardChange: (id: number) => Promise<void>;
  discardAll: () => Promise<void>;
  applyChanges: () => Promise<void>;
  undoLast: () => Promise<void>;
  /** Hides the tray's undo until the next apply. */
  dismissUndo: () => void;
  focusPendingTray: () => void;
}

export const changesSlice: Slice<ChangesSlice> = {
  create: (set, get) => {
    /** Runs one apply or undo at a time; key repeat and double clicks must not send a batch twice. */
    const whileApplying = async (work: () => Promise<void>) => {
      set({ applying: true });
      try {
        await work();
      } finally {
        set({ applying: false });
      }
    };

    /** Keeps the plan Rust returns; a refused plan becomes an error toast. */
    const queue = async (sessionId: string, plan: () => Promise<PlannedChange>, target?: ChangeTarget) => {
      try {
        const planned = await plan();
        set((s) => ({ pending: [...s.pending, { ...planned, sessionId, target }] }));
        return planned.id;
      } catch (e) {
        fail(e, "Cannot prepare change");
        return null;
      }
    };

    /** Changes waiting for their plan; a second submit of the same one queues nothing. */
    const planning = new Set<string>();

    return {
      pending: [],
      applied: [],
      applying: false,
      trayFocusRequest: 0,

      async queueChange(change) {
        const session = selectActiveSession(get());
        if (!session || blockedWhileLost(get, session.id, "edit")) return null;
        const key = JSON.stringify([session.id, change]);
        if (planning.has(key)) return null;
        planning.add(key);
        try {
          return await queue(session.id, () => api.planChange(session.id, change), { database: change.database, table: change.table });
        } finally {
          planning.delete(key);
        }
      },

      async queueActionPreview(sessionId, id) {
        if (blockedWhileLost(get, sessionId, "queue the action")) return false;
        return (await queue(sessionId, () => api.queueActionPreview(sessionId, id))) !== null;
      },

      async discardChange(id) {
        const item = get().pending.find((p) => p.id === id);
        if (!item) return;
        try {
          await api.discardChange(item.sessionId, id);
          set((s) => ({ pending: s.pending.filter((p) => p !== item) }));
        } catch (e) {
          fail(e, "Cannot discard change");
        }
      },

      async discardAll() {
        for (const item of selectActivePending(get())) await get().discardChange(item.id);
      },

      async applyChanges() {
        const session = selectActiveSession(get());
        const batch = selectActivePending(get());
        if (get().applying || !session || batch.length === 0 || blockedWhileLost(get, session.id, "apply changes")) return;
        await whileApplying(async () => {
          try {
            const applied = await api.applyChanges(
              session.id,
              batch.map((p) => p.id),
            );
            set((s) => ({
              pending: s.pending.filter((p) => !batch.includes(p)),
              applied: [...s.applied, { sessionId: session.id, batchId: applied.batchId, canUndo: applied.canUndo }].slice(-20),
            }));
            get().toast("success", `Applied ${batch.length} ${batch.length === 1 ? "change" : "changes"}`);
            get().bumpData();
          } catch (e) {
            fail(e, "Changes were not applied");
          }
        });
      },

      async undoLast() {
        const session = selectActiveSession(get());
        const last = selectLastBatch(get());
        if (get().applying || !session || !last || blockedWhileLost(get, session.id, "undo")) return;
        if (!last.canUndo) {
          get().toast("info", "This change can't be undone automatically");
          return;
        }
        await whileApplying(async () => {
          try {
            await api.undoBatch(session.id, last.batchId);
            set((s) => ({ applied: s.applied.filter((a) => a !== last) }));
            get().toast("success", "Undone");
            get().bumpData();
          } catch (e) {
            fail(e, "Undo failed");
          }
        });
      },

      dismissUndo() {
        const last = selectLastBatch(get());
        if (last) set((s) => ({ applied: s.applied.map((a) => (a === last ? { ...a, dismissed: true } : a)) }));
      },

      focusPendingTray() {
        set((s) => ({ trayFocusRequest: s.trayFocusRequest + 1 }));
      },
    };
  },

  sessionClosed: (sessionId, s) => ({
    pending: s.pending.filter((p) => p.sessionId !== sessionId),
    applied: s.applied.filter((a) => a.sessionId !== sessionId),
  }),
};
