"use client";

import { useState } from "react";

/**
 * The name box of the "Add a hub" form. A request's "Add this hub" link passes the requested name
 * as `prefill`; following it fills the box, even over text typed earlier. When `prefill` goes away
 * (the page reloads after a refused create) the typed text stays, so nothing is lost.
 */
export function HubNameField({ prefill }: { prefill: string }) {
  const [value, setValue] = useState(prefill);
  const [seen, setSeen] = useState(prefill);
  if (prefill !== seen) {
    setSeen(prefill);
    if (prefill) setValue(prefill);
  }
  return <input type="text" name="name" maxLength={60} required value={value} onChange={(event) => setValue(event.target.value)} />;
}
