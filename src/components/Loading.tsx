/** A view's first load: blank for `--motion-delay`, then a skeleton of `lines` bars fades in, so a fast load
 *  shows no flash of it. */
export function Loading({ lines = 3, compact = false }: { lines?: number; compact?: boolean }) {
  return (
    <div className="loading" role="status" data-compact={compact || undefined}>
      <span className="visually-hidden">Loading…</span>
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className="loading-bar" aria-hidden />
      ))}
    </div>
  );
}
