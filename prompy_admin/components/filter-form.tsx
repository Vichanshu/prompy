"use client";

import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";

/**
 * A filter form that stays on the page while the results load, so its button can show it was pressed
 * (a plain GET form reloads the whole browser page with no sign of work). Empty fields are left out of
 * the address, as before. Put a `SubmitButton` inside.
 */
export function FilterForm({ children, className = "filters" }: { children: ReactNode; className?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  function go(formData: FormData) {
    const query = new URLSearchParams();
    for (const [key, value] of formData.entries()) if (typeof value === "string" && value !== "") query.append(key, value);
    const text = query.toString();
    router.push(text ? `${pathname}?${text}` : pathname);
  }
  return (
    <form action={go} className={className}>
      {children}
    </form>
  );
}
