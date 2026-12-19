/** Shown inside the page frame while a page loads, so the sidebar stays and a click is seen to work. */
export default function AdminLoading() {
  return (
    <div className="admin-loading" role="status" aria-live="polite" aria-busy="true">
      <span className="skeleton skeleton-title" />
      <span className="skeleton" />
      <span className="skeleton" />
      <span className="skeleton skeleton-short" />
      <span className="sr-only">Loading</span>
    </div>
  );
}
