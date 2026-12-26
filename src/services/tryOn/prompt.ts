import type { TryOnGarment, TryOnStrategy } from "@/services/tryOn/types";

export const tryOnPromptVersion = "tryon-prompt-v3";
export const tryOnSchemaVersion = "tryon-schema-v2";

export const tryOnPreservationPrompt =
  "Preserve the person's identity, face, hair, skin, body proportions, pose, hands, background, camera framing, and scene lighting. Apply only the supplied clothing and accessories; keep all unspecified garments and accessories unchanged. Match each reference item's design and color, and render natural material texture, folds, lighting, and shadows.";

export function buildTryOnPrompt(strategy: TryOnStrategy, garments: TryOnGarment[]) {
  const garmentList = garments
    .map((garment, index) => `${index + 1}. ${garment.name} (${garment.category})`)
    .join("\n");

  if (strategy === "SINGLE_PASS_MULTI") {
    return `Dress the person in the complete outfit shown by all supplied garment images, matching the provided images to these items in order:\n${garmentList}\n${tryOnPreservationPrompt}`;
  }
  return `Apply the supplied garments in their provided order, from inner layers to outerwear. Preserve already applied clothing while adding each next item:\n${garmentList}\n${tryOnPreservationPrompt}`;
}
