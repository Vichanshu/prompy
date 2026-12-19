"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { visit, wasReloaded } from "@/lib/analytics/client";

export type ResultsInfo = {
  place: "explore" | "hub" | "tag" | "skills" | "workflows";
  hasText: boolean;
  /** Names of the filters used, never their values. */
  filters: string[];
  results: "0" | "1-5" | "6-24" | "25+";
  mode: "hybrid" | "keyword";
};

/** In place of TrackResults when the list is not the result of a search. */
export function ForgetResults() {
  useEffect(() => visit.noResults(), []);
  return null;
}

/** Beside search or filter results. `searchKey` only tells one search from the next and is never sent. */
export function TrackResults({ searchKey, firstPage, info }: { searchKey: string; firstPage: boolean; info: ResultsInfo }) {
  const path = usePathname();
  useEffect(() => {
    visit.results({ key: searchKey, path, firstPage, reloaded: wasReloaded() }, info);
    // `info` follows from the search and is a new object on every render, so it is not a dependency.
  }, [searchKey, path, firstPage]);
  return null;
}
