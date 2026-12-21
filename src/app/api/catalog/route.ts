import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { categorySchema } from "@/lib/wardrobe";

export const runtime = "nodejs";

interface CatalogItemRow extends RowDataPacket {
  id: string;
  name: string;
  brand: string | null;
  category: z.infer<typeof categorySchema>;
  styleTag: string | null;
  imageUrl: string;
  model3dUrl: string | null;
  added: number;
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireUser(request);
    if ("response" in auth) return auth.response;

    const searchParams = request.nextUrl.searchParams;
    const search = (searchParams.get("search") ?? "").trim().slice(0, 100);
    const categoryValue = searchParams.get("category");
    const category = categoryValue ? categorySchema.parse(categoryValue) : undefined;
    const conditions = ["c.background_removed = TRUE"];
    const values: string[] = [auth.user.id];
    if (search) {
      conditions.push("(c.name LIKE ? OR c.brand LIKE ? OR c.style_tag LIKE ?)");
      values.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (category) {
      conditions.push("c.category = ?");
      values.push(category);
    }

    const [items] = await getDb().execute<CatalogItemRow[]>(
      `SELECT c.id, c.name, c.brand, c.category, c.style_tag AS styleTag,
              c.image_url AS imageUrl, c.model_3d_url AS model3dUrl,
              EXISTS(
                SELECT 1 FROM wardrobe_items w
                WHERE w.catalog_id = c.id AND w.user_id = ? AND w.deleted_at IS NULL
              ) AS added
       FROM catalog_items c
       WHERE ${conditions.join(" AND ")}
       ORDER BY c.created_at DESC
       LIMIT 60`,
      values,
    );
    const response = NextResponse.json({ items });
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
