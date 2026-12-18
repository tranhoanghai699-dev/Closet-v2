export const categories = ["top", "bottom", "shoes", "acc"] as const;

export type WardrobeCategory = (typeof categories)[number];

export const categoryLabels: Record<WardrobeCategory, string> = {
  top: "Áo",
  bottom: "Quần",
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
  createdAt: string;
};
