import Link from "next/link";
import { EmptyState } from "@/components/empty-state";

export default function NotFound() {
  return (
    <EmptyState
      eyebrow="404"
      title="That page does not exist."
      action={
        <Link href="/" className="button">
          Back to overview
        </Link>
      }
    />
  );
}
