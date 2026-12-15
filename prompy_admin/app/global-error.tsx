"use client";

import "./globals.css";

/** Last resort when the layout itself fails. Same rule: no error text. */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  return (
    <html lang="en">
      <body>
        <main className="fatal">
          <h1>The admin website hit an error.</h1>
          <p>{error.digest ? `Reference: ${error.digest}` : "Reload the page in a moment."}</p>
        </main>
      </body>
    </html>
  );
}
