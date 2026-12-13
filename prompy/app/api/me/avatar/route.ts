import { MAX_AVATAR_BYTES } from "@/lib/profiles/avatar";
import { HttpError, privateJson, withAuth } from "@/lib/server/api";
import { resetOwnAvatar, uploadOwnAvatar } from "@/lib/server/avatars";
import { readBody } from "@/lib/server/read-json";

const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

/**
 * POST /api/me/avatar: the image file itself is the request body (no
 * multipart). At most 2 MB is read; the bytes are sniffed again on the server.
 */
export const POST = withAuth(async ({ request, session }) => {
  const type = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
  if (!IMAGE_TYPES.has(type)) throw new HttpError(415, "Upload a PNG, JPEG or WebP image.");
  const bytes = await readBody(request, MAX_AVATAR_BYTES, {
    tooLarge: "Choose an image under 2 MB.",
    missing: "Choose an image to upload.",
  });
  if (bytes.byteLength === 0) throw new HttpError(400, "Choose an image to upload.");
  return privateJson({ profile: await uploadOwnAvatar(session.user, bytes) });
});

/** DELETE /api/me/avatar: remove the uploaded photo and use the generated avatar. */
export const DELETE = withAuth(async ({ session }) =>
  privateJson({ profile: await resetOwnAvatar(session.user) }),
);
