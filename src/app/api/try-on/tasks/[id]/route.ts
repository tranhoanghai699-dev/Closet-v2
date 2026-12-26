import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2";
import { z } from "zod";
import { requireUser, sameOriginFailure } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import type { TryOnSlot } from "@/services/tryOn/types";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

interface TaskRow extends RowDataPacket {
  id: string;
  status: "queued" | "processing" | "completed" | "failed";
  provider: string;
  strategy: "SEQUENTIAL_CHAIN" | "SINGLE_PASS_MULTI";
  modelVersion: string;
  progressPercent: number;
  currentStepLabel: string | null;
  personImageUrl: string;
  personWidth: number;
  personHeight: number;
  resultImageUrl: string | null;
  renderMode: "2d" | "3d";
  model3dUrl: string | null;
  errorMessage: string | null;
  savedAt: Date | null;
  createdAt: Date;
  completedAt: Date | null;
}

interface TaskGarmentRow extends RowDataPacket {
  id: string | null;
  name: string;
  imageUrl: string;
  category: TryOnSlot;
  layerOrder: number;
  model3dUrl: string | null;
}

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const auth = await requireUser(request);
    if ("response" in auth) return auth.response;
    const { id } = await context.params;
    const [tasks] = await getDb().execute<TaskRow[]>(
      `SELECT id, status, provider, strategy, model_version AS modelVersion,
              progress_percent AS progressPercent, current_step_label AS currentStepLabel,
              person_image_url_snapshot AS personImageUrl, result_image_url AS resultImageUrl,
              person_image_width AS personWidth, person_image_height AS personHeight,
              render_mode AS renderMode, model_3d_url AS model3dUrl,
              error_message AS errorMessage, saved_at AS savedAt,
              created_at AS createdAt, completed_at AS completedAt
       FROM tryon_history WHERE id = ? AND user_id = ? LIMIT 1`,
      [id, auth.user.id],
    );
    const task = tasks[0];
    if (!task) return NextResponse.json({ error: "Không tìm thấy lịch sử thử đồ." }, { status: 404 });

    const [garments] = await getDb().execute<TaskGarmentRow[]>(
      `SELECT garment_id AS id, name_snapshot AS name, image_url_snapshot AS imageUrl,
              slot AS category, layer_order AS layerOrder, model_3d_url AS model3dUrl
       FROM tryon_history_garments WHERE history_id = ? ORDER BY layer_order`,
      [id],
    );
    const response = NextResponse.json({ task, garments });
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const originFailure = sameOriginFailure(request);
    if (originFailure) return originFailure;
    const auth = await requireUser(request);
    if ("response" in auth) return auth.response;
    const { id } = await context.params;
    const raw = await request.json().catch(() => undefined);
    if (raw === undefined) {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }
    z.object({ saved: z.literal(true) }).strict().parse(raw);
    const [tasks] = await getDb().execute<
      Array<RowDataPacket & { status: string; savedAt: Date | null }>
    >(
      `SELECT status, saved_at AS savedAt FROM tryon_history
       WHERE id = ? AND user_id = ? LIMIT 1`,
      [id, auth.user.id],
    );
    if (!tasks[0] || tasks[0].status !== "completed") {
      return NextResponse.json(
        { error: "Chỉ có thể lưu một tác vụ thử đồ đã hoàn tất." },
        { status: 409 },
      );
    }
    await getDb().execute(
      `UPDATE tryon_history SET saved_at = COALESCE(saved_at, UTC_TIMESTAMP())
       WHERE id = ? AND user_id = ?`,
      [id, auth.user.id],
    );
    const [savedRows] = await getDb().execute<
      Array<RowDataPacket & { savedAt: Date }>
    >(
      "SELECT saved_at AS savedAt FROM tryon_history WHERE id = ? AND user_id = ?",
      [id, auth.user.id],
    );
    return NextResponse.json({ success: true, savedAt: savedRows[0].savedAt });
  } catch (error) {
    return errorResponse(error);
  }
}
