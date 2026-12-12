import Link from "next/link";
import { ArrowRight, Search } from "lucide-react";
import { catalog, getHub, hubs } from "@/lib/catalog";
import { filterCatalog, type CatalogFilters } from "@/lib/search";
import { PromptCard } from "@/components/prompt-card";
import { EmptyState } from "@/components/ui/empty-state";

const models = Array.from(
  new Set(catalog.flatMap((prompt) => prompt.models)),
).sort();
const tags = Array.from(
  new Set(catalog.flatMap((prompt) => prompt.tags)),
).sort();

export function BrowsePage({
  filters,
  fixedHub,
}: {
  filters: CatalogFilters;
  fixedHub?: string;
}) {
  const active = fixedHub ? { ...filters, hub: fixedHub } : filters;
  const results = filterCatalog(active);
  const hub = fixedHub ? getHub(fixedHub) : undefined;
  return (
    <main>
      <section className="page-heading site-shell">
        <span className="eyebrow">THE DISCOVERY INDEX / SAMPLE CATALOG</span>
        <h1>
          {hub
            ? hub.name
            : filters.type === "skill"
              ? "Skills"
              : filters.type === "workflow"
                ? "Workflows"
                : "Find your next useful prompt"}
          <em>.</em>
        </h1>
        <p>
          {hub?.description ??
            "Browse task-ready ideas, inspect examples, and choose a starting point that fits."}
        </p>
      </section>
      <div className="site-shell browse-layout">
        <aside className="browse-sidebar">
          <div className="sidebar-heading">
            <span>FILTER THE ATLAS</span>
            <Link href={fixedHub ? `/hubs/${fixedHub}` : "/explore"}>
              Reset
            </Link>
          </div>
          <form
            action={fixedHub ? `/hubs/${fixedHub}` : "/explore"}
            className="filter-form"
          >
            <label className="search-field">
              <Search size={18} />
              <input
                name="q"
                defaultValue={filters.q ?? ""}
                placeholder={
                  fixedHub ? "Search this hub" : "Search tasks, tags, authors"
                }
                aria-label={fixedHub ? "Search this hub" : "Search prompts"}
              />
            </label>
            {!fixedHub && (
              <label>
                Hub
                <select name="hub" defaultValue={filters.hub ?? ""}>
                  <option value="">All hubs</option>
                  {hubs.map((item) => (
                    <option key={item.slug} value={item.slug}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Access
              <select name="access" defaultValue={filters.access ?? ""}>
                <option value="">Free & paid</option>
                <option value="free">Free</option>
                <option value="paid">Paid</option>
              </select>
            </label>
            <label>
              Format
              <select name="type" defaultValue={filters.type ?? ""}>
                <option value="">All formats</option>
                <option value="prompt">Prompts</option>
                <option value="skill">Skills</option>
                <option value="workflow">Workflows</option>
              </select>
            </label>
            <label>
              AI tool
              <select name="model" defaultValue={filters.model ?? ""}>
                <option value="">Any tool</option>
                {models.map((model) => (
                  <option key={model}>{model}</option>
                ))}
              </select>
            </label>
            <label>
              Language
              <select name="language" defaultValue={filters.language ?? ""}>
                <option value="">Any language</option>
                <option>English</option>
              </select>
            </label>
            <label>
              Tag
              <select name="tag" defaultValue={filters.tag ?? ""}>
                <option value="">Any tag</option>
                {tags.map((tag) => (
                  <option key={tag}>{tag}</option>
                ))}
              </select>
            </label>
            <button type="submit" className="button button-dark">
              Show results <ArrowRight size={16} />
            </button>
          </form>
        </aside>
        <div className="browse-results">
          <div className="results-top">
            <div>
              <strong>{results.length}</strong> sample{" "}
              {results.length === 1 ? "listing" : "listings"}
            </div>
            <span>
              Keyword + curated hint demo · semantic search needs backend
            </span>
          </div>
          {results.length ? (
            <div className="prompt-grid">
              {results.map((prompt) => (
                <PromptCard key={prompt.id} prompt={prompt} />
              ))}
            </div>
          ) : (
            <EmptyState
              title="No matching prompts yet"
              description="Try fewer filters or a broader task, such as study, writing, or code."
              href={fixedHub ? `/hubs/${fixedHub}` : "/explore"}
              action="Clear filters"
            />
          )}
          <p className="browse-footnote">
            Every listing here is sample content. Public star counts and real
            reviews will appear only after the backend is connected.
          </p>
        </div>
      </div>
    </main>
  );
}
