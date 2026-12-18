import { z } from "zod";
import {
  categories,
  type WardrobeCategory,
} from "@/lib/wardrobe-types";

export { categories };

export const categorySchema = z.enum(categories);

export const wardrobeUserId = () => {
  const configuredId =
    process.env.WARDROBE_USER_ID ??
    "00000000-0000-4000-8000-000000000001";
  const parsedId = z.string().uuid().safeParse(configuredId);

  if (!parsedId.success) {
    throw new Error("WARDROBE_USER_ID must be a valid UUID.");
  }

  return parsedId.data;
};

export const wardrobeItemSchema = z.object({
  name: z.string().trim().min(1).max(120),
  category: categorySchema,
  styleTag: z.string().trim().max(80).optional().transform((value) => value || null),
});

export const updateWardrobeItemSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    category: categorySchema.optional(),
    styleTag: z
      .string()
      .trim()
      .max(80)
      .optional()
      .transform((value) => (value === undefined ? undefined : value || null)),
  })
  .refine(
    (value) =>
      value.name !== undefined ||
      value.category !== undefined ||
      value.styleTag !== undefined,
    { message: "At least one field must be provided." },
  );

export type { WardrobeCategory };
