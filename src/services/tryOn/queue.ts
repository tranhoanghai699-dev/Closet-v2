import { Queue, UnrecoverableError, Worker, type Job } from "bullmq";
import IORedis from "ioredis";
import type { RowDataPacket } from "mysql2";
import { getDb } from "@/lib/db";
import { ensureTryOnSchema } from "@/lib/try-on-schema";
import {
  createTryOnProvider,
  resolveTryOnProviderName,
  resolveTryOnStrategy,
} from "@/services/tryOn/provider";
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
  status: "queued" | "processing" | "completed" | "failed";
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
  closetTryOnQueueRedis?: IORedis;
  closetTryOnWorkerRedis?: IORedis;
  closetTryOnQueue?: Queue<TryOnJobData>;
  closetTryOnWorker?: Worker<TryOnJobData>;
  closetTryOnStartup?: Promise<void>;
};

const globalForTryOnQueue = globalThis as TryOnQueueGlobal;

const queueConnectionTimeoutMs = 5_000;

function createRedisConnection(forWorker: boolean) {
  const options = {
    connectTimeout: queueConnectionTimeoutMs,
    maxRetriesPerRequest: forWorker ? null : 1,
    ...(!forWorker ? { commandTimeout: queueConnectionTimeoutMs } : {}),
    ...(!forWorker ? { retryStrategy: () => null } : {}),
  };
  const redisUrl = process.env.REDIS_URL?.trim();
  const connection = redisUrl
    ? new IORedis(redisUrl, options)
    : new IORedis({
        ...options,
        host: process.env.REDIS_HOST ?? "127.0.0.1",
        port: Number(process.env.REDIS_PORT ?? 6379),
      });
  connection.on("error", (error) => {
    console.error(`[TryOn] ${forWorker ? "Worker" : "Queue"} Redis connection error:`, error);
  });
  return connection;
}

function getQueueConnection() {
  if (!globalForTryOnQueue.closetTryOnQueueRedis) {
    globalForTryOnQueue.closetTryOnQueueRedis = createRedisConnection(false);
  }
  return globalForTryOnQueue.closetTryOnQueueRedis;
}

function getWorkerConnection() {
  if (!globalForTryOnQueue.closetTryOnWorkerRedis) {
    globalForTryOnQueue.closetTryOnWorkerRedis = createRedisConnection(true);
  }
  return globalForTryOnQueue.closetTryOnWorkerRedis;
}

function getQueue() {
  if (!globalForTryOnQueue.closetTryOnQueue) {
    globalForTryOnQueue.closetTryOnQueue = new Queue<TryOnJobData>(queueName, {
      connection: getQueueConnection(),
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

function isPermanentTryOnError(error: unknown) {
  if (error instanceof UnrecoverableError) return true;
  const record =
    typeof error === "object" && error !== null ? (error as Record<string, unknown>) : {};
  const status = Number(record.status ?? record.statusCode);
  if ([400, 401, 403, 429].includes(status)) return true;
  const message = error instanceof Error ? error.message : String(error);
  return /(?:HTTP|status(?:\s+code)?)\s*[:=]?\s*(?:400|401|403|429)\b|zero.?gpu|quota|rate limit|safety filter|image_safety|prohibited_content|content filter|tỷ lệ|tỉ lệ|HF_TOKEN không hợp lệ|không hỗ trợ|sai định dạng/i.test(
    message,
  );
}

async function processTryOnTask(data: TryOnJobData, job: Job<TryOnJobData>) {
  const [historyRows] = await getDb().execute<TryOnJobRow[]>(
    `SELECT person_image_url_snapshot AS personImageUrl, strategy, status
     FROM tryon_history WHERE id = ? AND user_id = ? LIMIT 1`,
    [data.historyId, data.userId],
  );
  const history = historyRows[0];
  if (!history) throw new Error("Try-on history record was not found.");
  if (history.status === "failed" || history.status === "completed") return;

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
      provider.providerId === "mock"
        ? "Bản xem trước mô phỏng đã sẵn sàng."
        : "Đã hoàn tất ảnh thử đồ.",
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
          const permanent = isPermanentTryOnError(error);
          const willRetry = !permanent && job.attemptsMade + 1 < attempts;
          const failure =
            permanent && !(error instanceof UnrecoverableError)
              ? new UnrecoverableError(
                  error instanceof Error ? error.message : "Try-on failed permanently.",
                )
              : error;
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
          throw failure;
        }
      },
      {
        connection: getWorkerConnection(),
        concurrency: 1,
        limiter: { max: 3, duration: 60_000 },
      },
    );
    worker.on("error", (error) => {
      console.error("[TryOn] Worker error:", error);
    });
    globalForTryOnQueue.closetTryOnWorker = worker;
  }
}

