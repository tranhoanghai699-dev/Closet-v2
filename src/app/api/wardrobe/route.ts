import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { imageSize } from "image-size";
import { getDb } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { uploadGarmentPng, removeCloudinaryImage } from "@/lib/cloudinary";
import { categorySchema, wardrobeItemSchema } from "@/lib/wardrobe";
import { requireUser, sameOriginFailure } from "@/lib/auth";

export const runtime = "nodejs";

const maxUploadBytes = 10 * 1024 * 1024;
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const isTransparentPng = (image: Buffer) =>
  image.length >= pngSignature.length &&
  image.subarray(0, pngSignature.length).equals(pngSignature) &&
  image.subarray(12, 16).toString("ascii") === "IHDR" &&
  (image[25] === 4 || image[25] === 6);

export async function GET(request: NextRequest) {
  try {
    const auth = await requireUser(request);
    if ("response" in auth) return auth.response;

    const searchParams = request.nextUrl.searchParams;
    const categoryParam = searchParams.get("category");
    const search = (searchParams.get("search") ?? "").trim().slice(0, 100);
    const category = categoryParam
      ? categorySchema.parse(categoryParam)
      : undefined;
    const userId = auth.user.id;
    const filters = ["user_id = ?", "deleted_at IS NULL"];
    const values: Array<string> = [userId];

    if (category) {
      filters.push("category = ?");
      values.push(category);
    }
    if (search) {
      filters.push("(name LIKE ? OR style_tag LIKE ?)");
      values.push(`%${search}%`, `%${search}%`);
    }

    const [items] = await getDb().execute(
      `SELECT id, name, category, style_tag AS styleTag, image_url AS imageUrl,
              model_3d_url AS model3dUrl,
              background_removed AS backgroundRemoved, created_at AS createdAt
       FROM wardrobe_items
       WHERE ${filters.join(" AND ")}
       ORDER BY created_at DESC`,
      values,
    );

    return NextResponse.json({ items });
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
    const fields = wardrobeItemSchema.parse({
      name: formData.get("name"),
      category: formData.get("category"),
      styleTag: formData.get("styleTag") ?? "",
    });
    const imageFile = formData.get("image");

    if (!(imageFile instanceof File)) {
      return NextResponse.json({ error: "Choose a processed PNG image." }, { status: 400 });
    }
    if (imageFile.size === 0 || imageFile.size > maxUploadBytes) {
      return NextResponse.json(
        { error: "The transparent PNG must be between 1 byte and 10 MB." },
        { status: 400 },
      );
    }
    if (imageFile.type !== "image/png") {
      return NextResponse.json(
        { error: "Upload the PNG produced by background removal." },
        { status: 415 },
      );
    }

    const imageBuffer = Buffer.from(await imageFile.arrayBuffer());
    if (!isTransparentPng(imageBuffer)) {
      return NextResponse.json(
        { error: "The uploaded PNG must include an alpha channel." },
        { status: 415 },
      );
    }
    let dimensions: ReturnType<typeof imageSize>;
    try {
      dimensions = imageSize(imageBuffer);
    } catch {
      return NextResponse.json({ error: "Could not read the uploaded PNG dimensions." }, { status: 415 });
    }
    if (
      !dimensions.width ||
      !dimensions.height ||
      dimensions.width > 4000 ||
      dimensions.height > 4000
    ) {
      return NextResponse.json(
        { error: "The transparent PNG dimensions must not exceed 4000 × 4000 pixels." },
        { status: 400 },
      );
    }

    const cloudImage = await uploadGarmentPng(imageBuffer);
    const itemId = randomUUID();

    try {
      await getDb().execute(
        `INSERT INTO wardrobe_items
          (id, user_id, name, category, style_tag, image_url, background_removed)
         VALUES (?, ?, ?, ?, ?, ?, TRUE)`,
        [
          itemId,
          auth.user.id,
          fields.name,
          fields.category,
          fields.styleTag,
          cloudImage.secure_url,
        ],
      );
    } catch (error) {
      try {
        await removeCloudinaryImage(cloudImage.public_id);
      } catch (cleanupError) {
        console.error("[Wardrobe] Failed to clean up an unreferenced Cloudinary image:", cleanupError);
      }
      throw error;
    }

    return NextResponse.json(
      {
        item: {
          id: itemId,
          ...fields,
          imageUrl: cloudImage.secure_url,
          model3dUrl: null,
          backgroundRemoved: true,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
