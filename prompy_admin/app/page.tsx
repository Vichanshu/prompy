import { EmptyState } from "@/components/empty-state";

export default function OverviewPage() {
  return (
    <EmptyState eyebrow="FOUNDATION" title="The admin website is being built.">
      Staff sign-in and the first pages are still to come, so this site shows no data yet. Nothing
      here reads from or changes the Prompy database.
    </EmptyState>
  );
}
