import { GoogleGenAI } from "@google/genai";
import { uploadTryOnResult } from "@/lib/cloudinary";
import type {
  ITryOnProvider,
  TryOnProviderInput,
  TryOnProviderOutput,
  TryOnProgress,
} from "@/services/tryOn/types";
import { tryOnPreservationPrompt } from "@/services/tryOn/prompt";
import { downloadCloudinaryTryOnImage } from "@/services/tryOn/image-input";

const modelId = process.env.GEMINI_IMAGE_MODEL?.trim() || "gemini-nano-banana-3";
const maxImageBytes = 15 * 1024 * 1024;
const maxCombinedInputBytes = 14 * 1024 * 1024;
const allowedImageMimeTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const slotLabels = {
  bottom: "Quần/váy",
  top: "Áo",
  outerwear: "Áo khoác",
  full_body: "Đầm/set",
  hat: "Mũ",
  bag: "Túi",
  shoes: "Giày",
} as const;

type InlineImage = {
  data: string;
  mimeType: string;
};

type InteractionImage = {
  data?: string;
  mime_type?: string;
  type?: string;
};

type InteractionResponse = {
  errors?: Array<{ code?: string; message?: string }>;
  output_image?: InteractionImage;
  output_text?: string;
  status?: string;
  steps?: Array<{
    content?: InteractionImage[];
    error?: { code?: string | number; message?: string };
    type?: string;
  }>;
};

export class GeminiTryOnProvider implements ITryOnProvider {
  readonly providerId = "gemini";
  private readonly client: GoogleGenAI;

  constructor(apiKey: string) {
    this.client = new GoogleGenAI({
      apiKey,
      httpOptions: { apiVersion: "v1beta" },
    });
  }

  async generate(
    input: TryOnProviderInput,
    reportProgress: (progress: TryOnProgress) => Promise<void>,
  ): Promise<TryOnProviderOutput> {
    const garments = [...input.garments].sort((a, b) => a.layerOrder - b.layerOrder);
    if (garments.length === 0) {
      throw new Error("At least one garment is required for a Gemini try-on.");
    }

    const personImage = await this.loadImage(input.personImageUrl);
    const garmentImages = await Promise.all(
      garments.map((garment) => this.loadImage(garment.imageUrl)),
    );
    const combinedInputBytes = [personImage, ...garmentImages].reduce(
      (total, image) => total + Buffer.byteLength(image.data, "base64"),
      0,
    );
    if (combinedInputBytes > maxCombinedInputBytes) {
      throw new Error("The combined try-on reference images exceed 14 MB. Use smaller images and try again.");
    }
    let resultImage: InlineImage;

    if (input.strategy === "SINGLE_PASS_MULTI") {
      await reportProgress({
        progressPercent: 5,
        currentStepLabel: `Đang gửi toàn bộ set (${garments.length} món) tới Gemini...`,
      });
      resultImage = await this.generateSinglePass(input, personImage, garments, garmentImages);
    } else {
      let currentImage = personImage;

      for (let index = 0; index < garments.length; index += 1) {
        const garment = garments[index];
        await reportProgress({
          progressPercent: 5 + Math.round((index / garments.length) * 85),
          currentStepLabel: `Đang ghép ${slotLabels[garment.category]} (${index + 1}/${garments.length})...`,
        });
        currentImage = await this.generateStep(
          this.buildSequentialPrompt(garment, index, garments.length),
          [
            { type: "text", text: "Current person image. Preserve this image and all previously applied clothing." },
            { type: "image", data: currentImage.data, mime_type: currentImage.mimeType },
            { type: "text", text: `Garment to apply: ${garment.name} (${garment.category}).` },
            {
              type: "image",
              data: garmentImages[index].data,
              mime_type: garmentImages[index].mimeType,
            },
          ],
        );
      }

      resultImage = currentImage;
    }

    await reportProgress({
      progressPercent: 96,
      currentStepLabel: "Đang lưu ảnh kết quả...",
    });
    const uploaded = await uploadTryOnResult(
      Buffer.from(resultImage.data, "base64"),
      resultImage.mimeType,
    );

    await reportProgress({
      progressPercent: 100,
      currentStepLabel: "Đã hoàn tất ảnh thử đồ.",
    });

    return {
      resultImageUrl: uploaded.secure_url,
      model3dUrl: null,
      modelVersion: modelId,
    };
  }

