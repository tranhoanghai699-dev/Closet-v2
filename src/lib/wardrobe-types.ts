export const categories = [
  "top",
  "bottom",
  "outerwear",
  "full_body",
  "shoes",
  "acc",
] as const;

export const mixMatchCategories = ["top", "bottom", "shoes", "acc"] as const;

export type WardrobeCategory = (typeof categories)[number];

export const categoryLabels: Record<WardrobeCategory, string> = {
  top: "Áo",
  bottom: "Quần / váy",
  outerwear: "Áo khoác",
  full_body: "Đầm / set",
  shoes: "Giày",
  acc: "Phụ kiện",
};

export type WardrobeItem = {
  id: string;
  name: string;
  category: WardrobeCategory;
  styleTag: string | null;
  imageUrl: string;
  backgroundRemoved: boolean;
  model3dUrl?: string | null;
  createdAt: string;
};
