import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2";
import { imageSize } from "image-size";
import { z } from "zod";
import { requireUser, sameOriginFailure } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { removeCloudinaryImage, uploadPersonImage } from "@/lib/cloudinary";

export const runtime = "nodejs";

const maxImageBytes = 15 * 1024 * 1024;
const nameSchema = z.string().trim().min(1).max(120);
const allowedTypes: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

interface PersonImageRow extends RowDataPacket {
  id: string;
  name: string;
  imageUrl: string;
  width: number;
  height: number;
  aspectRatio: number;
  createdAt: Date;
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireUser(request);
    if ("response" in auth) return auth.response;

    const [images] = await getDb().execute<PersonImageRow[]>(
      `SELECT id, name, image_url AS imageUrl, width, height,
              aspect_ratio AS aspectRatio, created_at AS createdAt
       FROM person_images
       WHERE user_id = ? AND deleted_at IS NULL
       ORDER BY created_at DESC LIMIT 30`,
      [auth.user.id],
    );
    const response = NextResponse.json({ images });
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const originFailure = sameOriginFailure(request);
    if (originFailure) return originFailure;
    const auth = await requireUser(request);
    if ("response" in auth) return auth.response;

    const formData = await request.formData();
    const file = formData.get("image");
    const name = nameSchema.parse(formData.get("name") ?? "Ảnh người mẫu");
    if (!(file instanceof File) || file.size === 0 || file.size > maxImageBytes) {
      return NextResponse.json(
        { error: "Chọn ảnh từ 1 byte đến 15 MB." },
        { status: 400 },
      );
    }

    const expectedType = allowedTypes[file.type];
    if (!expectedType) {
      return NextResponse.json(
        { error: "Ảnh người mẫu phải là JPEG, PNG hoặc WebP." },
        { status: 415 },
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    let dimensions: ReturnType<typeof imageSize>;
    try {
      dimensions = imageSize(buffer);
    } catch {
      return NextResponse.json({ error: "Không đọc được ảnh này." }, { status: 415 });
    }
    const swapOrientation = [5, 6, 7, 8].includes(dimensions.orientation ?? 1);
    const width = swapOrientation ? dimensions.height : dimensions.width;
    const height = swapOrientation ? dimensions.width : dimensions.height;
    if (
      dimensions.type !== expectedType ||
      !width ||
      !height ||
      width < 400 ||
      height < 400 ||
      width > 8000 ||
      height > 8000
    ) {
      return NextResponse.json(
        { error: "Ảnh cần đúng định dạng và có mỗi chiều từ 400 đến 8000 pixel." },
        { status: 415 },
      );
    }
    const aspectRatio = width / height;
    if (aspectRatio < 0.26 || aspectRatio > 2.2) {
      return NextResponse.json(
        { error: "Tỷ lệ ảnh cần nằm trong khoảng 0.26:1 đến 2.2:1." },
        { status: 400 },
      );
    }

    const uploaded = await uploadPersonImage(buffer);
    const id = randomUUID();
    try {
      await getDb().execute(
        `INSERT INTO person_images
          (id, user_id, name, image_url, image_public_id, width, height, aspect_ratio)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          auth.user.id,
          name,
          uploaded.secure_url,
          uploaded.public_id,
          width,
          height,
          aspectRatio,
        ],
      );
    } catch (error) {
      try {
        await removeCloudinaryImage(uploaded.public_id);
      } catch (cleanupError) {
        console.error("[PersonImages] Failed to clean up an unreferenced image:", cleanupError);
      }
      throw error;
    }

    return NextResponse.json(
      {
        image: {
          id,
          name,
          imageUrl: uploaded.secure_url,
          width,
          height,
          aspectRatio,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
