/** An empty state's button that clears one filter. */
export function ClearButton({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <button type="button" className="clear-narrowing" onClick={onClear}>
      {label}
    </button>
  );
}
