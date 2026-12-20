import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, sameOriginFailure } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { errorResponse } from "@/lib/http";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const originFailure = sameOriginFailure(request);
    if (originFailure) return originFailure;
    const auth = await requireAdmin(request);
    if ("response" in auth) return auth.response;

    const { id } = await context.params;
    const [result] = await getDb().execute(
      "DELETE FROM catalog_items WHERE id = ?",
      [id],
    );
    if (!("affectedRows" in result) || result.affectedRows === 0) {
      return NextResponse.json({ error: "Catalog item not found." }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error);
  }
}
