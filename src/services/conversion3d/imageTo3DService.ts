export type ImageTo3DResult = {
  modelUrl: string;
  format: "glb" | "gltf";
};

export interface ImageTo3DService {
  convertImageTo3D(imageUrl: string): Promise<ImageTo3DResult>;
}

export class UnconfiguredImageTo3DService implements ImageTo3DService {
  async convertImageTo3D(imageUrl: string): Promise<ImageTo3DResult> {
    if (!imageUrl.trim()) throw new Error("An image URL is required.");
    throw new Error("Image-to-3D conversion is not configured yet.");
  }
}
