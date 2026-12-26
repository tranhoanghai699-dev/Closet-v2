"use client";

import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import {
  categories,
  categoryLabels,
} from "@/lib/wardrobe-types";
import type { WardrobeCategory, WardrobeItem } from "@/lib/wardrobe-types";

const styleOptions = ["Casual", "Minimalist", "Streetwear", "Workwear", "Y2K", "Gorpcore"];
const maxWardrobeImageBytes = 10 * 1024 * 1024;
const acceptedWardrobeImageTypes = new Set(["image/png", "image/jpeg", "image/webp"]);

const categoryTabs: Array<{ value: "all" | WardrobeCategory; label: string }> = [
  { value: "all", label: "Tất cả" },
  ...categories.map((category) => ({
    value: category,
    label: categoryLabels[category],
  })),
];

type ApiError = { error?: string; details?: string[] };

async function resizeForBackgroundRemoval(file: File) {
  const bitmap = await createImageBitmap(file);
  try {
    const longestSide = Math.max(bitmap.width, bitmap.height);
    if (longestSide <= 1600) return file;

    const scale = 1600 / longestSide;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Trình duyệt không hỗ trợ xử lý ảnh.");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    const resizedBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error("Không thể thu nhỏ ảnh đã chọn."));
        },
        file.type,
        file.type === "image/jpeg" ? 0.92 : undefined,
      );
    });
    return new File([resizedBlob], file.name, {
      type: resizedBlob.type || file.type,
      lastModified: file.lastModified,
    });
  } finally {
    bitmap.close();
  }
}

async function readError(response: Response) {
  const body = (await response.json().catch(() => ({}))) as ApiError;
  return body.details?.join(" ") || body.error || "Có lỗi xảy ra. Vui lòng thử lại.";
}

