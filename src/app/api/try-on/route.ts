import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2";
import { z } from "zod";
import { requireUser, sameOriginFailure } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { createTryOnProvider } from "@/services/tryOn/provider";
import { enqueueTryOnTask, getTryOnTaskStrategy } from "@/services/tryOn/queue";
import { tryOnPromptVersion, tryOnSchemaVersion } from "@/services/tryOn/prompt";
import type { TryOnSlot } from "@/services/tryOn/types";

export const runtime = "nodejs";

const requestSchema = z.object({
  personImageId: z.uuid(),
  garmentIds: z.array(z.uuid()).min(1).max(7),
}).strict().refine(
  (value) => new Set(value.garmentIds).size === value.garmentIds.length,
  { message: "Mỗi ô trang phục chỉ được chọn một món." },
);

interface PersonImageRow extends RowDataPacket {
  id: string;
  imageUrl: string;
  width: number;
  height: number;
}

interface GarmentRow extends RowDataPacket {
  id: string;
  name: string;
  category: TryOnSlot;
  imageUrl: string;
  model3dUrl: string | null;
}

interface TryOnLimitRow extends RowDataPacket {
  activeCount: number;
  recentCount: number;
}

const layerOrder: Record<TryOnSlot, number> = {
  bottom: 10,
  top: 20,
  full_body: 20,
  outerwear: 30,
  hat: 40,
  bag: 50,
  shoes: 60,
};

