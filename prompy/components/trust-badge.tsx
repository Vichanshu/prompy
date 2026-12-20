import { TRUST_LABEL, TRUST_MEANING, type TrustLevel } from "@/lib/trust";

export function TrustBadge({ level }: { level: TrustLevel }) {
  return (
    <span className={`trust-badge trust-${level}`} title={TRUST_MEANING[level]}>
      {TRUST_LABEL[level]}
    </span>
  );
}
