import { v2 as cloudinary } from "cloudinary";
import type { UploadApiResponse } from "cloudinary";

let isConfigured = false;

const configureCloudinary = () => {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;

  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error(
      "Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET.",
    );
  }

  if (!isConfigured) {
    cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret });
    isConfigured = true;
  }
};

export const uploadGarmentPng = (image: Buffer): Promise<UploadApiResponse> => {
  configureCloudinary();

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: "closet-v2/wardrobe",
        resource_type: "image",
        format: "png",
        use_filename: false,
        unique_filename: true,
      },
      (error, result) => {
        if (error) {
          reject(error);
          return;
        }
        if (!result) {
          reject(new Error("Cloudinary returned no upload result."));
          return;
        }
        resolve(result);
      },
    );

    stream.end(image);
  });
};

export const uploadUserAvatar = (image: Buffer): Promise<UploadApiResponse> => {
  configureCloudinary();

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: "closet-v2/avatars",
        resource_type: "image",
        transformation: [{ width: 512, height: 512, crop: "limit" }],
        use_filename: false,
        unique_filename: true,
      },
      (error, result) => {
        if (error) {
          reject(error);
          return;
        }
        if (!result) {
          reject(new Error("Cloudinary returned no avatar upload result."));
          return;
        }
        resolve(result);
      },
    );

    stream.end(image);
  });
};

export const uploadPersonImage = (image: Buffer): Promise<UploadApiResponse> => {
  configureCloudinary();

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: "closet-v2/person-images",
        resource_type: "image",
        use_filename: false,
        unique_filename: true,
        allowed_formats: ["jpg", "png", "webp"],
      },
      (error, result) => {
        if (error) {
          reject(error);
          return;
        }
        if (!result) {
          reject(new Error("Cloudinary returned no person image result."));
          return;
        }
        resolve(result);
      },
    );

    stream.end(image);
  });
};

export const uploadTryOnResult = (
  image: Buffer,
  mimeType: string,
): Promise<UploadApiResponse> => {
  const formats: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
  };
  const format = formats[mimeType];
  if (!format) {
    throw new Error(`Unsupported try-on result image format: ${mimeType}.`);
  }

  configureCloudinary();
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: "closet-v2/try-on-results",
        resource_type: "image",
        format,
        use_filename: false,
        unique_filename: true,
      },
      (error, result) => {
        if (error) {
          reject(error);
          return;
        }
        if (!result) {
          reject(new Error("Cloudinary returned no try-on result upload."));
          return;
        }
        resolve(result);
      },
    );
    stream.end(image);
  });
};

export const removeCloudinaryImage = async (publicId: string) => {
  configureCloudinary();
  const result = await cloudinary.uploader.destroy(publicId, {
    resource_type: "image",
    invalidate: true,
  });

  if (result.result !== "ok" && result.result !== "not found") {
    throw new Error(`Cloudinary cleanup failed: ${result.result}`);
  }
};
