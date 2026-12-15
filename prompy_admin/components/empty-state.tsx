import type { ReactNode } from "react";

/** One place for "nothing here" and "cannot show this" messages. */
export function EmptyState({
  eyebrow,
  title,
  children,
  action,
}: {
  eyebrow?: string;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="empty-state" aria-labelledby="empty-title">
      {eyebrow ? <span className="eyebrow">{eyebrow}</span> : null}
      <h1 id="empty-title">{title}</h1>
      {children ? <p>{children}</p> : null}
      {action}
    </section>
  );
}
