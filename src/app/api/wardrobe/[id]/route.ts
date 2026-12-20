import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { updateWardrobeItemSchema } from "@/lib/wardrobe";
import { requireUser, sameOriginFailure } from "@/lib/auth";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const originFailure = sameOriginFailure(request);
    if (originFailure) return originFailure;
    const auth = await requireUser(request);
    if ("response" in auth) return auth.response;

    const { id } = await context.params;
    const body = await request.json().catch(() => undefined);
    if (body === undefined) {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }
    const updates = updateWardrobeItemSchema.parse(body);
    const fields: string[] = [];
    const values: Array<string | null> = [];

    if (updates.name !== undefined) {
      fields.push("name = ?");
      values.push(updates.name);
    }
    if (updates.category !== undefined) {
      fields.push("category = ?");
      values.push(updates.category);
    }
    if (updates.styleTag !== undefined) {
      fields.push("style_tag = ?");
      values.push(updates.styleTag);
    }

    const [result] = await getDb().execute(
      `UPDATE wardrobe_items SET ${fields.join(", ")}
       WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
      [...values, id, auth.user.id],
    );

    if (!("affectedRows" in result) || result.affectedRows === 0) {
      return NextResponse.json({ error: "Wardrobe item not found." }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const originFailure = sameOriginFailure(request);
    if (originFailure) return originFailure;
    const auth = await requireUser(request);
    if ("response" in auth) return auth.response;

    const { id } = await context.params;
    const [result] = await getDb().execute(
      `UPDATE wardrobe_items SET deleted_at = CURRENT_TIMESTAMP
       WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
      [id, auth.user.id],
    );

    if (!("affectedRows" in result) || result.affectedRows === 0) {
      return NextResponse.json({ error: "Wardrobe item not found." }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error);
  }
}
