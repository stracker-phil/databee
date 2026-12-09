import { Modal } from "./Modal";

interface Props {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
}

/** Asks before a destructive step; it stacks over an open sheet, such as the connect sheet. */
export function ConfirmSheet({ title, message, confirmLabel, onConfirm, onClose }: Props) {
  return (
    <Modal onClose={onClose} labelledBy="confirm-title">
      <h2 id="confirm-title">{title}</h2>
      <p className="muted" style={{ margin: 0 }}>{message}</p>
      <div className="actions">
        <button data-stage="dialog:cancel" className="btn" onClick={onClose}>Cancel</button>
        <button
          data-stage="dialog:confirm"
          className="btn btn--danger"
          autoFocus
          onClick={() => {
            onClose();
            onConfirm();
          }}
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
