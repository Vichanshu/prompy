import type { DraftFields } from "@/lib/drafts/types";
import type { PaidEligibility } from "@/lib/publishing/eligibility";
import type { FieldErrors } from "@/lib/drafts/validation";

/** Props every editor section takes. */
export type SectionProps = {
  fields: DraftFields;
  errors: FieldErrors;
  update: (patch: Partial<DraftFields>) => void;
};

export type EditorOptions = {
  paid: PaidEligibility;
  hubs: { slug: string; name: string }[];
  aiTools: string[];
  topics: string[];
};
