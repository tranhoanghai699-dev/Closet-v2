import { Client, handle_file } from "@gradio/client";
import { uploadTryOnResult } from "@/lib/cloudinary";
import { downloadCloudinaryTryOnImage, type TryOnSourceImage } from "@/services/tryOn/image-input";
import { huggingFaceSpaceHost, readFirstSpaceResultImage } from "@/services/tryOn/huggingface-output";
import { QwenAccessoryTryOnAdapter } from "@/services/tryOn/qwen-accessory-adapter";
import type {
  ITryOnProvider,
  TryOnGarment,
  TryOnAccessorySlot,
  TryOnClothingSlot,
  TryOnProviderInput,
  TryOnProviderOutput,
  TryOnProgress,
} from "@/services/tryOn/types";

const timeoutMs = 180_000;
const garmentTypes: Record<TryOnClothingSlot, "upper_body" | "lower_body" | "dresses"> = {
  top: "upper_body",
  outerwear: "upper_body",
  bottom: "lower_body",
  full_body: "dresses",
};
const slotLabels: Record<TryOnClothingSlot, string> = {
  top: "Áo",
  outerwear: "Áo khoác",
  bottom: "Quần/váy",
  full_body: "Đầm/set",
};

type ResolvedGarment = { garment: TryOnGarment; image: TryOnSourceImage };
type ResolvedClothingGarment = ResolvedGarment & {
  garment: TryOnGarment & { category: TryOnClothingSlot };
};
type ResolvedAccessoryGarment = ResolvedGarment & {
  garment: TryOnGarment & { category: TryOnAccessorySlot };
};

function isClothingGarment(entry: ResolvedGarment): entry is ResolvedClothingGarment {
  return ["top", "outerwear", "bottom", "full_body"].includes(entry.garment.category);
}

function isAccessoryGarment(entry: ResolvedGarment): entry is ResolvedAccessoryGarment {
  return ["hat", "bag", "shoes"].includes(entry.garment.category);
}

function isHuggingFaceToken(value: string): value is `hf_${string}` {
  return value.startsWith("hf_") && value.length > 3;
}

function asBlob(image: TryOnSourceImage) {
  return new Blob([new Uint8Array(image.bytes)], { type: image.mimeType });
}

function getErrorDetails(error: unknown) {
  const record =
    typeof error === "object" && error !== null ? (error as Record<string, unknown>) : {};
  const status = Number(record.status ?? record.statusCode);
  const detail = [
    error instanceof Error ? error.message : String(error),
    typeof record.body === "string" ? record.body : "",
    typeof record.error === "object" ? JSON.stringify(record.error) : "",
  ]
    .filter(Boolean)
    .join(" ");
  return { status, detail };
}

function providerError(message: string, status: number) {
  const result = new Error(message);
  if (Number.isInteger(status) && status > 0) {
    Object.assign(result, { statusCode: status });
  }
  return result;
}

function isRadioTypeError(error: unknown) {
  const { detail } = getErrorDetails(error);
  return /(ref_acceleration|vt_repaint)/i.test(detail) &&
    /(boolean|bool|string|literal|type|expected|invalid)/i.test(detail);
}

export class HuggingFaceTryOnProvider implements ITryOnProvider {
  readonly providerId = "huggingface-multi-model";
  private readonly spaceId: string;
  private readonly accessorySpaceId: string;
  private readonly token: `hf_${string}`;
  private readonly spaceHost: string;

  constructor() {
    this.spaceId = process.env.HF_SPACE_ID?.trim() || "franciszzj/Leffa";
    this.accessorySpaceId =
      process.env.HF_ACCESSORY_SPACE_ID?.trim() || "linoyts/Qwen-Image-Edit-2511-Fast";
    const token = process.env.HF_TOKEN?.trim();
    if (!token || !isHuggingFaceToken(token)) {
      throw new Error("HF_TOKEN cần được cấu hình ở server để dùng Hugging Face Spaces.");
    }
    if (!/^[\w.-]+\/[\w.-]+$/.test(this.spaceId)) {
      throw new Error("HF_SPACE_ID phải có định dạng chủ-sở-hữu/tên-space.");
    }
    if (!/^[\w.-]+\/[\w.-]+$/.test(this.accessorySpaceId)) {
      throw new Error("HF_ACCESSORY_SPACE_ID phải có định dạng chủ-sở-hữu/tên-space.");
    }
    this.token = token;
    this.spaceHost = huggingFaceSpaceHost(this.spaceId);
  }

