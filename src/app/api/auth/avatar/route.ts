import { NextRequest, NextResponse } from "next/server";
import { removeCloudinaryImage, uploadUserAvatar } from "@/lib/cloudinary";
import { requireUser, sameOriginFailure } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import type { RowDataPacket } from "mysql2";

export const runtime = "nodejs";

const maxAvatarBytes = 5 * 1024 * 1024;
const signatures = [
  { type: "image/png", bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
  { type: "image/jpeg", bytes: Buffer.from([0xff, 0xd8, 0xff]) },
  { type: "image/webp", bytes: Buffer.from("RIFF") },
];

interface PreviousAvatarRow extends RowDataPacket {
  publicId: string | null;
}

export async function POST(request: NextRequest) {
  try {
    const originFailure = sameOriginFailure(request);
    if (originFailure) return originFailure;
    const auth = await requireUser(request);
    if ("response" in auth) return auth.response;

    const formData = await request.formData();
    const file = formData.get("avatar");
    if (!(file instanceof File) || file.size === 0 || file.size > maxAvatarBytes) {
      return NextResponse.json(
        { error: "Choose an image between 1 byte and 5 MB." },
        { status: 400 },
      );
    }
    const image = Buffer.from(await file.arrayBuffer());
    const signature = signatures.find(
      (entry) => image.subarray(0, entry.bytes.length).equals(entry.bytes),
    );
    if (!signature || signature.type !== file.type) {
      return NextResponse.json(
        { error: "Avatar must be a valid PNG, JPEG, or WebP image." },
        { status: 415 },
      );
    }
    if (
      signature.type === "image/webp" &&
      image.subarray(8, 12).toString("ascii") !== "WEBP"
    ) {
      return NextResponse.json({ error: "Invalid WebP image." }, { status: 415 });
    }

    const uploaded = await uploadUserAvatar(image);
    const [rows] = await getDb().execute<PreviousAvatarRow[]>(
      "SELECT avatar_public_id AS publicId FROM users WHERE id = ? LIMIT 1",
      [auth.user.id],
    );
    try {
      await getDb().execute(
        "UPDATE users SET avatar_url = ?, avatar_public_id = ? WHERE id = ?",
        [uploaded.secure_url, uploaded.public_id, auth.user.id],
      );
    } catch (error) {
      try {
        await removeCloudinaryImage(uploaded.public_id);
      } catch (cleanupError) {
        console.error("[Profile] Failed to remove an unreferenced avatar:", cleanupError);
      }
      throw error;
    }

    if (rows[0]?.publicId) {
      try {
        await removeCloudinaryImage(rows[0].publicId);
      } catch (cleanupError) {
        console.error("[Profile] Failed to remove the previous avatar:", cleanupError);
      }
    }

    return NextResponse.json({ avatarUrl: uploaded.secure_url });
  } catch (error) {
    return errorResponse(error);
  }
}
