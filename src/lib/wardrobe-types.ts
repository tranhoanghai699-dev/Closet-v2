export const categories = [
  "top",
  "bottom",
  "outerwear",
  "full_body",
  "hat",
  "bag",
  "shoes",
] as const;

export const mixMatchCategories = ["top", "bottom", "hat", "bag", "shoes"] as const;

export type WardrobeCategory = (typeof categories)[number] | "acc";

export const categoryLabels: Record<WardrobeCategory, string> = {
  top: "Áo",
  bottom: "Quần / váy",
  outerwear: "Áo khoác",
  full_body: "Đầm / set",
  hat: "Mũ",
  bag: "Túi",
  shoes: "Giày",
  acc: "Phụ kiện cũ",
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