  private async generateSinglePass(
    input: TryOnProviderInput,
    personImage: InlineImage,
    garments: TryOnProviderInput["garments"],
    garmentImages: InlineImage[],
  ): Promise<InlineImage> {
    const content = [
      { type: "text" as const, text: "Person reference image. Keep the person and scene unchanged." },
      { type: "image" as const, data: personImage.data, mime_type: personImage.mimeType },
    ];

    for (const [index, garment] of garments.entries()) {
      content.push(
        {
          type: "text" as const,
          text: `Garment ${index + 1}: ${garment.name}, slot ${garment.category}. Apply this item in the listed outfit order.`,
        },
        {
          type: "image" as const,
          data: garmentImages[index].data,
          mime_type: garmentImages[index].mimeType,
        },
      );
    }

    return this.generateStep(input.prompt, content);
  }

  private buildSequentialPrompt(
    garment: TryOnProviderInput["garments"][number],
    index: number,
    total: number,
  ) {
    return [
      tryOnPreservationPrompt,
      `This is garment ${index + 1} of ${total}: ${garment.name} (${garment.category}).`,
      "The first image is the current try-on result and the second image is the garment reference.",
      "Only add or replace this garment. Preserve all previously applied garments exactly.",
    ].join("\n");
  }

  private async generateStep(
    prompt: string,
    content: Array<
      | { type: "text"; text: string }
      | { type: "image"; data: string; mime_type: string }
    >,
  ): Promise<InlineImage> {
    let response: InteractionResponse;
    try {
      response = await this.client.interactions.create({
        model: modelId,
        input: [{ type: "text", text: prompt }, ...content],
        response_modalities: ["image"],
        generation_config: {
          thinking_level: "medium",
          image_config: { image_size: "2K" },
        },
        store: false,
      });
    } catch (error) {
      throw this.toProviderError(error);
    }

    const output = this.findOutputImage(response);
    if (!output?.data) {
      const details = [
        response.output_text,
        ...((response.errors ?? []).map((item) => `${item.code ?? ""} ${item.message ?? ""}`)),
        ...((response.steps ?? []).map((step) => `${step.error?.code ?? ""} ${step.error?.message ?? ""}`)),
      ].filter(Boolean).join(" ");
      if (this.isSafetyFailure(details)) {
        throw new Error(
          "Gemini blocked this try-on request with a safety filter. Use compliant, non-explicit images and try again.",
        );
      }
      throw new Error(
        `Gemini did not return a result image (interaction status: ${response.status ?? "unknown"}).`,
      );
    }

    const mimeType = output.mime_type ?? "image/png";
    if (!allowedImageMimeTypes.has(mimeType)) {
      throw new Error(`Gemini returned an unsupported image format: ${mimeType}.`);
    }
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(output.data)) {
      throw new Error("Gemini returned image data in an invalid base64 format.");
    }
    const imageBytes = Buffer.from(output.data, "base64");
    if (imageBytes.length === 0 || imageBytes.length > maxImageBytes) {
      throw new Error("Gemini returned an empty image or an image larger than 15 MB.");
    }

    return { data: imageBytes.toString("base64"), mimeType };
  }

  private findOutputImage(response: InteractionResponse): InteractionImage | undefined {
    if (response.output_image?.data) return response.output_image;

    for (const step of [...(response.steps ?? [])].reverse()) {
      if (step.type !== "model_output") continue;
      const image = step.content?.find((item) => item.type === "image" && item.data);
      if (image) return image;
    }
    return undefined;
  }

  private async loadImage(imageUrl: string): Promise<InlineImage> {
    const image = await downloadCloudinaryTryOnImage(imageUrl);
    return { data: image.bytes.toString("base64"), mimeType: image.mimeType };
  }

  private toProviderError(error: unknown): Error {
    const record = typeof error === "object" && error !== null
      ? error as Record<string, unknown>
      : {};
    const status = Number(record.status ?? record.statusCode);
    const details = [
      error instanceof Error ? error.message : String(error),
      typeof record.body === "string" ? record.body : "",
      typeof record.error === "object" ? JSON.stringify(record.error) : "",
    ].join(" ");

    if (
      status === 429 ||
      /resource_exhausted|quota.{0,20}(exceed|limit)|rate.{0,20}limit/i.test(details)
    ) {
      return new Error(
        "Gemini quota or rate limit reached (429). Check API quota, billing, and the Google Cloud project linked to the API key.",
      );
    }
    if (this.isSafetyFailure(details)) {
      return new Error(
        "Gemini blocked this try-on request with a safety filter. Use compliant, non-explicit images and try again.",
      );
    }
    return error instanceof Error ? error : new Error("Gemini try-on request failed.");
  }

  private isSafetyFailure(details: string) {
    return /safety|image_safety|prohibited_content|prompt.{0,20}block|blocked.{0,30}(content|prompt|image)|content filter/i
      .test(details);
  }
}
