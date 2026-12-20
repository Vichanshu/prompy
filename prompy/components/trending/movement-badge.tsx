import { ArrowDown, ArrowUp, Minus, Sparkles } from "lucide-react";
import { movementOf, movementText } from "@/lib/trending/rules";

/** How a prompt moved since yesterday's chart: an arrow and a number, with the same fact in words for screen readers. */
export function MovementBadge({ rank, prevRank }: { rank: number; prevRank: number | null }) {
  const movement = movementOf(rank, prevRank);
  return (
    <span className={`trend-move trend-move-${movement.kind}`} title={movementText(movement)}>
      {movement.kind === "up" && <ArrowUp size={13} aria-hidden="true" />}
      {movement.kind === "down" && <ArrowDown size={13} aria-hidden="true" />}
      {movement.kind === "same" && <Minus size={13} aria-hidden="true" />}
      {movement.kind === "new" && <Sparkles size={13} aria-hidden="true" />}
      <span aria-hidden="true">
        {movement.kind === "new" ? "NEW" : movement.kind === "same" ? "" : movement.by}
      </span>
      <span className="sr-only">{movementText(movement)}</span>
    </span>
  );
}
