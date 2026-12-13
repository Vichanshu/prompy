import "server-only";
import { v2 as cloudinary } from "cloudinary";
import { serverEnv } from "./env";
import type { ImageFormat } from "@/lib/profiles/avatar";

/**
 * Server-side Cloudinary access. Uploads are signed with the API secret on
 * this server; the browser never receives upload rights or the secret.
 */

let configured = false;

function client() {
  const settings = serverEnv.cloudinary;
  if (!settings) return null;
  if (!configured) {
    cloudinary.config({
      cloud_name: settings.cloudName,
      api_key: settings.apiKey,
      api_secret: settings.apiSecret,
      secure: true,
    });
    configured = true;
  }
  return cloudinary;
}

export const cloudinaryEnabled = () => serverEnv.cloudinary !== null;
export const cloudinaryCloudName = () => serverEnv.cloudinary?.cloudName;

const MIME: Record<ImageFormat, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" };
const ALLOWED_FORMATS = new Set(["png", "jpg", "webp"]);

export type UploadedImage = { publicId: string; version: number };

/**
 * Uploads an already sniffed image under an exact public id. Never overwrites
 * an existing asset. Large photos are scaled down to 1024px on the way in.
 */
export async function uploadAvatarImage(
  bytes: Uint8Array,
  format: ImageFormat,
  publicId: string,
): Promise<UploadedImage> {
  const api = client();
  if (!api) throw new Error("Cloudinary is not configured.");
  const dataUri = `data:${MIME[format]};base64,${Buffer.from(bytes).toString("base64")}`;
  const result = await api.uploader.upload(dataUri, {
    public_id: publicId,
    resource_type: "image",
    type: "upload",
    overwrite: false,
    unique_filename: false,
    use_filename: false,
    allowed_formats: [...ALLOWED_FORMATS],
    transformation: [{ width: 1024, height: 1024, crop: "limit" }],
  });
  if (result.public_id !== publicId || !ALLOWED_FORMATS.has(result.format)) {
    // Cloudinary stored something other than what was checked: remove it.
    await deleteAvatarImage(result.public_id);
    throw new Error("Cloudinary returned an unexpected asset.");
  }
  return { publicId: result.public_id, version: result.version };
}

/** Best-effort delete; failures are logged, never shown to the user. */
export async function deleteAvatarImage(publicId: string): Promise<void> {
  const api = client();
  if (!api) return;
  try {
    await api.uploader.destroy(publicId, { resource_type: "image", type: "upload", invalidate: true });
  } catch (error) {
    console.error("[prompy] could not delete a Cloudinary avatar:", error instanceof Error ? error.message : error);
  }
}
