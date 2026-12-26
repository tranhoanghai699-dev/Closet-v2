"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import type { TryOnGarment } from "@/services/tryOn/types";
import Static3DViewer from "@/components/try-on/static-3d-viewer";
import TwoDView from "@/components/try-on/2d-view";

type ViewTask = {
  id: string;
  personImageUrl: string;
  personWidth: number;
  personHeight: number;
  resultImageUrl: string | null;
  model3dUrl: string | null;
  status: "queued" | "processing" | "completed" | "failed";
  provider: string;
  savedAt: string | null;
  progressPercent: number;
  currentStepLabel: string | null;
  errorMessage: string | null;
};

type PersonPreview = {
  imageUrl: string;
  width: number;
  height: number;
};

const overlayAnchors = {
  top: { left: 0.27, top: 0.24, width: 0.46, height: 0.36 },
  bottom: { left: 0.29, top: 0.52, width: 0.42, height: 0.4 },
  outerwear: { left: 0.22, top: 0.2, width: 0.56, height: 0.55 },
  full_body: { left: 0.25, top: 0.17, width: 0.5, height: 0.77 },
  hat: { left: 0.35, top: 0.07, width: 0.3, height: 0.18 },
  bag: { left: 0.08, top: 0.35, width: 0.24, height: 0.36 },
  shoes: { left: 0.32, top: 0.87, width: 0.36, height: 0.1 },
} as const;

