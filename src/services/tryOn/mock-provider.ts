import type {
  ITryOnProvider,
  TryOnProviderInput,
  TryOnProviderOutput,
  TryOnSlot,
  TryOnStrategy,
} from "@/services/tryOn/types";

const slotLabels: Record<TryOnSlot, string> = {
  bottom: "Quần / váy",
  top: "Áo",
  full_body: "Đầm / set",
  outerwear: "Áo khoác",
  hat: "Mũ",
  bag: "Túi",
  shoes: "Giày",
};

const wait = (milliseconds: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

export class MockTryOnProvider implements ITryOnProvider {
  readonly providerId = "mock";

  constructor(private readonly stepDelayMs: number) {}

  async generate(
    input: TryOnProviderInput,
    reportProgress: Parameters<ITryOnProvider["generate"]>[1],
  ): Promise<TryOnProviderOutput> {
    const garments = [...input.garments].sort((a, b) => a.layerOrder - b.layerOrder);
    if (input.strategy === "SINGLE_PASS_MULTI") {
      await reportProgress({
        progressPercent: 10,
        currentStepLabel: `Đang ghép toàn bộ set (${garments.length} món)...`,
      });
      await wait(this.stepDelayMs * garments.length);
      await reportProgress({
        progressPercent: 95,
        currentStepLabel: "Đang hoàn thiện ảnh kết quả...",
      });
    } else {
      for (let index = 0; index < garments.length; index += 1) {
        const garment = garments[index];
        await reportProgress({
          progressPercent: Math.round((index / garments.length) * 90),
          currentStepLabel: `Đang ghép ${slotLabels[garment.category]} (${index + 1}/${garments.length})...`,
        });
        await wait(this.stepDelayMs);
      }
    }

    await reportProgress({
      progressPercent: 100,
      currentStepLabel: "Bản xem trước mô phỏng đã sẵn sàng.",
    });

    return {
      resultImageUrl: null,
      model3dUrl: null,
      modelVersion: `mock-${input.strategy.toLowerCase()}-v1`,
    };
  }
}

export function resolveTryOnStrategy(value = process.env.TRYON_STRATEGY): TryOnStrategy {
  if (value === undefined || value === "") return "SEQUENTIAL_CHAIN";
  if (value === "SEQUENTIAL_CHAIN" || value === "SINGLE_PASS_MULTI") return value;
  throw new Error("TRYON_STRATEGY must be SEQUENTIAL_CHAIN or SINGLE_PASS_MULTI.");
}
