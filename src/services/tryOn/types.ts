import type { WardrobeCategory } from "@/lib/wardrobe-types";

export type TryOnSlot = Extract<
  WardrobeCategory,
  "top" | "bottom" | "outerwear" | "full_body" | "hat" | "bag" | "shoes"
>;
export type TryOnClothingSlot = Extract<TryOnSlot, "top" | "bottom" | "outerwear" | "full_body">;
export type TryOnAccessorySlot = Extract<TryOnSlot, "hat" | "bag" | "shoes">;
export type TryOnStrategy = "SEQUENTIAL_CHAIN" | "SINGLE_PASS_MULTI";

export type TryOnGarment = {
  id: string | null;
  name: string;
  imageUrl: string;
  category: TryOnSlot;
  model3dUrl: string | null;
  layerOrder: number;
};

export type TryOnProgress = {
  progressPercent: number;
  currentStepLabel: string;
};

export type TryOnProviderInput = {
  personImageUrl: string;
  garments: TryOnGarment[];
  strategy: TryOnStrategy;
  prompt: string;
  promptVersion: string;
};

export type TryOnProviderOutput = {
  resultImageUrl: string | null;
  model3dUrl: string | null;
  modelVersion: string;
};

export interface ITryOnProvider {
  readonly providerId: string;
  generate(
    input: TryOnProviderInput,
    reportProgress: (progress: TryOnProgress) => Promise<void>,
  ): Promise<TryOnProviderOutput>;
}
