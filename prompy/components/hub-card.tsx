import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { Hub } from "@/lib/domain";

export function HubCard({ hub, index }: { hub: Hub; index: number }) {
  return (
    <Link href={`/hubs/${hub.slug}`} className="hub-card">
      <div
        className="hub-art"
        style={{
          backgroundImage: `url(${hub.image})`,
          backgroundPosition: hub.imagePosition ?? "center",
        }}
      />
      <div className="hub-info">
        <span className="eyebrow">
          FIELD {String(index + 1).padStart(2, "0")}
        </span>
        <h3>{hub.name}</h3>
        <p>{hub.description}</p>
        <ArrowUpRight size={19} />
      </div>
    </Link>
  );
}
