import { ResetPasswordPanel } from "@/components/reset-password-panel";

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const { token } = await searchParams;
  return (
    <ResetPasswordPanel
      token={typeof token === "string" ? token : undefined}
    />
  );
}