  async generate(
    input: TryOnProviderInput,
    reportProgress: (progress: TryOnProgress) => Promise<void>,
  ): Promise<TryOnProviderOutput> {
    const garments = [...input.garments].sort((a, b) => a.layerOrder - b.layerOrder);
    if (garments.length === 0) {
      throw new Error("Cần chọn ít nhất một món đồ để thử.");
    }
    if (
      garments.some((garment) => garment.category === "top") &&
      garments.some((garment) => garment.category === "outerwear")
    ) {
      throw new Error("Leffa chỉ hỗ trợ một món thân trên mỗi lượt; hãy chọn áo hoặc áo khoác.");
    }
    const accessoryCount = garments.filter((garment) =>
      ["hat", "bag", "shoes"].includes(garment.category),
    ).length;
    if (accessoryCount > 3) {
      throw new Error("Chỉ có thể phối tối đa ba phụ kiện: mũ, túi và giày.");
    }

    const personImage = await downloadCloudinaryTryOnImage(input.personImageUrl);
    const resolvedGarments: ResolvedGarment[] = await Promise.all(
      garments.map(async (garment) => ({
        garment,
        image: await downloadCloudinaryTryOnImage(garment.imageUrl),
      })),
    );
    const clothingItems = resolvedGarments.filter(isClothingGarment);
    const accessoryItems = resolvedGarments.filter(isAccessoryGarment);

    await reportProgress({
      progressPercent: 2,
      currentStepLabel: clothingItems.length
        ? "Đang mặc quần áo (Leffa)..."
        : "Đang chuẩn bị phối phụ kiện...",
    });

    let currentImage = personImage;
    const modelVersions: string[] = [];

    if (clothingItems.length > 0) {
      let client: Client | undefined;
      let connectionTimedOut = false;
      let spaceStatus: string | undefined;
      const connection = Client.connect(this.spaceId, {
        token: this.token,
        status_callback: (status) => {
          spaceStatus = status.status;
        },
      }).then((connected) => {
        if (connectionTimedOut) connected.close();
        return connected;
      });

      try {
        client = await this.withTimeout(connection, () => {
          connectionTimedOut = true;
        });
      } catch (error) {
        throw this.toProviderError(error, spaceStatus);
      }

      try {
        for (let index = 0; index < clothingItems.length; index += 1) {
          const entry = clothingItems[index];
          await reportProgress({
            progressPercent: 5 + Math.round((index / clothingItems.length) * 65),
            currentStepLabel: `Đang ghép ${slotLabels[entry.garment.category]} (${index + 1}/${clothingItems.length}) · Leffa...`,
          });

          try {
            const prediction = await this.predict(
              client,
              currentImage,
              entry.image,
              entry.garment,
              () => client?.close(),
            );
            currentImage = await readFirstSpaceResultImage(
              prediction.data,
              this.spaceHost,
              "Space Leffa",
            );
          } catch (error) {
            throw this.toProviderError(error, spaceStatus);
          }
        }
      } finally {
        client.close();
      }
      modelVersions.push("leffa-vt-step30-scale2.5-seed42");
    }

    if (accessoryItems.length > 0) {
      const accessorySpace = new QwenAccessoryTryOnAdapter(this.accessorySpaceId, this.token);
      currentImage = await accessorySpace.apply(currentImage, accessoryItems, reportProgress);
      modelVersions.push(accessorySpace.modelVersion);
    }

    await reportProgress({
      progressPercent: 96,
      currentStepLabel: "Đang lưu ảnh kết quả...",
    });
    const uploaded = await uploadTryOnResult(currentImage.bytes, currentImage.mimeType);

    await reportProgress({
      progressPercent: 100,
      currentStepLabel: "Đã hoàn tất ảnh thử đồ.",
    });

    return {
      resultImageUrl: uploaded.secure_url,
      model3dUrl: null,
      modelVersion: modelVersions.join("+"),
    };
  }

