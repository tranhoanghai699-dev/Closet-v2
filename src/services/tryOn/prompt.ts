import type { TryOnGarment, TryOnStrategy } from "@/services/tryOn/types";

export const tryOnPromptVersion = "tryon-prompt-v1";
export const tryOnSchemaVersion = "tryon-schema-v1";

export function buildTryOnPrompt(strategy: TryOnStrategy, garments: TryOnGarment[]) {
  const garmentList = garments
    .map((garment, index) => `${index + 1}. ${garment.name} (${garment.category})`)
    .join("\n");
  const preservation =
    "Preserve the person's identity, face, hair, skin, body proportions, pose, hands, background, camera framing, and scene lighting. Change only the clothing. Match each supplied garment's design and color, and render natural fabric drape, folds, texture, lighting, and shadows. Do not add or remove accessories or alter unrelated details.";

  if (strategy === "SINGLE_PASS_MULTI") {
    return `Dress the person in the complete outfit shown by all supplied garment images, matching the provided images to these items in order:\n${garmentList}\n${preservation}`;
  }
  return `Apply the supplied garments in their provided order, from inner layers to outerwear. Preserve already applied clothing while adding each next item:\n${garmentList}\n${preservation}`;
}
