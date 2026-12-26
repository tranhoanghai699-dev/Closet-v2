import { Client, handle_file } from "@gradio/client";
import { imageSize } from "image-size";
import type { TryOnSourceImage } from "@/services/tryOn/image-input";
import { huggingFaceSpaceHost, readFirstSpaceResultImage } from "@/services/tryOn/huggingface-output";
import type {
  TryOnAccessorySlot,
  TryOnGarment,
  TryOnProgress,
} from "@/services/tryOn/types";

const timeoutMs = 180_000;
const accessoryLabels: Record<TryOnAccessorySlot, string> = {
  hat: "Mũ",
  bag: "Túi",
  shoes: "Giày",
};

type AccessoryInput = {
  garment: TryOnGarment & { category: TryOnAccessorySlot };
  image: TryOnSourceImage;
};

type GalleryImage = {
  image: ReturnType<typeof handle_file>;
  caption: null;
};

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

function isGalleryValidationError(error: unknown) {
  const { status, detail } = getErrorDetails(error);
  return (
    (status === 422 || /gallerydata|gallery.*(invalid|expected|schema|type)/i.test(detail)) &&
    /(images|gallery|gallerydata|dictionary|validation)/i.test(detail)
  );
}

function getOutputDimensions(image: TryOnSourceImage) {
  const dimensions = imageSize(image.bytes);
  if (!dimensions.width || !dimensions.height) {
    throw new Error("Không đọc được kích thước ảnh người mẫu để phối phụ kiện.");
  }

  const scale = 1024 / Math.max(dimensions.width, dimensions.height);
  const width = Math.round((dimensions.width * scale) / 16) * 16;
  const height = Math.round((dimensions.height * scale) / 16) * 16;
  if (Math.min(width, height) < 256) {
    throw new Error("Ảnh quá cao hoặc quá ngang để Qwen giữ đúng tỉ lệ trong giới hạn kích thước; hãy chọn ảnh có khung hình cân đối hơn.");
  }
  return { width, height };
}

function buildPrompt(accessories: AccessoryInput[]) {
  const lines = ["Photorealistic fashion photo edit of the person in image 1."];
  accessories.forEach(({ garment }, index) => {
    const imageIndex = index + 2;
    if (garment.category === "hat") {
      lines.push(
        `Put the hat from image ${imageIndex} naturally onto the person's head, matching head angle and lighting, keeping the face and visible hair unchanged.`,
      );
    } else if (garment.category === "bag") {
      lines.push(
        `Have the person wear/carry the bag from image ${imageIndex} naturally (crossbody or shoulder strap fitting realistic proportions), keeping the bag design and details accurate.`,
      );
    } else {
      lines.push(
        `Replace only the shoes on the person's feet with the shoes from image ${imageIndex}, keeping pants hem, socks, feet pose, and shadows natural.`,
      );
    }
  });
  lines.push(
    "Strictly preserve the person's exact face, identity, body pose, existing outfit, and original background. Natural lighting and realistic shadows.",
  );
  return lines.join(" ");
}

export class QwenAccessoryTryOnAdapter {
  readonly modelVersion: string;
  private readonly spaceId: string;
  private readonly spaceHost: string;
  private readonly inferenceSteps: number;
  private readonly token: `hf_${string}`;

