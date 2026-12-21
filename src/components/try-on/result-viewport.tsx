"use client";

import { useState } from "react";
import type { TryOnGarment } from "@/services/tryOn/types";
import Static3DViewer from "@/components/try-on/static-3d-viewer";
import TwoDView from "@/components/try-on/2d-view";

type ViewTask = {
  personImageUrl: string;
  personWidth: number;
  personHeight: number;
  resultImageUrl: string | null;
  model3dUrl: string | null;
  status: "queued" | "processing" | "completed" | "failed";
  provider: string;
  savedAt: string | null;
};

const overlayAnchors = {
  top: { left: 0.27, top: 0.24, width: 0.46, height: 0.36 },
  bottom: { left: 0.29, top: 0.52, width: 0.42, height: 0.4 },
  outerwear: { left: 0.22, top: 0.2, width: 0.56, height: 0.55 },
  full_body: { left: 0.25, top: 0.17, width: 0.5, height: 0.77 },
} as const;

function loadImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new window.Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Không tải được ảnh để xuất kết quả."));
    image.src = url;
  });
}

export default function ResultViewport({
  task,
  garments,
  onSave,
}: {
  task: ViewTask | null;
  garments: TryOnGarment[];
  onSave: () => Promise<void>;
}) {
  const [comparison, setComparison] = useState(50);
  const [activeView, setActiveView] = useState<"2d" | "3d">("2d");
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");

  const downloadResult = async () => {
    if (!task || task.status !== "completed") return;
    setDownloading(true);
    setError("");
    try {
      const base = await loadImage(task.personImageUrl);
      const canvas = document.createElement("canvas");
      canvas.width = base.naturalWidth;
      canvas.height = base.naturalHeight;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Trình duyệt không hỗ trợ xuất ảnh.");
      context.drawImage(base, 0, 0);

      if (task.resultImageUrl) {
        const result = await loadImage(task.resultImageUrl);
        context.drawImage(result, 0, 0, canvas.width, canvas.height);
      } else {
        for (const garment of garments) {
          const image = await loadImage(garment.imageUrl);
          const anchor = overlayAnchors[garment.category];
          const maxWidth = canvas.width * anchor.width;
          const maxHeight = canvas.height * anchor.height;
          const scale = Math.min(maxWidth / image.naturalWidth, maxHeight / image.naturalHeight);
          const width = image.naturalWidth * scale;
          const height = image.naturalHeight * scale;
          context.drawImage(
            image,
            canvas.width * anchor.left + (maxWidth - width) / 2,
            canvas.height * anchor.top + (maxHeight - height) / 2,
            width,
            height,
          );
        }
      }

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((result) => {
          if (result) resolve(result);
          else reject(new Error("Không thể tạo file ảnh PNG."));
        }, "image/png");
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `closet-try-on-${Date.now()}.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (downloadError) {
      setError(
        downloadError instanceof Error
          ? downloadError.message
          : "Không thể tải ảnh kết quả. Kiểm tra quyền truy cập ảnh rồi thử lại.",
      );
    } finally {
      setDownloading(false);
    }
  };

  const saveHistory = async () => {
    setSaving(true);
    setError("");
    try {
      await onSave();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Không thể lưu lịch sử.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section aria-label="Kết quả thử đồ" className="min-w-0">
      <div className="mb-4 flex items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-stone-500">ResultViewport</p>
          <h2 className="mt-1 text-lg font-semibold text-stone-900">Kết quả thử đồ</h2>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveView("2d")}
            aria-pressed={activeView === "2d"}
            className={`rounded-full px-3 py-2 text-xs font-medium ${
              activeView === "2d" ? "bg-stone-900 text-white" : "text-stone-600 hover:bg-stone-100"
            }`}
          >
            2D View
          </button>
          <button
            type="button"
            onClick={() => setActiveView("3d")}
            aria-pressed={activeView === "3d"}
            className={`rounded-full px-3 py-2 text-xs font-medium ${
              activeView === "3d" ? "bg-stone-900 text-white" : "text-stone-500 hover:bg-stone-100"
            }`}
          >
            3D View · Coming Soon
          </button>
        </div>
      </div>

      {activeView === "3d" ? (
        <Static3DViewer modelUrl={task?.model3dUrl ?? null} />
      ) : !task ? (
        <div className="grid aspect-[4/5] place-items-center bg-stone-100 px-8 text-center sm:aspect-video">
          <div>
            <p className="text-sm font-medium text-stone-800">Chưa có ảnh kết quả</p>
            <p className="mt-2 max-w-sm text-xs leading-5 text-stone-600">
              Chọn ảnh người mẫu và set đồ, sau đó bắt đầu thử để xem kết quả tại đây.
            </p>
          </div>
        </div>
      ) : task.status === "queued" || task.status === "processing" ? (
        <div className="grid aspect-[4/5] place-items-center bg-stone-100 px-8 text-center sm:aspect-video">
          <div className="w-full max-w-sm">
            <p className="text-sm font-medium text-stone-900">Đang tạo ảnh thử đồ</p>
            <p aria-live="polite" className="mt-2 text-sm text-stone-600">
              {task.status === "queued" ? "Đang chờ worker..." : "Đang xử lý..."}
            </p>
            <p className="mt-1 text-xs text-stone-500">{task.provider}</p>
          </div>
        </div>
      ) : task.status === "failed" ? (
        <div role="alert" className="grid aspect-[4/5] place-items-center bg-stone-100 px-8 text-center sm:aspect-video">
          <p className="max-w-md text-sm text-red-800">Tác vụ thử đồ thất bại. Kiểm tra cấu hình dịch vụ rồi thử lại.</p>
        </div>
      ) : (
        <TwoDView
          personImageUrl={task.personImageUrl}
          personWidth={task.personWidth}
          personHeight={task.personHeight}
          resultImageUrl={task.resultImageUrl}
          garments={garments}
          comparison={comparison}
          onComparisonChange={setComparison}
        />
      )}

      {task?.status === "completed" && (
        <div className="mt-5 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => void saveHistory()}
            disabled={saving || Boolean(task.savedAt)}
            className="rounded-full bg-stone-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-50"
          >
            {saving ? "Đang lưu..." : task.savedAt ? "Đã lưu lịch sử" : "Lưu vào lịch sử"}
          </button>
          <button
            type="button"
            onClick={() => void downloadResult()}
            disabled={downloading}
            className="rounded-full border border-stone-300 px-4 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50"
          >
            {downloading ? "Đang xuất ảnh..." : "Tải ảnh PNG chất lượng cao"}
          </button>
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-red-800">{error}</p>}
    </section>
  );
}
