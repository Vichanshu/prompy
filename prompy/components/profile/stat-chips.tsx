import { BadgeCheck, FileText, Star, Users } from "lucide-react";

const count = (value: number, one: string, many: string) =>
  `${value.toLocaleString("en-IN")} ${value === 1 ? one : many}`;

/** Small pill chips under the name: followers, following, stars, published, official badge. Counts only, never lists. */
export function StatChips({
  followers,
  following,
  totalStars,
  published,
  official,
}: {
  followers: number;
  following: number;
  totalStars: number;
  published: number;
  official: boolean;
}) {
  return (
    <ul className="profile-chips" aria-label="Profile stats">
      {official && (
        <li className="profile-chip official">
          <BadgeCheck size={14} aria-hidden="true" /> Official Prompy author
        </li>
      )}
      <li className="profile-chip">
        <Users size={14} aria-hidden="true" /> {count(followers, "follower", "followers")}
      </li>
      <li className="profile-chip">{count(following, "following", "following")}</li>
      <li className="profile-chip" title="Stars across all their published items">
        <Star size={14} aria-hidden="true" /> {count(totalStars, "star", "stars")}
      </li>
      <li className="profile-chip">
        <FileText size={14} aria-hidden="true" /> {count(published, "published", "published")}
      </li>
    </ul>
  );
}
