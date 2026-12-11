import "server-only";

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export async function sendAuthEmail({
  to,
  url,
  subject,
  action,
}: {
  to: string;
  url: string;
  subject: string;
  action: string;
}) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.AUTH_EMAIL_FROM;

  if (!apiKey || !from) {
    throw new Error("RESEND_API_KEY and AUTH_EMAIL_FROM must be configured.");
  }

  const safeUrl = escapeHtml(url);
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject,
      html: `<p>Use the link below to ${action} for your Prompy account. The link expires in one hour.</p><p><a href="${safeUrl}">${action}</a></p>`,
      text: `Use this link to ${action} for your Prompy account. The link expires in one hour: ${url}`,
    }),
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    throw new Error(`Authentication email delivery failed (${response.status}).`);
  }
}