export default function WardrobeDashboard() {
  const [items, setItems] = useState<WardrobeItem[]>([]);
  const [activeCategory, setActiveCategory] = useState<"all" | WardrobeCategory>("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isRemovingBackground, setIsRemovingBackground] = useState(false);
  const [removalProgress, setRemovalProgress] = useState(0);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<WardrobeCategory>("top");
  const [styleTag, setStyleTag] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [transparentFile, setTransparentFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [editingItem, setEditingItem] = useState<WardrobeItem | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);
  const previewUrlRef = useRef("");

  const setPreview = useCallback((file: Blob | null) => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    const nextUrl = file ? URL.createObjectURL(file) : "";
    previewUrlRef.current = nextUrl;
    setPreviewUrl(nextUrl);
  }, []);

  const loadItems = useCallback(async (signal?: AbortSignal) => {
    try {
      const params = new URLSearchParams();
      if (activeCategory !== "all") params.set("category", activeCategory);
      if (search.trim()) params.set("search", search.trim());
      const response = await fetch(`/api/wardrobe?${params.toString()}`, { signal });
      if (!response.ok) throw new Error(await readError(response));
      const result = (await response.json()) as { items: WardrobeItem[] };
      setItems(result.items);
      setLoadError("");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setLoadError(error instanceof Error ? error.message : "Không thể tải tủ đồ.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [activeCategory, search]);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) void loadItems(controller.signal);
    });
    return () => controller.abort();
  }, [loadItems]);

  useEffect(
    () => () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    },
    [],
  );

  const itemCountLabel = useMemo(() => `${items.length} món đồ`, [items.length]);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    event.target.value = "";
    setFeedback("");
    setTransparentFile(null);
    if (!file) {
      setSelectedFile(null);
      setPreview(null);
      return;
    }
    if (file.size === 0 || file.size > maxWardrobeImageBytes) {
      setSelectedFile(null);
      setPreview(null);
      setFeedback("Ảnh cần có dung lượng từ 1 byte đến 10 MB.");
      return;
    }
    if (!acceptedWardrobeImageTypes.has(file.type)) {
      setSelectedFile(null);
      setPreview(null);
      setFeedback("Chọn ảnh PNG, JPEG hoặc WebP.");
      return;
    }
    setSelectedFile(file);
    setPreview(file);
  };

  const handleRemoveBackground = async () => {
    if (!selectedFile) return;
    setFeedback("");
    setIsRemovingBackground(true);
    setRemovalProgress(0);

    try {
      const { removeBackground } = await import("@imgly/background-removal");
      const imageForRemoval = await resizeForBackgroundRemoval(selectedFile);
      const result = await removeBackground(imageForRemoval, {
        model: "small",
        publicPath: new URL("/imgly-background-removal/", window.location.origin).toString(),
        progress: (_key: string, current: number, total: number) => {
          if (total > 0) setRemovalProgress(Math.min(100, Math.round((current / total) * 100)));
        },
      });
      const pngFile = new File([result], "garment-transparent.png", { type: "image/png" });
      setTransparentFile(pngFile);
      setPreview(pngFile);
      setFeedback("Đã tách nền. Kiểm tra ảnh xem trước rồi lưu vào tủ.");
    } catch (error) {
      console.error("[Wardrobe] Background removal failed:", error);
      setFeedback(
        "Không thể tách nền. Kiểm tra kết nối tải model, thử ảnh khác hoặc dùng PNG đã trong suốt.",
      );
    } finally {
      setIsRemovingBackground(false);
    }
  };

  const resetForm = () => {
    setName("");
    setCategory("top");
    setStyleTag("");
    setSelectedFile(null);
    setTransparentFile(null);
    setPreview(null);
    setRemovalProgress(0);
  };

  const handleAddItem = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!transparentFile) {
      setFeedback("Hãy chọn ảnh và tách nền trước khi lưu.");
      return;
    }
    setIsSaving(true);
    setFeedback("");

    try {
      const body = new FormData();
      body.set("name", name);
      body.set("category", category);
      body.set("styleTag", styleTag);
      body.set("image", transparentFile);
      const response = await fetch("/api/wardrobe", { method: "POST", body });
      if (!response.ok) throw new Error(await readError(response));
      resetForm();
      setFeedback("Đã thêm món đồ vào tủ.");
      await loadItems();
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Không thể lưu món đồ.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (item: WardrobeItem) => {
    if (!window.confirm(`Xóa “${item.name}” khỏi tủ đồ?`)) return;
    setFeedback("");
    try {
      const response = await fetch(`/api/wardrobe/${item.id}`, { method: "DELETE" });
      if (!response.ok) throw new Error(await readError(response));
      setItems((current) => current.filter((entry) => entry.id !== item.id));
      setFeedback("Đã xóa món đồ.");
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Không thể xóa món đồ.");
    }
  };

  const handleUpdate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editingItem) return;
    setIsUpdating(true);
    try {
      const response = await fetch(`/api/wardrobe/${editingItem.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editingItem.name,
          category: editingItem.category,
          styleTag: editingItem.styleTag ?? "",
        }),
      });
      if (!response.ok) throw new Error(await readError(response));
      setFeedback("Đã cập nhật món đồ.");
      setEditingItem(null);
      await loadItems();
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Không thể cập nhật món đồ.");
    } finally {
      setIsUpdating(false);
    }
  };

  return (
    <div className="space-y-10">
      <header className="mb-10 flex flex-col gap-6 border-b border-stone-200 pb-7 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="mb-3 text-xs font-semibold uppercase tracking-[0.2em] text-stone-500">
            Closet / Wardrobe
          </p>
          <h1 className="text-3xl font-semibold tracking-tight text-stone-900 sm:text-4xl">
            Tủ đồ của bạn
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-stone-600">
            Quản lý trang phục đã tách nền, sẵn sàng cho trải nghiệm thử đồ trực tiếp.
          </p>
        </div>
        <p className="text-sm text-stone-500">{itemCountLabel}</p>
      </header>

      <div className="grid gap-10 lg:grid-cols-[320px_minmax(0,1fr)]">
        <section aria-labelledby="add-item-heading" className="h-fit lg:sticky lg:top-8">
          <h2 id="add-item-heading" className="text-lg font-semibold text-stone-900">
            Thêm món đồ
          </h2>
          <p className="mt-1 text-sm leading-5 text-stone-600">
            Ảnh sẽ được xử lý trong trình duyệt trước khi tải lên.
          </p>

          <form onSubmit={handleAddItem} className="mt-5 space-y-4">
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-stone-700">Tên món đồ</span>
              <input
                required
                maxLength={120}
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Ví dụ: Áo sơ mi linen"
                className="w-full rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 text-sm outline-none transition focus:border-stone-700 focus:ring-2 focus:ring-stone-200"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-stone-700">Danh mục</span>
                <select
                  value={category}
                  onChange={(event) => setCategory(event.target.value as WardrobeCategory)}
                  className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-stone-700 focus:ring-2 focus:ring-stone-200"
                >
                  {categories.map((entry) => (
                    <option key={entry} value={entry}>{categoryLabels[entry]}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-stone-700">Phong cách</span>
                <select
                  value={styleTag}
                  onChange={(event) => setStyleTag(event.target.value)}
                  className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-stone-700 focus:ring-2 focus:ring-stone-200"
                >
                  <option value="">Chưa chọn</option>
                  {styleOptions.map((style) => <option key={style}>{style}</option>)}
                </select>
              </label>
            </div>

            <label className="flex min-h-40 cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-stone-300 bg-stone-100/70 px-4 py-6 text-center transition hover:border-stone-500 hover:bg-stone-100">
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleFileChange}
                className="sr-only"
              />
              {previewUrl ? (
                <Image
                  src={previewUrl}
                  alt={transparentFile ? "Ảnh trang phục đã tách nền" : "Ảnh trang phục gốc"}
                  width={400}
                  height={300}
                  unoptimized
                  className="max-h-36 max-w-full object-contain"
                />
              ) : (
                <>
                  <span className="text-sm font-medium text-stone-800">Chọn ảnh trang phục</span>
                  <span className="mt-1 text-xs text-stone-500">PNG, JPG hoặc WebP · tối đa 10 MB</span>
                </>
              )}
            </label>

            {selectedFile && (
              <div className="flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  onClick={handleRemoveBackground}
                  disabled={isRemovingBackground || isSaving}
                  className="flex-1 rounded-lg border border-stone-300 bg-white px-4 py-2.5 text-sm font-medium text-stone-800 transition hover:bg-stone-100 disabled:opacity-50"
                >
                  {isRemovingBackground
                    ? `Đang tách nền${removalProgress ? ` · ${removalProgress}%` : "..."}`
                    : transparentFile ? "Tách nền lại" : "Tách nền"}
                </button>
                {transparentFile && (
                  <button
                    type="submit"
                    disabled={isSaving || isRemovingBackground}
                    className="flex-1 rounded-lg bg-stone-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-stone-700 disabled:opacity-50"
                  >
                    {isSaving ? "Đang lưu..." : "Lưu vào tủ"}
                  </button>
                )}
              </div>
            )}

            <p aria-live="polite" className="min-h-5 text-sm text-stone-600">
              {feedback}
            </p>
          </form>

          <p className="mt-4 border-t border-stone-200 pt-4 text-xs leading-5 text-stone-500">
            Tách nền chạy trên thiết bị của bạn. Model được tải khi dùng lần đầu; cần kết nối mạng
            và trình duyệt tương thích.
          </p>
        </section>

        <section aria-labelledby="wardrobe-heading">
          <div className="flex flex-col gap-4 border-b border-stone-200 pb-5 sm:flex-row sm:items-center sm:justify-between">
            <h2 id="wardrobe-heading" className="text-lg font-semibold text-stone-900">
              Kho trang phục
            </h2>
            <label className="relative block sm:w-64">
              <span className="sr-only">Tìm món đồ</span>
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Tìm trong tủ..."
                className="w-full rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 text-sm outline-none placeholder:text-stone-500 focus:border-stone-700 focus:ring-2 focus:ring-stone-200"
              />
            </label>
          </div>

          <div className="flex gap-2 overflow-x-auto py-4">
            {categoryTabs.map((tab) => (
              <button
                key={tab.value}
                type="button"
                aria-pressed={activeCategory === tab.value}
                onClick={() => setActiveCategory(tab.value)}
                className={`shrink-0 rounded-full px-4 py-2 text-sm font-medium transition ${
                  activeCategory === tab.value
                    ? "bg-stone-900 text-white"
                    : "bg-stone-200/70 text-stone-700 hover:bg-stone-300/70"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {loadError ? (
            <div className="rounded-xl border border-stone-300 bg-white p-6 text-sm text-stone-700">
              <p>{loadError}</p>
              <button
                type="button"
                onClick={() => void loadItems()}
                className="mt-3 font-semibold underline underline-offset-4"
              >
                Tải lại
              </button>
            </div>
          ) : loading ? (
            <p className="py-16 text-center text-sm text-stone-500">Đang tải tủ đồ...</p>
          ) : items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-stone-300 px-6 py-16 text-center">
              <p className="text-sm font-medium text-stone-700">Chưa có món đồ phù hợp.</p>
              <p className="mt-1 text-sm text-stone-500">Thêm trang phục để bắt đầu xây dựng tủ đồ.</p>
            </div>
          ) : (
            <ul className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 xl:grid-cols-4">
              {items.map((item) => (
                <li key={item.id} className="group min-w-0">
                  <div className="relative flex aspect-[3/4] items-center justify-center overflow-hidden rounded-xl bg-[#eeebe6] p-5">
                    <Image
                      src={item.imageUrl}
                      alt={item.name}
                      width={600}
                      height={750}
                      unoptimized
                      loading="lazy"
                      className="h-full w-full object-contain"
                    />
                    <div className="absolute inset-x-2 bottom-2 flex justify-end gap-2 opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                      <button
                        type="button"
                        onClick={() => setEditingItem(item)}
                        className="rounded-md bg-white/95 px-3 py-1.5 text-xs font-medium text-stone-800 shadow-sm hover:bg-white"
                      >
                        Chỉnh sửa
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(item)}
                        className="rounded-md bg-white/95 px-3 py-1.5 text-xs font-medium text-stone-800 shadow-sm hover:bg-white"
                      >
                        Xóa
                      </button>
                    </div>
                    <span className="absolute left-3 top-3 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-medium text-stone-700">
                      {categoryLabels[item.category]}
                    </span>
                  </div>
                  <div className="pt-3">
                    <h3 className="truncate text-sm font-medium text-stone-900">{item.name}</h3>
                    <p className="mt-1 text-xs text-stone-500">{item.styleTag || "Chưa gắn phong cách"}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {editingItem && (
        <div
          className="fixed inset-0 z-20 flex items-center justify-center bg-stone-950/40 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setEditingItem(null);
          }}
        >
          <form
            onSubmit={handleUpdate}
            className="w-full max-w-md rounded-2xl border border-[var(--app-hairline)] bg-[var(--app-panel)] p-6 text-[var(--app-fg)] shadow-xl"
            aria-labelledby="edit-item-heading"
          >
            <h2 id="edit-item-heading" className="text-lg font-semibold">Chỉnh sửa món đồ</h2>
            <label className="mt-5 block text-sm font-medium text-[var(--app-fg)]">
              Tên
              <input
                required
                maxLength={120}
                value={editingItem.name}
                onChange={(event) => setEditingItem({ ...editingItem, name: event.target.value })}
                className="mt-1.5 w-full rounded-lg border border-[var(--app-hairline)] bg-[var(--app-card)] px-3 py-2.5 text-[var(--app-fg)] outline-none focus:border-[var(--app-active-border)]"
              />
            </label>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <label className="text-sm font-medium text-[var(--app-fg)]">
                Danh mục
                <select
                  value={editingItem.category}
                  onChange={(event) => setEditingItem({ ...editingItem, category: event.target.value as WardrobeCategory })}
                  className="mt-1.5 w-full rounded-lg border border-[var(--app-hairline)] bg-[var(--app-card)] px-3 py-2.5 text-[var(--app-fg)]"
                >
                  {editingItem.category === "acc" && <option value="acc">Phụ kiện cũ · chọn Mũ hoặc Túi</option>}
                  {categories.map((entry) => <option key={entry} value={entry}>{categoryLabels[entry]}</option>)}
                </select>
              </label>
              <label className="text-sm font-medium text-[var(--app-fg)]">
                Phong cách
                <select
                  value={editingItem.styleTag ?? ""}
                  onChange={(event) => setEditingItem({ ...editingItem, styleTag: event.target.value || null })}
                  className="mt-1.5 w-full rounded-lg border border-[var(--app-hairline)] bg-[var(--app-card)] px-3 py-2.5 text-[var(--app-fg)]"
                >
                  <option value="">Chưa chọn</option>
                  {styleOptions.map((style) => <option key={style}>{style}</option>)}
                </select>
              </label>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="rounded-lg border border-[var(--app-hairline)] px-4 py-2.5 text-sm font-medium text-[var(--app-fg)]"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={isUpdating}
                className="rounded-lg bg-[var(--app-cta-bg)] px-4 py-2.5 text-sm font-medium text-[var(--app-cta-fg)] disabled:opacity-50"
              >
                {isUpdating ? "Đang lưu..." : "Lưu thay đổi"}
              </button>
            </div>
          </form>
        </div>
      )}

    </div>
  );
}
