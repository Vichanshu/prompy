import { formatDate } from "@/lib/profiles/dates";
import type { PublicProfile } from "@/lib/server/public-profiles";
import { AvatarCard } from "./avatar-card";
import { ProfileSocial } from "./profile-social";

/** Details on the left, the tilted avatar card on the right (stacks on phones). */
export function ProfileHeader({ profile }: { profile: PublicProfile }) {
  const joined = formatDate(profile.joinedAt, "month");
  return (
    <header className="profile-hero">
      <div className="profile-details">
        <span className="eyebrow">{profile.official ? "PROMPY TEAM" : "CREATOR"} · JOINED {joined.toUpperCase()}</span>
        <h1>
          {profile.displayName}
          <em>.</em>
        </h1>
        <p className="profile-handle">@{profile.handle}</p>
        <ProfileSocial
          handle={profile.handle}
          official={profile.official}
          followers={profile.followerCount}
          following={profile.followingCount}
          totalStars={profile.stats.totalStars}
          published={profile.stats.published}
          viewer={profile.viewer}
        />
        <section className="profile-about" aria-labelledby="profile-about-heading">
          <h2 id="profile-about-heading" className="eyebrow">About</h2>
          <p>{profile.bio || (profile.viewer.isOwner ? "Add a short bio in Settings so people know what you make." : "No bio yet.")}</p>
        </section>
      </div>
      <AvatarCard avatar={profile.avatar} name={profile.displayName} />
    </header>
  );
}
