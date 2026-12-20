import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { collections } from "@/lib/catalog";

export const metadata: Metadata = { title: "Collections · Prompy" };

export default function Collections() {
  return (
    <main className="site-shell standard-page">
      <div className="page-heading compact">
        <span className="eyebrow">CURATED PATHS / SAMPLE CONTENT</span>
        <h1>
          Explore collections<em>.</em>
        </h1>
        <p>
          A short route through a task is sometimes more useful than a long list
          of results.
        </p>
      </div>
      <div className="collection-grid">
        {collections.map((item, index) => (
          <Link
            href={`/collections/${item.slug}`}
            key={item.slug}
            className="collection-card"
          >
            <span className="eyebrow">
              COLLECTION {String(index + 1).padStart(2, "0")}
            </span>
            <h2>{item.title}</h2>
            <p>{item.description}</p>
            <span>
              {item.ids.length} sample prompts <ArrowUpRight size={18} />
            </span>
          </Link>
        ))}
      </div>
    </main>
  );
}
