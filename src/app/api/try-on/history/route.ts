import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import type { TryOnSlot } from "@/services/tryOn/types";

export const runtime = "nodejs";

interface HistoryRow extends RowDataPacket {
  id: string;
  status: "completed";
  personImageUrl: string;
  personWidth: number;
  personHeight: number;
  resultImageUrl: string | null;
  renderMode: "2d" | "3d";
  model3dUrl: string | null;
  provider: string;
  strategy: string;
  modelVersion: string;
  progressPercent: number;
  currentStepLabel: string | null;
  errorMessage: string | null;
  savedAt: Date;
}

interface HistoryGarmentRow extends RowDataPacket {
  historyId: string;
  name: string;
  imageUrl: string;
  category: TryOnSlot;
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireUser(request);
    if ("response" in auth) return auth.response;
    const [history] = await getDb().execute<HistoryRow[]>(
      `SELECT id, status, person_image_url_snapshot AS personImageUrl,
              person_image_width AS personWidth, person_image_height AS personHeight,
              result_image_url AS resultImageUrl, render_mode AS renderMode,
              model_3d_url AS model3dUrl, provider, strategy,
              model_version AS modelVersion, progress_percent AS progressPercent,
              current_step_label AS currentStepLabel, error_message AS errorMessage,
              saved_at AS savedAt
       FROM tryon_history
       WHERE user_id = ? AND saved_at IS NOT NULL AND status = 'completed'
       ORDER BY saved_at DESC LIMIT 30`,
      [auth.user.id],
    );
    if (history.length === 0) return NextResponse.json({ history: [] });
    const placeholders = history.map(() => "?").join(", ");
    const [garments] = await getDb().execute<HistoryGarmentRow[]>(
      `SELECT history_id AS historyId, name_snapshot AS name,
              image_url_snapshot AS imageUrl, slot AS category
       FROM tryon_history_garments WHERE history_id IN (${placeholders})
       ORDER BY layer_order`,
      history.map((entry) => entry.id),
    );
    const garmentsByHistory = new Map<string, HistoryGarmentRow[]>();
    for (const garment of garments) {
      const current = garmentsByHistory.get(garment.historyId) ?? [];
      current.push(garment);
      garmentsByHistory.set(garment.historyId, current);
    }
    const response = NextResponse.json({
      history: history.map((entry) => ({
        ...entry,
        garments: garmentsByHistory.get(entry.id) ?? [],
      })),
    });
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
