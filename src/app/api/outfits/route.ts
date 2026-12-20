import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2";
import { z } from "zod";
import { requireUser, sameOriginFailure } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { errorResponse } from "@/lib/http";

export const runtime = "nodejs";

const outfitItemsSchema = z.object({
  top: z.uuid(),
  bottom: z.uuid(),
  shoes: z.uuid().optional(),
  acc1: z.uuid().optional(),
  acc2: z.uuid().optional(),
}).strict();

const createOutfitSchema = z.object({
  name: z.string().trim().min(1).max(120),
  items: outfitItemsSchema,
}).strict();

const expectedCategories = {
  top: "top",
  bottom: "bottom",
  shoes: "shoes",
  acc1: "acc",
  acc2: "acc",
} as const;

interface OutfitRow extends RowDataPacket {
  id: string;
  name: string;
  createdAt: Date;
}

interface OutfitItemRow extends RowDataPacket {
  outfitId: string;
  slot: keyof typeof expectedCategories;
  itemId: string;
  itemName: string;
  category: keyof typeof expectedCategories;
  styleTag: string | null;
  imageUrl: string;
}

interface OwnedItemRow extends RowDataPacket {
  id: string;
  category: keyof typeof expectedCategories;
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireUser(request);
    if ("response" in auth) return auth.response;

    const [outfits] = await getDb().execute<OutfitRow[]>(
      `SELECT id, name, created_at AS createdAt
       FROM saved_outfits WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`,
      [auth.user.id],
    );
    if (outfits.length === 0) return NextResponse.json({ outfits: [] });

    const placeholders = outfits.map(() => "?").join(", ");
    const [items] = await getDb().execute<OutfitItemRow[]>(
      `SELECT si.outfit_id AS outfitId, si.slot, wi.id AS itemId,
              wi.name AS itemName, wi.category, wi.style_tag AS styleTag,
              wi.image_url AS imageUrl
       FROM saved_outfit_items si
       INNER JOIN wardrobe_items wi ON wi.id = si.item_id
       WHERE si.outfit_id IN (${placeholders}) AND wi.user_id = ?
       ORDER BY si.slot`,
      [...outfits.map((outfit) => outfit.id), auth.user.id],
    );
    const itemGroups = new Map<string, OutfitItemRow[]>();
    for (const item of items) {
      itemGroups.set(item.outfitId, [...(itemGroups.get(item.outfitId) ?? []), item]);
    }

    const response = NextResponse.json({
      outfits: outfits.map((outfit) => ({
        ...outfit,
        items: itemGroups.get(outfit.id) ?? [],
      })),
    });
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

    const raw = await request.json().catch(() => undefined);
    if (raw === undefined) {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }
    const outfit = createOutfitSchema.parse(raw);
    const entries = Object.entries(outfit.items) as Array<
      [keyof typeof expectedCategories, string]
    >;
    const itemIds = entries.map(([, itemId]) => itemId);
    if (new Set(itemIds).size !== itemIds.length) {
      return NextResponse.json(
        { error: "Each outfit slot must use a different wardrobe item." },
        { status: 400 },
      );
    }
    const placeholders = itemIds.map(() => "?").join(", ");
    const connection = await getDb().getConnection();

    try {
      await connection.beginTransaction();
      const [ownedItems] = await connection.execute<OwnedItemRow[]>(
        `SELECT id, category FROM wardrobe_items
         WHERE user_id = ? AND deleted_at IS NULL AND id IN (${placeholders})
         FOR UPDATE`,
        [auth.user.id, ...itemIds],
      );
      if (ownedItems.length !== itemIds.length) {
        await connection.rollback();
        return NextResponse.json(
          { error: "Every saved piece must belong to your active wardrobe." },
          { status: 400 },
        );
      }
      const categoryById = new Map(ownedItems.map((item) => [item.id, item.category]));
      const invalidSlot = entries.find(
        ([slot, itemId]) => categoryById.get(itemId) !== expectedCategories[slot],
      );
      if (invalidSlot) {
        await connection.rollback();
        return NextResponse.json(
          { error: `The selected item does not match the ${invalidSlot[0]} slot.` },
          { status: 400 },
        );
      }

      const outfitId = randomUUID();
      await connection.execute(
        "INSERT INTO saved_outfits (id, user_id, name) VALUES (?, ?, ?)",
        [outfitId, auth.user.id, outfit.name],
      );
      for (const [slot, itemId] of entries) {
        await connection.execute(
          "INSERT INTO saved_outfit_items (outfit_id, item_id, slot) VALUES (?, ?, ?)",
          [outfitId, itemId, slot],
        );
      }
      await connection.commit();
      return NextResponse.json({ id: outfitId }, { status: 201 });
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
