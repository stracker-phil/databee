/** "Changes since snapshot…": the snapshots of a row or saved query, newest first; one opens its change marks. */
import { formatCount } from "@burrow/ui";
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { api, type SnapshotInfo } from "../api";
import { relativeTime } from "../lib/format";
import { useGoneRows } from "../lib/useGoneRows";
import { fail, useStore } from "../state/store";
import { Modal } from "./Modal";

interface Props {
  title: string;
  snapshots: SnapshotInfo[];
  onPick: (id: string) => void;
}

const snapshotId = (snapshot: SnapshotInfo) => snapshot.id;

export function SnapshotsDialog({ title, snapshots: initial, onPick }: Props) {
  const close = useStore((s) => s.closeDialog);
  const [snapshots, setSnapshots] = useState(initial);
  const { rows, markGone, listProps } = useGoneRows(snapshots, snapshotId);
  const remove = async (snapshot: SnapshotInfo) => {
    try {
      await api.snapshotDelete(snapshot.id);
      setSnapshots((list) => list.filter((s) => s.id !== snapshot.id));
      markGone(snapshot);
    } catch (e) {
      fail(e, "Could not delete the snapshot");
    }
  };
  return (
    <Modal onClose={close} className="snapshots" labelledBy="snapshots-title">
      <h2 id="snapshots-title">Changes of {title} since</h2>
      {rows.length === 0 && <p className="muted">No snapshots left.</p>}
      <ul className="snapshot-list" {...listProps}>
        {rows.map(({ item: s, gone }) => (
          <li key={s.id} className="snapshot-item" data-gone={gone || undefined} inert={gone}>
            <button
              className="snapshot-pick"
              data-stage={`snapshot:${s.id}`}
              data-stage-label={s.label}
              data-stage-list="snapshots"
              onClick={() => {
                close();
                onPick(s.id);
              }}
            >
              <span className="snapshot-label">{s.label}</span>
              <span className="o3">
                {relativeTime(s.created)} · {formatCount(s.values)} values
              </span>
            </button>
            <button className="icon-btn" aria-label={`Delete snapshot ${s.label}`} data-stage={`snapshot:delete:${s.id}`} onClick={() => void remove(s)}>
              <Trash2 size="0.923rem" />
            </button>
          </li>
        ))}
      </ul>
      <div className="actions">
        <button data-stage="dialog:cancel" className="btn" onClick={close}>Close</button>
      </div>
    </Modal>
  );
}
