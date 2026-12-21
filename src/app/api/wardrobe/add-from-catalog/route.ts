import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2";
import { z } from "zod";
import { requireUser, sameOriginFailure } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import type { WardrobeCategory } from "@/lib/wardrobe-types";

export const runtime = "nodejs";

const bodySchema = z.object({ catalogId: z.uuid() }).strict();

interface CatalogItemRow extends RowDataPacket {
  id: string;
  name: string;
  category: WardrobeCategory;
  styleTag: string | null;
  imageUrl: string;
  model3dUrl: string | null;
  backgroundRemoved: number;
}

interface ExistingItemRow extends RowDataPacket {
  id: string;
  deletedAt: Date | null;
}

export async function POST(request: NextRequest) {
  try {
    const originFailure = sameOriginFailure(request);
    if (originFailure) return originFailure;
    const auth = await requireUser(request);
    if ("response" in auth) return auth.response;

    const raw = await request.json().catch(() => undefined);
    if (raw === undefined) {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }
    const { catalogId } = bodySchema.parse(raw);
    const connection = await getDb().getConnection();

    try {
      await connection.beginTransaction();
      const [catalogRows] = await connection.execute<CatalogItemRow[]>(
        `SELECT id, name, category, style_tag AS styleTag, image_url AS imageUrl,
                model_3d_url AS model3dUrl, background_removed AS backgroundRemoved
         FROM catalog_items WHERE id = ? FOR UPDATE`,
        [catalogId],
      );
      const catalogItem = catalogRows[0];
      if (!catalogItem || Number(catalogItem.backgroundRemoved) !== 1) {
        await connection.rollback();
        return NextResponse.json({ error: "Catalog item is not available." }, { status: 404 });
      }

      const [existingRows] = await connection.execute<ExistingItemRow[]>(
        `SELECT id, deleted_at AS deletedAt FROM wardrobe_items
         WHERE user_id = ? AND catalog_id = ? LIMIT 1 FOR UPDATE`,
        [auth.user.id, catalogId],
      );
      if (existingRows[0]) {
        if (existingRows[0].deletedAt) {
          await connection.execute(
            "UPDATE wardrobe_items SET deleted_at = NULL WHERE id = ? AND user_id = ?",
            [existingRows[0].id, auth.user.id],
          );
        }
        await connection.commit();
        return NextResponse.json({ itemId: existingRows[0].id, added: false });
      }

      const itemId = randomUUID();
      await connection.execute(
        `INSERT INTO wardrobe_items
          (id, user_id, catalog_id, name, category, style_tag, image_url, model_3d_url, background_removed)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, TRUE)`,
        [
          itemId,
          auth.user.id,
          catalogItem.id,
          catalogItem.name,
          catalogItem.category,
          catalogItem.styleTag,
          catalogItem.imageUrl,
          catalogItem.model3dUrl,
        ],
      );
      await connection.commit();
      return NextResponse.json({ itemId, added: true }, { status: 201 });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  } catch (error) {
    return errorResponse(error);
  }
}