function scannerStep(task: ViewTask) {
  return `${task.currentStepLabel ?? "Đang xử lý..."} · ${task.provider}`;
}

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
  selectedPerson,
  onSave,
}: {
  task: ViewTask | null;
  garments: TryOnGarment[];
  selectedPerson: PersonPreview | null;
  onSave: () => Promise<void>;
}) {
  const [comparison, setComparison] = useState(50);
  const [activeView, setActiveView] = useState<"2d" | "3d">("2d");
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const [elapsed, setElapsed] = useState({ taskId: "", seconds: 0 });

  useEffect(() => {
    if (task?.status !== "processing") return;
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsed({ taskId: task.id, seconds: (Date.now() - startedAt) / 1000 });
    }, 100);
    return () => window.clearInterval(timer);
  }, [task?.id, task?.status]);

  const downloadResult = async () => {
    if (!task || task.status !== "completed") return;
    setDownloading(true);
    setError("");
    try {
      let canvas: HTMLCanvasElement;
      if (task.resultImageUrl) {
        const result = await loadImage(task.resultImageUrl);
        if (!result.naturalWidth || !result.naturalHeight) {
          throw new Error("Ảnh kết quả không có kích thước hợp lệ.");
        }
        canvas = document.createElement("canvas");
        canvas.width = result.naturalWidth;
        canvas.height = result.naturalHeight;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Trình duyệt không hỗ trợ xuất ảnh.");
        context.drawImage(result, 0, 0);
      } else {
        const base = await loadImage(task.personImageUrl);
        canvas = document.createElement("canvas");
        canvas.width = base.naturalWidth;
        canvas.height = base.naturalHeight;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Trình duyệt không hỗ trợ xuất ảnh.");
        context.drawImage(base, 0, 0);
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

  const personImageUrl = task?.personImageUrl ?? selectedPerson?.imageUrl;
  const elapsedSeconds = task && elapsed.taskId === task.id ? elapsed.seconds : 0;

  return (
    <section aria-label="Kết quả thử đồ" className="min-w-0">
      <header className="result-topbar">
        <div className="min-w-0">
          <p className="studio-mono truncate text-[var(--app-muted)]">Closet / Try-On Studio</p>
        </div>
        <div className="result-mode-switch" role="group" aria-label="Chế độ xem kết quả">
          <button type="button" onClick={() => setActiveView("2d")} aria-pressed={activeView === "2d"}>
            2D Studio
          </button>
          <button type="button" onClick={() => setActiveView("3d")} aria-pressed={activeView === "3d"}>
            3D View <span className="hidden sm:inline">(Soon)</span>
          </button>
        </div>
        <span className="studio-mono result-provider">
          <i aria-hidden="true" />
          {task ? task.provider.toUpperCase().replace("HUGGINGFACE-MULTI-MODEL", "LEFFA + QWEN") : "AI PIPELINE READY"}
        </span>
      </header>

      {activeView === "3d" ? (
        <div className="studio-result-frame studio-stage-grid">
          <Static3DViewer modelUrl={task?.model3dUrl ?? null} />
        </div>
      ) : task?.status === "completed" ? (
        <TwoDView
          personImageUrl={task.personImageUrl}
          personWidth={task.personWidth}
          personHeight={task.personHeight}
          resultImageUrl={task.resultImageUrl}
          garments={garments}
          comparison={comparison}
          onComparisonChange={setComparison}
        />
      ) : (
        <div
          className={`studio-result-frame studio-stage-grid ${task?.status === "processing" ? "studio-scanline" : ""}`}
          style={{ aspectRatio: `${task?.personWidth ?? selectedPerson?.width ?? 4} / ${task?.personHeight ?? selectedPerson?.height ?? 5}` }}
        >
          {personImageUrl && (
            <Image
              src={personImageUrl}
              alt="Ảnh người mẫu trong phòng thử đồ"
              fill
              unoptimized
              sizes="(max-width: 768px) 100vw, 72vw"
              className="object-contain"
            />
          )}
          {!task && !selectedPerson && (
            <div className="absolute inset-0 grid place-items-center px-8 text-center">
              <div>
                <p className="studio-mono text-[var(--app-muted)]">Result viewport</p>
                <p className="mt-2 text-sm font-medium text-[var(--app-fg)]">Không gian thử đồ đang sẵn sàng</p>
                <p className="mt-1 max-w-sm text-xs leading-5 text-[var(--app-muted)]">Chọn ảnh người mẫu và các món đồ để bắt đầu.</p>
              </div>
            </div>
          )}

          {!task && selectedPerson && (
            <span className="absolute bottom-3 left-3 z-[3] rounded-full border border-[var(--app-hairline)] bg-[var(--app-panel)]/80 px-3 py-1.5 text-[10px] text-[var(--app-fg)] backdrop-blur-md">
              Ảnh gốc · sẵn sàng phối đồ
            </span>
          )}

          {(task?.status === "queued" || task?.status === "processing") && (
            <div className="absolute inset-x-3 bottom-3 z-[3] rounded-xl border border-white/15 bg-[#111114]/80 p-3 text-white backdrop-blur-xl sm:inset-x-5 sm:bottom-5 sm:max-w-[min(430px,calc(100%-40px))]">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p aria-live="polite" className="studio-mono truncate text-[10px] text-white/90">
                    {task.status === "processing" ? scannerStep(task) : "QUEUE · WAITING FOR WORKER"}
                  </p>
                  <p className="mt-1 truncate text-xs text-white/65">
                    {task.status === "processing"
                      ? `${task.progressPercent}% hoàn tất`
                      : task.currentStepLabel ?? "Đang chờ worker..."}
                  </p>
                </div>
                <span className="studio-mono shrink-0 text-[10px] tabular-nums text-white/75">
                  {task.status === "processing" ? `${elapsedSeconds.toFixed(1)}s` : `${task.progressPercent}%`}
                </span>
              </div>
              <div className="mt-2 h-[2px] overflow-hidden bg-white/20">
                <div
                  className="h-full origin-left bg-white transition-transform duration-300 ease-out"
                  style={{ transform: `scaleX(${Math.max(0, Math.min(100, task.progressPercent)) / 100})` }}
                />
              </div>
            </div>
          )}

          {task?.status === "failed" && (
            <div role="alert" className="absolute inset-x-3 bottom-3 z-[3] rounded-xl border border-red-200/20 bg-[#111114]/85 p-4 text-sm text-white backdrop-blur-xl sm:inset-x-5 sm:bottom-5">
              <p className="font-medium">Tác vụ thử đồ thất bại</p>
              <p className="mt-1 text-xs leading-5 text-white/70">{task.errorMessage ?? "Kiểm tra cấu hình dịch vụ rồi thử lại."}</p>
            </div>
          )}
        </div>
      )}

      {task?.status === "completed" && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void saveHistory()}
            disabled={saving || Boolean(task.savedAt)}
            className="min-h-10 rounded-full bg-[var(--app-cta-bg)] px-4 text-xs font-medium text-[var(--app-cta-fg)] disabled:opacity-50"
          >
            {saving ? "Đang lưu..." : task.savedAt ? "Đã lưu lịch sử" : "Lưu set đồ"}
          </button>
          <button
            type="button"
            onClick={() => void downloadResult()}
            disabled={downloading}
            className="min-h-10 rounded-full border border-[var(--app-hairline)] px-4 text-xs font-medium text-[var(--app-fg)] disabled:opacity-50"
          >
            {downloading ? "Đang xuất ảnh..." : "Tải ảnh chất lượng cao"}
          </button>
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    </section>
  );
}
