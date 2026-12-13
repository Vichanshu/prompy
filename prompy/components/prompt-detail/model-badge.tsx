import { Sparkles } from "lucide-react";

/** "Works best with <model>". Hidden when the creator named no model. */
export function ModelBadge({ model }: { model: string | null }) {
  if (!model) return null;
  return (
    <span className="model-badge">
      <Sparkles size={13} aria-hidden="true" />
      Works best with <b>{model}</b>
    </span>
  );
}
