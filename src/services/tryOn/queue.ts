import { Queue, Worker, type Job } from "bullmq";
import IORedis from "ioredis";
import type { RowDataPacket } from "mysql2";
import { getDb } from "@/lib/db";
import { createTryOnProvider, resolveTryOnStrategy } from "@/services/tryOn/mock-provider";
import { buildTryOnPrompt, tryOnPromptVersion } from "@/services/tryOn/prompt";
import type { TryOnGarment, TryOnSlot, TryOnStrategy } from "@/services/tryOn/types";

const queueName = "closet-try-on";

export type TryOnJobData = {
  historyId: string;
  userId: string;
};

interface TryOnJobRow extends RowDataPacket {
  personImageUrl: string;
  strategy: TryOnStrategy;
}

interface TryOnGarmentRow extends RowDataPacket {
  id: string | null;
  name: string;
  imageUrl: string;
  category: TryOnSlot;
  model3dUrl: string | null;
  layerOrder: number;
}

type TryOnQueueGlobal = typeof globalThis & {
  closetTryOnRedis?: IORedis;
  closetTryOnQueue?: Queue<TryOnJobData>;
  closetTryOnWorker?: Worker<TryOnJobData>;
};

const globalForTryOnQueue = globalThis as TryOnQueueGlobal;

function getConnection() {
  if (!globalForTryOnQueue.closetTryOnRedis) {
    const connection = new IORedis({
      host: process.env.REDIS_HOST ?? "127.0.0.1",
      port: Number(process.env.REDIS_PORT ?? 6379),
      maxRetriesPerRequest: null,
    });
    connection.on("error", (error) => {
      console.error("[TryOn] Redis connection error:", error);
    });
    globalForTryOnQueue.closetTryOnRedis = connection;
  }
  return globalForTryOnQueue.closetTryOnRedis;
}

function getQueue() {
  if (!globalForTryOnQueue.closetTryOnQueue) {
    globalForTryOnQueue.closetTryOnQueue = new Queue<TryOnJobData>(queueName, {
      connection: getConnection(),
      defaultJobOptions: {
        attempts: 2,
        backoff: { type: "exponential", delay: 1500 },
        removeOnComplete: { count: 500 },
        removeOnFail: { count: 1000 },
      },
    });
    globalForTryOnQueue.closetTryOnQueue.on("error", (error) => {
      console.error("[TryOn] Queue connection error:", error);
    });
  }
  return globalForTryOnQueue.closetTryOnQueue;
}

async function processTryOnTask(data: TryOnJobData, job: Job<TryOnJobData>) {
  const [historyRows] = await getDb().execute<TryOnJobRow[]>(
    `SELECT person_image_url_snapshot AS personImageUrl, strategy
     FROM tryon_history WHERE id = ? AND user_id = ? LIMIT 1`,
    [data.historyId, data.userId],
  );
  const history = historyRows[0];
  if (!history) throw new Error("Try-on history record was not found.");

  const [garmentRows] = await getDb().execute<TryOnGarmentRow[]>(
    `SELECT garment_id AS id, name_snapshot AS name, image_url_snapshot AS imageUrl,
            slot AS category, model_3d_url AS model3dUrl, layer_order AS layerOrder
     FROM tryon_history_garments WHERE history_id = ? ORDER BY layer_order`,
    [data.historyId],
  );
  const garments: TryOnGarment[] = garmentRows;
  const provider = createTryOnProvider();

  await getDb().execute(
    `UPDATE tryon_history
     SET status = 'processing', error_message = NULL
     WHERE id = ? AND user_id = ?`,
    [data.historyId, data.userId],
  );
  const result = await provider.generate(
    {
      personImageUrl: history.personImageUrl,
      garments,
      strategy: history.strategy ?? resolveTryOnStrategy(),
      prompt: buildTryOnPrompt(history.strategy ?? resolveTryOnStrategy(), garments),
      promptVersion: tryOnPromptVersion,
    },
    async ({ progressPercent, currentStepLabel }) => {
      await getDb().execute(
        `UPDATE tryon_history
         SET status = 'processing', progress_percent = ?, current_step_label = ?
         WHERE id = ? AND user_id = ?`,
        [progressPercent, currentStepLabel, data.historyId, data.userId],
      );
      await job.updateProgress({ progressPercent, currentStepLabel });
    },
  );

  await getDb().execute(
    `UPDATE tryon_history
     SET status = 'completed', progress_percent = 100, result_image_url = ?,
         model_3d_url = ?, model_version = ?, current_step_label = ?,
         completed_at = UTC_TIMESTAMP()
     WHERE id = ? AND user_id = ?`,
    [
      result.resultImageUrl,
      result.model3dUrl,
      result.modelVersion,
      "Bản xem trước mô phỏng đã sẵn sàng.",
      data.historyId,
      data.userId,
    ],
  );
}

async function ensureWorker() {
  if (!globalForTryOnQueue.closetTryOnWorker) {
    const worker = new Worker<TryOnJobData>(
      queueName,
      async (job) => {
        try {
          await processTryOnTask(job.data, job);
        } catch (error) {
          const attempts = Number(job.opts.attempts ?? 1);
          const willRetry = job.attemptsMade + 1 < attempts;
          await getDb().execute(
            `UPDATE tryon_history
             SET status = ?, error_message = ?, current_step_label = ?
             WHERE id = ? AND user_id = ?`,
            [
              willRetry ? "queued" : "failed",
              error instanceof Error ? error.message.slice(0, 500) : "Try-on processing failed.",
              willRetry ? "Đang thử lại tác vụ..." : "Không thể hoàn tất lần thử đồ này.",
              job.data.historyId,
              job.data.userId,
            ],
          );
          console.error(`[TryOn] Task ${job.data.historyId} failed:`, error);
          throw error;
        }
      },
      {
        connection: getConnection(),
        concurrency: 1,
        limiter: { max: 3, duration: 60_000 },
      },
    );
    worker.on("error", (error) => {
      console.error("[TryOn] Worker error:", error);
    });
    globalForTryOnQueue.closetTryOnWorker = worker;
  }

  await globalForTryOnQueue.closetTryOnWorker.waitUntilReady();
}

export async function enqueueTryOnTask(data: TryOnJobData) {
  await ensureWorker();
  const queue = getQueue();
  await queue.waitUntilReady();
  await queue.add("render", data, { jobId: data.historyId });
}

export async function getTryOnTaskStrategy() {
  return resolveTryOnStrategy();
}

export async function closeTryOnQueue() {
  await Promise.all([
    globalForTryOnQueue.closetTryOnWorker?.close(),
    globalForTryOnQueue.closetTryOnQueue?.close(),
  ]);
  const connection = globalForTryOnQueue.closetTryOnRedis;
  if (connection && connection.status !== "end") await connection.quit();
  globalForTryOnQueue.closetTryOnRedis = undefined;
  globalForTryOnQueue.closetTryOnWorker = undefined;
  globalForTryOnQueue.closetTryOnQueue = undefined;
}
