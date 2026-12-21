import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2";
import { z } from "zod";
import { requireAdmin, sameOriginFailure } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import type { WardrobeCategory } from "@/lib/wardrobe-types";

export const runtime = "nodejs";

const catalogItemSchema = z.object({ wardrobeItemId: z.uuid() }).strict();

interface CatalogItemRow extends RowDataPacket {
  id: string;
  name: string;
  brand: string | null;
  category: WardrobeCategory;
  styleTag: string | null;
  imageUrl: string;
  model3dUrl: string | null;
  createdAt: Date;
}

interface WardrobeSourceRow extends RowDataPacket {
  id: string;
  name: string;
  category: WardrobeCategory;
  styleTag: string | null;
  imageUrl: string;
  model3dUrl: string | null;
  backgroundRemoved: number;
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAdmin(request);
    if ("response" in auth) return auth.response;

    const [items] = await getDb().execute<CatalogItemRow[]>(
      `SELECT id, name, brand, category, style_tag AS styleTag,
              image_url AS imageUrl, model_3d_url AS model3dUrl, created_at AS createdAt
       FROM catalog_items ORDER BY created_at DESC LIMIT 100`,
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
    const auth = await requireAdmin(request);
    if ("response" in auth) return auth.response;

    const raw = await request.json().catch(() => undefined);
    if (raw === undefined) {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }
    const item = catalogItemSchema.parse(raw);
    const [sourceRows] = await getDb().execute<WardrobeSourceRow[]>(
      `SELECT id, name, category, style_tag AS styleTag, image_url AS imageUrl,
              model_3d_url AS model3dUrl, background_removed AS backgroundRemoved
       FROM wardrobe_items
       WHERE id = ? AND user_id = ? AND deleted_at IS NULL LIMIT 1`,
      [item.wardrobeItemId, auth.user.id],
    );
    const source = sourceRows[0];
    if (!source || Number(source.backgroundRemoved) !== 1) {
      return NextResponse.json(
        { error: "Choose an active wardrobe item with its background already removed." },
        { status: 400 },
      );
    }

    const id = randomUUID();
    await getDb().execute(
      `INSERT INTO catalog_items
        (id, name, brand, category, style_tag, image_url, model_3d_url, background_removed)
       VALUES (?, ?, ?, ?, ?, ?, ?, TRUE)`,
      [
        id,
        source.name,
        null,
        source.category,
        source.styleTag,
        source.imageUrl,
        source.model3dUrl,
      ],
    );
    return NextResponse.json({ id }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