export async function POST(request: NextRequest) {
  let historyId: string | null = null;
  let userId: string | null = null;
  try {
    const originFailure = sameOriginFailure(request);
    if (originFailure) return originFailure;
    const auth = await requireUser(request);
    if ("response" in auth) return auth.response;
    userId = auth.user.id;

    const raw = await request.json().catch(() => undefined);
    if (raw === undefined) {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }
    const body = requestSchema.parse(raw);
    const strategy = await getTryOnTaskStrategy();
    const provider = createTryOnProvider();

    const [personRows] = await getDb().execute<PersonImageRow[]>(
      `SELECT id, image_url AS imageUrl, width, height FROM person_images
       WHERE id = ? AND user_id = ? AND deleted_at IS NULL LIMIT 1`,
      [body.personImageId, auth.user.id],
    );
    const personImage = personRows[0];
    if (!personImage) {
      return NextResponse.json({ error: "Ảnh người mẫu không còn khả dụng." }, { status: 404 });
    }

    const placeholders = body.garmentIds.map(() => "?").join(", ");
    const [garments] = await getDb().execute<GarmentRow[]>(
      `SELECT id, name, category, image_url AS imageUrl, model_3d_url AS model3dUrl
       FROM wardrobe_items
       WHERE user_id = ? AND deleted_at IS NULL
         AND category IN ('top', 'bottom', 'outerwear', 'full_body', 'hat', 'bag', 'shoes')
         AND id IN (${placeholders})`,
      [auth.user.id, ...body.garmentIds],
    );
    if (garments.length !== body.garmentIds.length) {
      return NextResponse.json(
        { error: "Mỗi món đồ phải nằm trong tủ của bạn và thuộc một slot thử đồ hợp lệ." },
        { status: 400 },
      );
    }
    if (
      garments.some((garment) => garment.category === "full_body") &&
      garments.some((garment) => garment.category === "top" || garment.category === "bottom")
    ) {
      return NextResponse.json(
        { error: "Đầm/set nguyên bộ không thể chọn cùng áo trong hoặc quần/váy." },
        { status: 400 },
      );
    }
    if (
      provider.providerId === "huggingface-multi-model" &&
      garments.some((garment) => garment.category === "top") &&
      garments.some((garment) => garment.category === "outerwear")
    ) {
      return NextResponse.json(
        { error: "Leffa chỉ hỗ trợ một món thân trên mỗi lượt; hãy chọn áo hoặc áo khoác." },
        { status: 400 },
      );
    }
    if (new Set(garments.map((garment) => garment.category)).size !== garments.length) {
      return NextResponse.json(
        { error: "Chỉ có thể chọn một món trong mỗi slot trang phục." },
        { status: 400 },
      );
    }
    if (garments.filter((garment) => ["hat", "bag", "shoes"].includes(garment.category)).length > 3) {
      return NextResponse.json(
        { error: "Chỉ có thể chọn tối đa ba phụ kiện: mũ, túi và giày." },
        { status: 400 },
      );
    }

    const orderedGarments = garments.sort(
      (left, right) => layerOrder[left.category] - layerOrder[right.category],
    );
    historyId = randomUUID();
    const connection = await getDb().getConnection();
    try {
      await connection.beginTransaction();
      await connection.execute("SELECT id FROM users WHERE id = ? FOR UPDATE", [auth.user.id]);
      const [limitRows] = await connection.execute<TryOnLimitRow[]>(
        `SELECT
           SUM(status IN ('queued', 'processing')) AS activeCount,
           SUM(created_at >= UTC_TIMESTAMP() - INTERVAL 10 MINUTE) AS recentCount
         FROM tryon_history
         WHERE user_id = ?
           AND (status IN ('queued', 'processing')
             OR created_at >= UTC_TIMESTAMP() - INTERVAL 10 MINUTE)`,
        [auth.user.id],
      );
      const limits = limitRows[0];
      if (Number(limits.activeCount) > 0) {
        await connection.rollback();
        return NextResponse.json(
          { error: "Bạn đang có một tác vụ thử đồ đang chạy. Vui lòng chờ hoàn tất." },
          { status: 409 },
        );
      }
      if (Number(limits.recentCount) >= 5) {
        await connection.rollback();
        return NextResponse.json(
          { error: "Bạn đã đạt giới hạn 5 lượt thử đồ trong 10 phút. Vui lòng thử lại sau." },
          { status: 429 },
        );
      }
      await connection.execute(
        `INSERT INTO tryon_history
          (id, user_id, person_image_id, person_image_url_snapshot, person_image_width,
           person_image_height, status, provider,
           strategy, model_version, prompt_version, schema_version, current_step_label)
         VALUES (?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?, 'Đang chờ xử lý...')`,
        [
          historyId,
          auth.user.id,
          personImage.id,
          personImage.imageUrl,
          personImage.width,
          personImage.height,
          provider.providerId,
          strategy,
          `${provider.providerId}-pending`,
          tryOnPromptVersion,
          tryOnSchemaVersion,
        ],
      );
      for (const [index, garment] of orderedGarments.entries()) {
        await connection.execute(
          `INSERT INTO tryon_history_garments
            (history_id, garment_id, name_snapshot, image_url_snapshot, slot, layer_order, model_3d_url)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            historyId,
            garment.id,
            garment.name,
            garment.imageUrl,
            garment.category,
            layerOrder[garment.category] + index,
            garment.model3dUrl,
          ],
        );
      }
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }

    try {
      await enqueueTryOnTask({ historyId, userId: auth.user.id });
    } catch (error) {
      await getDb().execute(
        `UPDATE tryon_history
         SET status = 'failed', error_message = 'Background queue is unavailable.',
             current_step_label = 'Không thể đưa tác vụ vào hàng đợi.'
         WHERE id = ? AND user_id = ?`,
        [historyId, auth.user.id],
      );
      throw error;
    }

    const response = NextResponse.json(
      { taskId: historyId, status: "queued", strategy },
      { status: 202 },
    );
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error) {
    if (historyId && userId) {
      await getDb().execute(
        `UPDATE tryon_history
         SET status = 'failed', current_step_label = 'Không thể khởi tạo tác vụ.'
         WHERE id = ? AND user_id = ? AND status = 'queued' AND error_message IS NULL`,
        [historyId, userId],
      ).catch((updateError: unknown) => {
        console.error("[TryOn] Failed to mark a queued task as failed:", updateError);
      });
    }
    return errorResponse(error);
  }
}
