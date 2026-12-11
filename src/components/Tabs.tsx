import { memo, useEffect, useRef } from "react";
import { Plus, X } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useBindingLabel } from "@burrow/ui";
import { useStore, type Tab } from "../state/store";
import { isPreviewTab } from "../state/slices/tabs";
import { tabView } from "./tabViews";

const ARROW_STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };

/** Memoized: a change to one tab (every keystroke in an editor) leaves the other tabs' panels alone. */
const TabPanel = memo(function TabPanel({ tab }: { tab: Tab }) {
  const { Panel } = tabView(tab);
  return <Panel tab={tab} />;
});

function TabItem({ tab, active }: { tab: Tab; active: boolean }) {
  const { activateTab, closeTab, pinTab } = useStore.getState();
  const view = tabView(tab);
  const preview = isPreviewTab(tab);
  return (
    <div
      role="tab"
      tabIndex={active ? 0 : -1}
      data-stage={view.stage(tab)}
      data-stage-label={tab.title}
      data-stage-list="tabs"
      aria-selected={active}
      className="tab"
      data-preview={preview || undefined}
      onMouseDown={(e) => e.button === 0 && activateTab(tab.id)}
      onDoubleClick={() => pinTab(tab.id)}
      onAuxClick={(e) => e.button === 1 && closeTab(tab.id)}
      data-tooltip={view.tooltip(tab)}
    >
      {view.icon(tab)}
      <span className="title">{tab.title}</span>
      <button
        className="icon-btn close"
        aria-label={`Close ${tab.title}`}
        tabIndex={-1}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={() => closeTab(tab.id)}
      >
        <X size="0.846rem" />
      </button>
    </div>
  );
}

function focusTab(container: HTMLElement, index: number) {
  container.querySelectorAll<HTMLElement>('[role="tab"]')[index]?.focus();
}

/**
 * Scrolls only the bar itself, by as little as shows the whole tab; `scrollIntoView` would scroll its ancestors too.
 * A clicked tab stays under the pointer. Instant: WebKit drops a smooth scroll while the window is in the background.
 */
function revealTab(bar: HTMLElement, tab: HTMLElement) {
  if (tab.matches(":hover")) return;
  const box = bar.getBoundingClientRect();
  const { left, right } = tab.getBoundingClientRect();
  const overflow = left < box.left ? left - box.left : right > box.right ? Math.min(right - box.right, left - box.left) : 0;
  if (overflow) bar.scrollLeft += overflow;
}

export function TabBar() {
  const sessionId = useStore((s) => s.activeSessionId);
  const tabs = useStore(useShallow((s) => s.tabs.filter((t) => t.sessionId === s.activeSessionId)));
  const activeTabId = useStore((s) => s.activeTabId);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const tab = bar.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (bar.current && tab) revealTab(bar.current, tab);
  }, [activeTabId, sessionId]);
  if (!sessionId) return null;

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = ARROW_STEPS[e.key];
    if (!step || !(e.target instanceof HTMLElement) || e.target.getAttribute("role") !== "tab") return;
    e.preventDefault();
    const { cycleTab } = useStore.getState();
    cycleTab(step);
    const activeId = useStore.getState().activeTabId;
    focusTab(e.currentTarget, tabs.findIndex((t) => t.id === activeId));
  };

  return (
    <div ref={bar} className="tabbar scroller scroller--x scroller--bare" role="tablist" data-stage="tabs" data-stage-label="Tabs" onKeyDown={onKeyDown}>
      {tabs.map((t) => (
        <TabItem key={t.id} tab={t} active={t.id === activeTabId} />
      ))}
      <button
        className="icon-btn new-tab"
        aria-label="New query tab"
        data-tooltip="New query tab"
        data-command="tabs.new"
        data-stage="tabs:new"
        onClick={() => useStore.getState().openQueryTab()}
      >
        <Plus size="1.077rem" />
      </button>
    </div>
  );
}

/** All tabs of the active session stay mounted so editor history and paging survive switching. */
export function TabPanels() {
  const tabs = useStore(useShallow((s) => s.tabs.filter((t) => t.sessionId === s.activeSessionId)));
  const activeTabId = useStore((s) => s.activeTabId);
  const newTabKey = useBindingLabel("tabs.new");
  if (tabs.length === 0) {
    const newQuery = newTabKey ? `press ${newTabKey}` : "click +";
    return <div className="empty-state">Open a table from the sidebar or {newQuery} for a new query.</div>;
  }
  return (
    <>
      {tabs.map((t) => (
        <div key={t.id} role="tabpanel" className="tab-content" hidden={t.id !== activeTabId}>
          <TabPanel tab={t} />
        </div>
      ))}
    </>
  );
}
