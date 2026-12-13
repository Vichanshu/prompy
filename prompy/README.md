# Prompy frontend prototype

Prompy is a prompt discovery, sharing, and marketplace prototype. Its terrain contour home page leads into task based hubs, public prompt examples, creator profiles, and a browser local creator workspace.

## Run locally

```bash
npm ci
npm run dev
```

Open <http://localhost:3000>. Use `npm run typecheck` and `npm run build` before handing changes to the team. The app uses Next.js App Router, React, TypeScript, Tailwind CSS, and small route specific CSS files under `styles/`.

## What works in this frontend

| Area              | Route                                                                          | Prototype behavior                                                                                    |
| ----------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| Discovery         | `/`, `/explore`, `/hubs`, `/hubs/[slug]`, `/tags`, `/tags/[slug]`, `/skills`, `/workflows` | Database listings, keyword search, hub, tag (up to 3 combined), tool and access filters |
| Public content    | `/prompt/[slug]`, `/practice/[slug]`, `/creator/[slug]`, `/collections/[slug]` | Free prompt reading/copying, saved examples, author context, placeholder filling; locked paid preview |
| Personal space    | `/auth`, `/library`, `/create`, `/settings`                                    | Browser local demo profile, stars, private prompts, drafts, preview and submission                    |
| Quality review    | `/moderation`                                                                  | Browser local submission decisions and report handling preview                                        |
| Purchase boundary | `/checkout/[slug]`                                                             | Price and purchase terms only; no payment or unlock                                                   |

All catalog entries, creators, examples, and prices are **synthetic sample data** from `lib/catalog.ts`. The visible star count is intentionally unavailable. The demo profile is not authentication; browser storage is not private storage. Avoid entering confidential data. No live AI, uploads, payment processing, seller payout, or semantic search service is connected. The search UI labels its keyword and curated hint fallback.

## Where to change things

- `lib/domain.ts` defines the public and local resource shapes. Paid public listings cannot have `promptText`.
- `lib/catalog.ts` holds sample hubs, creators, collections, and listings. Replace this module with server data access when the backend is ready.
- `lib/search.ts` contains the clearly labeled frontend search fallback.
- `components/providers/demo-provider.tsx` and `lib/demo-storage.ts` are the temporary local state boundary. Replace them with authenticated API calls; do not extend them into a production data store.
- `components/` holds reusable UI and page compositions; `app/` contains route entry points.
- `components/ui/terrain-contour.tsx` owns the interactive home visual. `styles/` separates shell, discovery, browse, detail, workspace, and responsive rules.

See [backend-contract.md](docs/backend-contract.md) before wiring real data, authentication, payments, or publication. The source content never needs to be sent to the browser for a locked paid preview.
