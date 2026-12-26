const maxImageBytes = 15 * 1024 * 1024;
const allowedImageMimeTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

export type TryOnSourceImage = {
  bytes: Buffer;
  mimeType: string;
};

export async function downloadCloudinaryTryOnImage(imageUrl: string): Promise<TryOnSourceImage> {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  if (!cloudName) {
    throw new Error("Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME before using try-on providers.");
  }

  let url: URL;
  try {
    url = new URL(imageUrl);
  } catch {
    throw new Error("Try-on image URL is invalid.");
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.hostname !== "res.cloudinary.com" ||
    !url.pathname.startsWith(`/${cloudName}/image/upload/`)
  ) {
    throw new Error("Try-on images must be hosted in this app's Cloudinary account.");
  }

  const pathSegments = url.pathname.split("/");
  const uploadSegment = pathSegments.indexOf("upload");
  pathSegments.splice(uploadSegment + 1, 0, "c_limit,w_2048,h_3072,q_auto");
  url.pathname = pathSegments.join("/");

  let response: Response;
  try {
    response = await fetch(url, {
      signal: AbortSignal.timeout(30_000),
      redirect: "error",
    });
  } catch {
    throw new Error("Unable to download a try-on image from Cloudinary.");
  }
  if (!response.ok || !response.body) {
    throw new Error(`Cloudinary image download failed with status ${response.status}.`);
  }

  const mimeType = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!allowedImageMimeTypes.has(mimeType)) {
    throw new Error(`Cloudinary returned an unsupported image format: ${mimeType || "unknown"}.`);
  }

  const declaredLength = Number(response.headers.get("content-length") ?? 0);
  if (declaredLength > maxImageBytes) {
    await response.body.cancel();
    throw new Error("Try-on input images must be 15 MB or smaller.");
  }

  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = Buffer.from(value);
    totalBytes += chunk.length;
    if (totalBytes > maxImageBytes) {
      await reader.cancel();
      throw new Error("Try-on input images must be 15 MB or smaller.");
    }
    chunks.push(chunk);
  }
  if (totalBytes === 0) {
    throw new Error("Cloudinary returned an empty try-on image.");
  }

  return { bytes: Buffer.concat(chunks), mimeType };
}