  private async predict(
    client: Client,
    personImage: TryOnSourceImage,
    garmentImage: TryOnSourceImage,
    garment: TryOnGarment & { category: TryOnClothingSlot },
    onTimeout: () => void,
  ) {
    const modelType =
      garment.category === "bottom" || garment.category === "full_body"
        ? "dress_code"
        : "viton_hd";
    const parameters = {
      src_image_path: handle_file(asBlob(personImage)),
      ref_image_path: handle_file(asBlob(garmentImage)),
      ref_acceleration: false,
      step: 30,
      scale: 2.5,
      seed: 42,
      vt_model_type: modelType,
      vt_garment_type: garmentTypes[garment.category],
      vt_repaint: false,
    };

    try {
      return await this.withTimeout(
        client.predict<unknown[]>("/leffa_predict_vt", parameters),
        onTimeout,
      );
    } catch (error) {
      if (!isRadioTypeError(error)) throw error;

      return this.withTimeout(
        client.predict<unknown[]>("/leffa_predict_vt", {
          ...parameters,
          ref_acceleration: "False",
          vt_repaint: "False",
        }),
        onTimeout,
      );
    }
  }

  private async withTimeout<T>(promise: Promise<T>, onTimeout: () => void): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settledPromise = promise.then(
      (value) => ({ status: "resolved" as const, value }),
      (error: unknown) => ({ status: "rejected" as const, error }),
    );
    const timeout = new Promise<{ status: "timeout" }>((resolve) => {
      timer = setTimeout(() => {
        onTimeout();
        resolve({ status: "timeout" });
      }, timeoutMs);
    });
    try {
      const result = await Promise.race([settledPromise, timeout]);
      if (result.status === "timeout") throw new Error("LEFFA_TIMEOUT");
      if (result.status === "rejected") throw result.error;
      return result.value;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private toProviderError(error: unknown, spaceStatus?: string): Error {
    const { status, detail } = getErrorDetails(error);
    const safeDetail = detail
      .replaceAll(this.token, "[đã ẩn token]")
      .replace(/hf_[A-Za-z0-9]+/g, "[đã ẩn token]")
      .slice(0, 300);
    if (
      error instanceof Error &&
      error.message === "LEFFA_TIMEOUT"
    ) {
      return providerError("Space Leffa xử lý quá 180 giây. Space có thể đang khởi động hoặc quá tải; hãy thử lại sau.", status);
    }
    if (
      status === 429 ||
      /zerogpu|quota.{0,30}(exceed|limit)|exceeded.{0,40}(runs|quota)|daily.{0,20}limit/i.test(
        safeDetail,
      )
    ) {
      return providerError("Quota ZeroGPU miễn phí của Hugging Face đã hết hoặc đang giới hạn. Hãy thử lại sau khi quota được làm mới.", status);
    }
    if (/cors/i.test(safeDetail)) {
      return providerError("Space Leffa báo lỗi CORS. Yêu cầu đã được định tuyến qua backend; hãy kiểm tra quyền truy cập Space và thử lại.", status);
    }
    if (
      status === 401 ||
      status === 403 ||
      /unauthorized|invalid.{0,20}token|authentication/i.test(safeDetail)
    ) {
      return providerError("HF_TOKEN không hợp lệ hoặc chưa được cấp quyền truy cập Space Leffa.", status);
    }
    if (
      status === 502 ||
      status === 503 ||
      status === 504 ||
      spaceStatus === "sleeping" ||
      spaceStatus === "starting" ||
      spaceStatus === "building" ||
      /sleeping|starting|building|overload|queue.{0,10}full|unavailable|space.{0,20}(loading|asleep)/i.test(
        safeDetail,
      )
    ) {
      return providerError("Space Leffa đang ngủ, khởi động hoặc quá tải. Vui lòng chờ một lúc rồi thử lại.", status);
    }
    return providerError(
      safeDetail
        ? `Không thể hoàn tất thử đồ với Space Leffa: ${safeDetail}`
        : "Không thể hoàn tất thử đồ với Space Leffa. Vui lòng thử lại sau.",
      status,
    );
  }
}