export async function enqueueTryOnTask(data: TryOnJobData) {
  await ensureTryOnWorker();
  const queue = getQueue();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      queue.waitUntilReady(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Try-on queue connection timed out.")),
          queueConnectionTimeoutMs,
        );
      }),
    ]);
    await queue.add("render", data, { jobId: data.historyId });
  } catch (error) {
    await discardQueueConnection();
    throw new TryOnQueueUnavailableError(error);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export class TryOnQueueUnavailableError extends Error {
  readonly code = "ECONNREFUSED";

  constructor(cause: unknown) {
    super("Try-on queue is unavailable.", { cause });
  }
}

async function discardQueueConnection() {
  const queue = globalForTryOnQueue.closetTryOnQueue;
  const connection = globalForTryOnQueue.closetTryOnQueueRedis;
  globalForTryOnQueue.closetTryOnQueue = undefined;
  globalForTryOnQueue.closetTryOnQueueRedis = undefined;
  try {
    await queue?.close();
  } catch (error) {
    console.error("[TryOn] Failed to close unavailable Queue:", error);
  }
  if (connection && connection.status !== "end") connection.disconnect();
}

export async function ensureTryOnWorker() {
  if (!globalForTryOnQueue.closetTryOnStartup) {
    globalForTryOnQueue.closetTryOnStartup = (async () => {
      await ensureTryOnSchema();
      await getDb().execute(
        `UPDATE tryon_history
         SET status = 'failed', error_message = 'Task was interrupted for more than 10 minutes.',
             current_step_label = 'Tác vụ bị gián đoạn quá lâu và đã dừng.'
         WHERE status IN ('queued', 'processing')
           AND updated_at < UTC_TIMESTAMP() - INTERVAL 10 MINUTE`,
      );
      ensureWorker();
    })().catch((error: unknown) => {
      globalForTryOnQueue.closetTryOnStartup = undefined;
      throw error;
    });
  }
  await globalForTryOnQueue.closetTryOnStartup;
}

export async function getTryOnTaskStrategy() {
  if (resolveTryOnProviderName() === "huggingface") {
    return "SEQUENTIAL_CHAIN" as const;
  }
  return resolveTryOnStrategy();
}

export async function closeTryOnQueue() {
  await Promise.all([
    globalForTryOnQueue.closetTryOnWorker?.close(),
    globalForTryOnQueue.closetTryOnQueue?.close(),
  ]);
  const connections = [
    globalForTryOnQueue.closetTryOnQueueRedis,
    globalForTryOnQueue.closetTryOnWorkerRedis,
  ];
  connections.forEach((connection) => {
    if (connection && connection.status !== "end") connection.disconnect();
  });
  globalForTryOnQueue.closetTryOnQueueRedis = undefined;
  globalForTryOnQueue.closetTryOnWorkerRedis = undefined;
  globalForTryOnQueue.closetTryOnWorker = undefined;
  globalForTryOnQueue.closetTryOnQueue = undefined;
  globalForTryOnQueue.closetTryOnStartup = undefined;
}
