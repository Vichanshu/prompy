import { permanentRedirect } from "next/navigation";
import { libraryRedirect } from "@/lib/dashboard/sections";

type SearchParams = Promise<{ tab?: string | string[] }>;

/** The library moved into the dashboard (issue 12). Old links land on the matching section. */
export default async function Library({ searchParams }: { searchParams: SearchParams }) {
  permanentRedirect(libraryRedirect((await searchParams).tab));
}