  constructor(spaceId: string, token: `hf_${string}`) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(spaceId)) {
      throw new Error("HF_ACCESSORY_SPACE_ID phải có định dạng chủ-sở-hữu/tên-space.");
    }
    const configuredSteps = Number(process.env.HF_ACCESSORY_NUM_INFERENCE_STEPS ?? 4);
    if (!Number.isInteger(configuredSteps) || configuredSteps < 1 || configuredSteps > 8) {
      throw new Error("HF_ACCESSORY_NUM_INFERENCE_STEPS phải là số nguyên từ 1 đến 8.");
    }

    this.spaceId = spaceId;
    this.spaceHost = huggingFaceSpaceHost(spaceId);
    this.token = token;
    this.inferenceSteps = configuredSteps;
    this.modelVersion = `qwen-image-edit-2511-fast-steps${configuredSteps}`;
  }

  async apply(
    personImage: TryOnSourceImage,
    accessories: AccessoryInput[],
    reportProgress: (progress: TryOnProgress) => Promise<void>,
  ) {
    if (accessories.length === 0 || accessories.length > 3) {
      throw new Error("Qwen cần từ một đến ba món phụ kiện trong một lượt.");
    }

    const labels = accessories.map(({ garment }) => accessoryLabels[garment.category]).join(", ");
    await reportProgress({
      progressPercent: 78,
      currentStepLabel: `Đang phối phụ kiện: ${labels} (Qwen)...`,
    });

    const images: GalleryImage[] = [
      { image: handle_file(asBlob(personImage)), caption: null },
      ...accessories.map(({ image }) => ({
        image: handle_file(asBlob(image)),
        caption: null,
      })),
    ];
    const parameters = {
      images,
      prompt: buildPrompt(accessories),
      seed: 0,
      randomize_seed: true,
      true_guidance_scale: 1,
      num_inference_steps: this.inferenceSteps,
      ...getOutputDimensions(personImage),
      rewrite_prompt: false,
    };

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
      const prediction = await this.predict(client, parameters);
      return await readFirstSpaceResultImage(
        prediction.data[0],
        this.spaceHost,
        "Space Qwen",
      );
    } catch (error) {
      throw this.toProviderError(error, spaceStatus);
    } finally {
      client.close();
    }
  }

  private async predict(
    client: Client,
    parameters: {
      images: GalleryImage[];
      prompt: string;
      seed: number;
      randomize_seed: boolean;
      true_guidance_scale: number;
      num_inference_steps: number;
      height: number;
      width: number;
      rewrite_prompt: boolean;
    },
  ) {
    try {
      return await this.withTimeout(
        client.predict<unknown[]>("/infer", parameters),
        () => client.close(),
      );
    } catch (error) {
      if (!isGalleryValidationError(error)) throw error;
      const flatImages = parameters.images.map(({ image }) => image);
      return this.withTimeout(
        client.predict<unknown[]>("/infer", { ...parameters, images: flatImages }),
        () => client.close(),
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
      if (result.status === "timeout") throw new Error("QWEN_TIMEOUT");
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
    if (error instanceof Error && error.message === "QWEN_TIMEOUT") {
      return providerError("Space Qwen xử lý quá 180 giây. Space có thể đang khởi động hoặc quá tải; hãy thử lại sau.", status);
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
      return providerError("Space Qwen báo lỗi CORS. Yêu cầu đã được định tuyến qua backend; hãy kiểm tra quyền truy cập Space và thử lại.", status);
    }
    if (
      status === 401 ||
      status === 403 ||
      /unauthorized|invalid.{0,20}token|authentication/i.test(safeDetail)
    ) {
      return providerError("HF_TOKEN không hợp lệ hoặc chưa được cấp quyền truy cập Space Qwen.", status);
    }
    if (
      status === 502 ||
      status === 503 ||
      status === 504 ||
      spaceStatus === "sleeping" ||
      spaceStatus === "starting" ||
      spaceStatus === "building" ||
      /sleeping|starting|building|overload|queue.{0,10}full|unavailable|out of memory|space.{0,20}(loading|asleep)/i.test(
        safeDetail,
      )
    ) {
      return providerError("Space Qwen đang ngủ, khởi động hoặc quá tải. Vui lòng chờ một lúc rồi thử lại.", status);
    }
    return providerError(
      safeDetail
        ? `Không thể phối phụ kiện với Space Qwen: ${safeDetail}`
        : "Không thể phối phụ kiện với Space Qwen. Vui lòng thử lại sau.",
      status,
    );
  }
}
