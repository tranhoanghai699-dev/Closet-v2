import type { TryOnSourceImage } from "@/services/tryOn/image-input";

const maxOutputBytes = 20 * 1024 * 1024;
const allowedImageMimeTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

type SpaceImageData = {
  data?: unknown;
  image?: unknown;
  mime_type?: unknown;
  mimeType?: unknown;
  path?: unknown;
  url?: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function firstImageValue(
  value: unknown,
  inheritedMimeType?: string,
): { value: unknown; mimeType?: string } {
  if (Array.isArray(value)) {
    if (value.length === 0) return { value: undefined, mimeType: inheritedMimeType };
    return firstImageValue(value[0], inheritedMimeType);
  }

  if (!isRecord(value)) return { value, mimeType: inheritedMimeType };

  const mimeType =
    (typeof value.mime_type === "string" && value.mime_type) ||
    (typeof value.mimeType === "string" && value.mimeType) ||
    inheritedMimeType;
  if (value.image !== undefined) return firstImageValue(value.image, mimeType);
  if (isRecord(value.data) || Array.isArray(value.data)) {
    return firstImageValue(value.data, mimeType);
  }
  return { value, mimeType };
}

export function huggingFaceSpaceHost(spaceId: string) {
  return `${spaceId.replace(/[\/_.]/g, "-").toLowerCase()}.hf.space`;
}

function isAllowedSpaceImageUrl(url: URL, spaceHost: string) {
  const hostname = url.hostname.toLowerCase();
  return (
    url.protocol === "https:" &&
    !url.username &&
    !url.password &&
    !url.port &&
    (hostname === spaceHost ||
      hostname === "huggingface.co" ||
      hostname.endsWith(".hf.space") ||
      hostname.endsWith(".huggingface.co"))
  );
}

export async function readFirstSpaceResultImage(
  data: unknown,
  spaceHost: string,
  spaceName: string,
): Promise<TryOnSourceImage> {
  const { value: first, mimeType: outputMimeTypeValue } = firstImageValue(data);
  if (first === undefined || first === null) {
    throw new Error(`${spaceName} không trả về ảnh kết quả.`);
  }

  const imageRecord = isRecord(first) ? (first as SpaceImageData) : {};
  const outputMimeType =
    outputMimeTypeValue?.toLowerCase() ??
    (typeof imageRecord.mime_type === "string"
      ? imageRecord.mime_type.toLowerCase()
      : typeof imageRecord.mimeType === "string"
        ? imageRecord.mimeType.toLowerCase()
        : undefined);
  const dataUrl =
    (typeof first === "string" && first.startsWith("data:image/") && first) ||
    (typeof imageRecord.data === "string" && imageRecord.data.startsWith("data:image/")
      ? imageRecord.data
      : undefined);

  if (dataUrl) {
    const match = /^data:(image\/(?:jpeg|png|webp));base64,([\s\S]+)$/.exec(dataUrl);
    if (!match) throw new Error(`${spaceName} trả ảnh kết quả sai định dạng.`);
    return validateOutput(Buffer.from(match[2], "base64"), match[1], spaceName);
  }

  const outputPath =
    (typeof first === "string" && first) ||
    (typeof imageRecord.url === "string" && imageRecord.url) ||
    (typeof imageRecord.path === "string" && imageRecord.path);
  if (!outputPath) {
    throw new Error(`${spaceName} không trả URL ảnh cho kết quả đầu tiên.`);
  }

  let imageUrl: URL;
  try {
    imageUrl = new URL(outputPath, `https://${spaceHost}`);
  } catch {
    throw new Error(`${spaceName} trả URL ảnh không hợp lệ.`);
  }
  if (!isAllowedSpaceImageUrl(imageUrl, spaceHost)) {
    throw new Error(`URL ảnh kết quả không thuộc Hugging Face hoặc ${spaceName} đã cấu hình.`);
  }

  let response: Response | undefined;
  let currentUrl = imageUrl;
  for (let redirects = 0; redirects <= 5; redirects += 1) {
    response = await fetch(currentUrl, {
      signal: AbortSignal.timeout(30_000),
      redirect: "manual",
    });
    if (response.status < 300 || response.status >= 400) break;

    const location = response.headers.get("location");
    await response.body?.cancel();
    if (!location || redirects === 5) {
      throw new Error(`${spaceName} trả quá nhiều redirect hoặc thiếu URL đích.`);
    }
    currentUrl = new URL(location, currentUrl);
    if (!isAllowedSpaceImageUrl(currentUrl, spaceHost)) {
      throw new Error(`URL ảnh chuyển hướng không thuộc Hugging Face hoặc ${spaceName} đã cấu hình.`);
    }
  }
  if (!response) throw new Error(`Không tải được ảnh từ ${spaceName}.`);
  if (!response.ok || !response.body) {
    throw new Error(`Không tải được ảnh từ ${spaceName} (HTTP ${response.status}).`);
  }

  const responseMimeType = (response.headers.get("content-type") ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  const mimeType = allowedImageMimeTypes.has(responseMimeType)
    ? responseMimeType
    : outputMimeType ?? "image/png";
  if (!allowedImageMimeTypes.has(mimeType)) {
    throw new Error(`${spaceName} trả ảnh không hỗ trợ (${mimeType}).`);
  }

  const declaredLength = Number(response.headers.get("content-length") ?? 0);
  if (declaredLength > maxOutputBytes) {
    await response.body.cancel();
    throw new Error(`Ảnh kết quả từ ${spaceName} vượt quá giới hạn 20 MB.`);
  }

  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = Buffer.from(value);
    totalBytes += chunk.length;
    if (totalBytes > maxOutputBytes) {
      await reader.cancel();
      throw new Error(`Ảnh kết quả từ ${spaceName} vượt quá giới hạn 20 MB.`);
    }
    chunks.push(chunk);
  }

  return validateOutput(Buffer.concat(chunks), mimeType, spaceName);
}

function validateOutput(bytes: Buffer, mimeType: string, spaceName: string) {
  if (!allowedImageMimeTypes.has(mimeType)) {
    throw new Error(`${spaceName} trả ảnh không hỗ trợ (${mimeType}).`);
  }
  if (bytes.length === 0 || bytes.length > maxOutputBytes) {
    throw new Error(`Ảnh kết quả từ ${spaceName} trống hoặc vượt quá giới hạn 20 MB.`);
  }
  return { bytes, mimeType };
}
