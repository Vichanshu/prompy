export default function Loading() {
  return (
    <div className="admin-loading" role="status" aria-live="polite">
      <span className="skeleton skeleton-title" />
      <span className="skeleton" />
      <span className="skeleton skeleton-short" />
      <span className="sr-only">Loading</span>
    </div>
  );
}
