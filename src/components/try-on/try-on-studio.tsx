"use client";

import Image from "next/image";
import { type ChangeEvent, type DragEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { WardrobeItem } from "@/lib/wardrobe-types";
import { categoryLabels } from "@/lib/wardrobe-types";
import type { TryOnGarment, TryOnSlot, TryOnStrategy } from "@/services/tryOn/types";
import ResultViewport from "@/components/try-on/result-viewport";

type PersonImage = {
  id: string;
  name: string;
  imageUrl: string;
  width: number;
  height: number;
  aspectRatio: number;
  createdAt?: string;
};
type TaskStatus = "queued" | "processing" | "completed" | "failed";
type TryOnTask = {
  id: string;
  status: TaskStatus;
  provider: string;
  strategy: TryOnStrategy;
  modelVersion: string;
  progressPercent: number;
  currentStepLabel: string | null;
  personImageUrl: string;
  personWidth: number;
  personHeight: number;
  resultImageUrl: string | null;
  renderMode: "2d" | "3d";
  model3dUrl: string | null;
  errorMessage: string | null;
  savedAt: string | null;
};
type HistoryEntry = TryOnTask & { garments: TryOnGarment[] };
type TryOnSelection = Partial<Record<TryOnSlot, WardrobeItem>>;

const personPhotoMaxBytes = 15 * 1024 * 1024;
const maxTaskPollRetries = 5;
const slotOrder: Record<TryOnSlot, number> = {
  bottom: 10,
  top: 20,
  full_body: 20,
  outerwear: 30,
  hat: 40,
  bag: 50,
  shoes: 60,
};
const slotOrderList: TryOnSlot[] = ["top", "bottom", "outerwear", "full_body", "hat", "bag", "shoes"];
const slotFilters: Array<{ value: "all" | TryOnSlot; label: string }> = [
  { value: "all", label: "Tất cả" },
  { value: "top", label: "Áo" },
  { value: "bottom", label: "Quần" },
  { value: "hat", label: "Mũ" },
  { value: "bag", label: "Túi" },
  { value: "shoes", label: "Giày" },
  { value: "outerwear", label: "Áo khoác" },
  { value: "full_body", label: "Đầm / set" },
];
const primaryDockSlots: TryOnSlot[] = ["top", "bottom", "hat", "bag", "shoes"];
const shortSlotLabels: Record<TryOnSlot, string> = {
  top: "TOP",
  bottom: "BOTTOM",
  outerwear: "OUTERWEAR",
  full_body: "FULL BODY",
  hat: "HAT",
  bag: "BAG",
  shoes: "SHOES",
};
const errorMessage = (body: { error?: string; details?: string[] }) =>
  body.details?.join(" ") || body.error || "Đã xảy ra lỗi. Vui lòng thử lại.";

async function responseJson<T>(response: Response) {
  const body = await response.json() as T & { error?: string; details?: string[] };
  if (!response.ok) throw new Error(errorMessage(body));
  return body;
}

async function inspectPersonPhoto(file: File) {
  if (file.size === 0 || file.size > personPhotoMaxBytes) {
    throw new Error("Ảnh cần có dung lượng từ 1 byte đến 15 MB.");
  }
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new Error("Chọn ảnh JPEG, PNG hoặc WebP.");
  }

  const bitmap = await createImageBitmap(file);
  try {
    const aspectRatio = bitmap.width / bitmap.height;
    if (bitmap.width < 400 || bitmap.height < 400 || bitmap.width > 8000 || bitmap.height > 8000) {
      throw new Error("Ảnh cần có mỗi chiều từ 400 đến 8000 pixel.");
    }
    if (aspectRatio < 0.26 || aspectRatio > 2.2) {
      throw new Error("Tỷ lệ ảnh cần nằm trong khoảng 0.26:1 đến 2.2:1.");
    }

    const warnings: string[] = [];
    if (bitmap.width < 900 || bitmap.height < 900) {
      warnings.push("Ảnh có độ phân giải thấp; kết quả có thể thiếu chi tiết.");
    }
    if (aspectRatio > 1.15) {
      warnings.push("Ảnh ngang hoặc cắt sát có thể thiếu toàn thân; hãy chọn ảnh thấy rõ phần cơ thể muốn thử.");
    }

    const canvas = document.createElement("canvas");
    canvas.width = 96;
    canvas.height = 96;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (context) {
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      const gray = new Float32Array(canvas.width * canvas.height);
      for (let pixel = 0; pixel < gray.length; pixel += 1) {
        const offset = pixel * 4;
        gray[pixel] = data[offset] * 0.299 + data[offset + 1] * 0.587 + data[offset + 2] * 0.114;
      }
      let laplacianTotal = 0;
      let laplacianSquaredTotal = 0;
      let sampleCount = 0;
      for (let y = 1; y < canvas.height - 1; y += 1) {
        for (let x = 1; x < canvas.width - 1; x += 1) {
          const index = y * canvas.width + x;
          const laplacian =
            4 * gray[index] -
            gray[index - 1] -
            gray[index + 1] -
            gray[index - canvas.width] -
            gray[index + canvas.width];
          laplacianTotal += laplacian;
          laplacianSquaredTotal += laplacian * laplacian;
          sampleCount += 1;
        }
      }
      const mean = laplacianTotal / sampleCount;
      const variance = laplacianSquaredTotal / sampleCount - mean * mean;
      if (variance < 22) warnings.push("Ảnh có thể bị mờ; hãy dùng ảnh rõ nét, đủ sáng.");
    }
    return { width: bitmap.width, height: bitmap.height, aspectRatio, warnings };
  } finally {
    bitmap.close();
  }
}

function toTryOnGarment(item: WardrobeItem): TryOnGarment {
  return {
    id: item.id,
    name: item.name,
    imageUrl: item.imageUrl,
    category: item.category as TryOnSlot,
    model3dUrl: item.model3dUrl ?? null,
    layerOrder: slotOrder[item.category as TryOnSlot],
  };
}

export default function TryOnStudio() {
  const [personImages, setPersonImages] = useState<PersonImage[]>([]);
  const [selectedPerson, setSelectedPerson] = useState<PersonImage | null>(null);
  const [wardrobe, setWardrobe] = useState<WardrobeItem[]>([]);
  const [selection, setSelection] = useState<TryOnSelection>({});
  const [activeSlot, setActiveSlot] = useState<"all" | TryOnSlot>("all");
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [task, setTask] = useState<TryOnTask | null>(null);
  const [taskGarments, setTaskGarments] = useState<TryOnGarment[]>([]);
  const [taskId, setTaskId] = useState("");
  const [pollRetryNonce, setPollRetryNonce] = useState(0);
  const [photoName, setPhotoName] = useState("");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState("");
  const [photoWarnings, setPhotoWarnings] = useState<string[]>([]);
  const [photoError, setPhotoError] = useState("");
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [loadingData, setLoadingData] = useState(true);
  const [loadingError, setLoadingError] = useState("");
  const [startingTask, setStartingTask] = useState(false);
  const [pollConnectionLost, setPollConnectionLost] = useState(false);
  const [taskError, setTaskError] = useState("");
  const [savedMessage, setSavedMessage] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const submissionLockRef = useRef(false);

  const selectedGarments = useMemo(
    () => Object.values(selection).filter((item): item is WardrobeItem => Boolean(item))
      .sort((left, right) => slotOrder[left.category as TryOnSlot] - slotOrder[right.category as TryOnSlot]),
    [selection],
  );
  const visibleGarments = useMemo(
    () => activeSlot === "all"
      ? wardrobe
      : wardrobe.filter((item) => item.category === activeSlot),
    [activeSlot, wardrobe],
  );
  const taskInProgress = task?.status === "queued" || task?.status === "processing";
  const historyLocked = startingTask || taskInProgress;

  const loadStudioData = useCallback(async (signal?: AbortSignal) => {
    const [peopleResponse, wardrobeResponse, historyResponse] = await Promise.all([
      fetch("/api/person-images", { cache: "no-store", signal }),
      fetch("/api/wardrobe", { cache: "no-store", signal }),
      fetch("/api/try-on/history", { cache: "no-store", signal }),
    ]);
    const [peopleBody, wardrobeBody, historyBody] = await Promise.all([
      responseJson<{ images: PersonImage[] }>(peopleResponse),
      responseJson<{ items: WardrobeItem[] }>(wardrobeResponse),
      responseJson<{ history: HistoryEntry[] }>(historyResponse),
    ]);
    setPersonImages(peopleBody.images);
    setWardrobe(wardrobeBody.items.filter((item) =>
      slotOrderList.includes(item.category as TryOnSlot),
    ));
    setHistory(historyBody.history);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve()
      .then(() => loadStudioData(controller.signal))
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          setLoadingError(error instanceof Error ? error.message : "Không thể tải Try-On Studio.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingData(false);
      });
    return () => controller.abort();
  }, [loadStudioData]);

  useEffect(() => {
    if (!taskId) return;
    let active = true;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let retryCount = 0;
    const poll = async () => {
      try {
        const response = await fetch(`/api/try-on/tasks/${taskId}`, { cache: "no-store" });
        const body = await responseJson<{ task: TryOnTask; garments: TryOnGarment[] }>(response);
        if (!active) return;
        retryCount = 0;
        setPollConnectionLost(false);
        setTask(body.task);
        setTaskGarments(body.garments);
        if (body.task.status === "completed") {
          submissionLockRef.current = false;
          setSavedMessage("");
          return;
        }
        if (body.task.status === "failed") {
          submissionLockRef.current = false;
          setTaskError(body.task.errorMessage ?? "Tác vụ thử đồ thất bại.");
          return;
        }
        timeout = setTimeout(() => void poll(), 900);
      } catch (error) {
        if (!active) return;
        retryCount += 1;
        if (retryCount <= maxTaskPollRetries) {
          timeout = setTimeout(() => void poll(), 1000 * 2 ** (retryCount - 1));
          return;
        }
        setPollConnectionLost(true);
        setTaskError(error instanceof Error ? error.message : "Không thể cập nhật tiến trình.");
      }
    };
    void poll();
    return () => {
      active = false;
      if (timeout) clearTimeout(timeout);
    };
  }, [pollRetryNonce, taskId]);

  useEffect(
    () => () => {
      if (photoPreview) URL.revokeObjectURL(photoPreview);
    },
    [photoPreview],
  );

  const handlePhotoFile = async (file: File | null) => {
    setPhotoError("");
    setPhotoWarnings([]);
    if (!file) return;
    try {
      const inspection = await inspectPersonPhoto(file);
      if (photoPreview) URL.revokeObjectURL(photoPreview);
      setPhotoPreview(URL.createObjectURL(file));
      setPhotoFile(file);
      setPhotoName(file.name.replace(/\.[^.]+$/, "").slice(0, 120));
      setPhotoWarnings([
        ...inspection.warnings,
        "Kiểm tra ảnh để bảo đảm người mẫu không bị cắt khỏi khung hình.",
      ]);
    } catch (error) {
      setPhotoFile(null);
      setPhotoPreview("");
      setPhotoError(error instanceof Error ? error.message : "Ảnh không hợp lệ.");
    }
  };

  const handlePhotoChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    event.target.value = "";
    await handlePhotoFile(file);
  };

  const handlePhotoDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const file = event.dataTransfer.files[0] ?? null;
    void handlePhotoFile(file);
  };

  const uploadPersonPhoto = async () => {
    if (!photoFile) return;
    setUploadingPhoto(true);
    setPhotoError("");
    try {
      const formData = new FormData();
      formData.set("name", photoName.trim() || "Ảnh người mẫu");
      formData.set("image", photoFile);
      const response = await fetch("/api/person-images", { method: "POST", body: formData });
      const body = await responseJson<{ image: PersonImage }>(response);
      setPersonImages((current) => [body.image, ...current]);
      setSelectedPerson(body.image);
      setPhotoFile(null);
      setPhotoWarnings([]);
      setPhotoName("");
      if (photoPreview) URL.revokeObjectURL(photoPreview);
      setPhotoPreview("");
    } catch (error) {
      setPhotoError(error instanceof Error ? error.message : "Không thể lưu ảnh người mẫu.");
    } finally {
      setUploadingPhoto(false);
    }
  };

  const toggleGarment = (item: WardrobeItem) => {
    const slot = item.category as TryOnSlot;
    setSelection((current) => {
      const next = { ...current };
      if (next[slot]?.id === item.id) {
        delete next[slot];
        return next;
      }
      next[slot] = item;
      if (slot === "full_body") {
        delete next.top;
        delete next.bottom;
      } else if (slot === "top" || slot === "bottom") {
        delete next.full_body;
      }
      return next;
    });
    setTaskError("");
  };

  const startTryOn = async () => {
    if (
      submissionLockRef.current ||
      taskInProgress ||
      !selectedPerson ||
      selectedGarments.length === 0
    ) {
      return;
    }
    submissionLockRef.current = true;
    const person = selectedPerson;
    const garments = selectedGarments.map(toTryOnGarment);
    const optimisticTask: TryOnTask = {
      id: "submitting",
      status: "queued",
      provider: "AI",
      strategy: "SEQUENTIAL_CHAIN",
      modelVersion: "pending",
      progressPercent: 0,
      currentStepLabel: "Đang gửi tác vụ thử đồ...",
      personImageUrl: person.imageUrl,
      personWidth: person.width,
      personHeight: person.height,
      resultImageUrl: null,
      renderMode: "2d",
      model3dUrl: null,
      errorMessage: null,
      savedAt: null,
    };
    setStartingTask(true);
    setTaskError("");
    setSavedMessage("");
    setPollConnectionLost(false);
    setTask(optimisticTask);
    setTaskId("");
    setTaskGarments(garments);
    let acceptedTask = false;
    try {
      const response = await fetch("/api/try-on", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          personImageId: person.id,
          garmentIds: selectedGarments.map((item) => item.id),
        }),
      });
      const body = await responseJson<{ taskId: string }>(response);
      acceptedTask = true;
      setTask({ ...optimisticTask, id: body.taskId, currentStepLabel: "Đang chờ xử lý..." });
      setTaskId(body.taskId);
    } catch (error) {
      setTask(null);
      setTaskId("");
      setTaskError(error instanceof Error ? error.message : "Không thể bắt đầu thử đồ.");
    } finally {
      if (!acceptedTask) submissionLockRef.current = false;
      setStartingTask(false);
    }
  };

  const saveCurrentTask = async () => {
    if (!task) throw new Error("Chưa có tác vụ thử đồ để lưu.");
    const response = await fetch(`/api/try-on/tasks/${task.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ saved: true }),
    });
    const body = await responseJson<{ success: boolean; savedAt: string }>(response);
    const savedTask = { ...task, savedAt: body.savedAt, garments: taskGarments };
    setTask(savedTask);
    setHistory((current) => [
      savedTask,
      ...current.filter((entry) => entry.id !== savedTask.id),
    ].slice(0, 30));
    setSavedMessage("Đã lưu set đồ và ảnh thử vào lịch sử.");
  };

  const openHistory = (entry: HistoryEntry) => {
    if (submissionLockRef.current || taskInProgress) return;
    submissionLockRef.current = entry.status === "queued" || entry.status === "processing";
    setTask(entry);
    setTaskGarments(entry.garments);
    setTaskId(entry.id);
    setSavedMessage("");
    setTaskError("");
    setPollConnectionLost(false);
  };

  const retryTaskPolling = () => {
    setPollConnectionLost(false);
    setTaskError("");
    setPollRetryNonce((current) => current + 1);
  };

  const activeTaskGarments = task ? taskGarments : [];

  return (
    <div className="tryon-shell">
      {loadingError && <p role="alert" className="border-b border-red-300 px-5 py-2 text-sm text-red-800">{loadingError}</p>}
      {loadingData ? (
        <p className="px-6 py-12 text-sm text-[var(--app-muted)]">Đang tải ảnh mẫu và trang phục...</p>
      ) : (
        <div className="tryon-workspace">
          <aside aria-labelledby="outfit-builder-title" className="tryon-wardrobe-panel studio-scroll">
            <div className="mb-5 flex items-end justify-between gap-3">
              <div>
                <p className="studio-mono text-[var(--app-muted)]">Wardrobe / 01</p>
                <h2 id="outfit-builder-title" className="mt-1 text-xl font-semibold tracking-[-0.03em] text-[var(--app-fg)]">
                  Chọn trang phục
                </h2>
              </div>
              <span className="studio-mono text-[var(--app-muted)]">{wardrobe.length} món</span>
            </div>

            <div className="studio-scroll -mx-1 flex gap-1 overflow-x-auto px-1 pb-3">
              {slotFilters.map((filter) => {
                const count = filter.value === "all"
                  ? wardrobe.length
                  : wardrobe.filter((item) => item.category === filter.value).length;
                const active = activeSlot === filter.value;
                return (
                  <button
                    key={filter.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setActiveSlot(filter.value)}
                    className={`shrink-0 rounded-full border px-3 py-2 text-[11px] ${
                      active
                        ? "border-[var(--app-active-border)] bg-[var(--app-cta-bg)] text-[var(--app-cta-fg)]"
                        : "border-[var(--app-hairline)] text-[var(--app-muted)]"
                    }`}
                  >
                    {filter.label} <span className="ml-1 opacity-70">{count}</span>
                  </button>
                );
              })}
            </div>

            {visibleGarments.length === 0 ? (
              <div className="mt-6 border-t border-[var(--app-hairline)] py-8">
                <p className="text-sm text-[var(--app-fg)]">Chưa có món trong danh mục này.</p>
                <p className="mt-1 text-xs leading-5 text-[var(--app-muted)]">Thêm trang phục từ Tủ đồ để bắt đầu tạo set.</p>
              </div>
            ) : (
              <ul className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">
                {visibleGarments.map((item) => {
                  const slot = item.category as TryOnSlot;
                  const selected = selection[slot]?.id === item.id;
                  return (
                    <li key={item.id} className="min-w-0">
                      <button
                        type="button"
                        onClick={() => toggleGarment(item)}
                        aria-pressed={selected}
                        className="studio-product-card group relative block w-full overflow-hidden rounded-xl p-2 text-left"
                      >
                        <span className="relative flex aspect-[3/4] items-center justify-center overflow-hidden rounded-lg bg-[var(--app-card)]">
                          <Image
                            src={item.imageUrl}
                            alt={item.name}
                            width={240}
                            height={320}
                            unoptimized
                            loading="lazy"
                            className="studio-product-image h-full w-full p-2 object-contain"
                          />
                          <span className="studio-mono absolute bottom-2 left-2 rounded-full bg-[var(--app-panel)]/90 px-2 py-1 text-[8px] text-[var(--app-muted)]">
                            {shortSlotLabels[slot]}
                          </span>
                          {selected && (
                            <span className="absolute right-2 top-2 grid size-6 place-items-center rounded-full bg-[var(--app-cta-bg)] text-[var(--app-cta-fg)]" aria-label="Đã chọn">
                              <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="size-3.5">
                                <path d="m3.5 8 3 3 6-6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                              </svg>
                            </span>
                          )}
                        </span>
                        <span className="mt-2 block truncate text-[11px] font-medium text-[var(--app-fg)]">{item.name}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </aside>

          <section aria-label="Try-On Studio" className="tryon-stage-column studio-scroll">
            <div
              className={`tryon-person-source ${selectedPerson || photoPreview ? "mb-3" : "mb-3 min-h-[112px] border-dashed"}`}
              onDragOver={(event) => event.preventDefault()}
              onDrop={handlePhotoDrop}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => void handlePhotoChange(event)}
                className="sr-only"
              />
              {photoPreview && photoFile ? (
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <Image src={photoPreview} alt="Xem trước ảnh người mẫu mới" width={56} height={72} unoptimized className="h-[72px] w-14 rounded-md bg-[var(--app-card)] object-contain" />
                  <div className="min-w-0 flex-1">
                    <p className="studio-mono text-[var(--app-muted)]">Ảnh mới · kiểm tra</p>
                    <label className="mt-1 block">
                      <span className="sr-only">Tên ảnh</span>
                      <input
                        value={photoName}
                        maxLength={120}
                        onChange={(event) => setPhotoName(event.target.value)}
                        className="w-full border-b border-[var(--app-hairline)] bg-transparent py-1 text-sm text-[var(--app-fg)] outline-none"
                      />
                    </label>
                    <p className="mt-1 line-clamp-2 text-[11px] leading-4 text-[var(--app-muted)]">
                      {photoWarnings.join(" ") || "Kiểm tra ảnh trước khi lưu vào thư viện."}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col gap-2">
                    <button type="button" onClick={() => void uploadPersonPhoto()} disabled={uploadingPhoto} className="rounded-full bg-[var(--app-cta-bg)] px-3 py-2 text-[11px] font-medium text-[var(--app-cta-fg)] disabled:opacity-50">
                      {uploadingPhoto ? "Đang lưu..." : "Lưu ảnh"}
                    </button>
                    <button type="button" onClick={() => fileInputRef.current?.click()} className="text-[11px] text-[var(--app-muted)]">
                      Chọn ảnh khác
                    </button>
                  </div>
                </div>
              ) : selectedPerson ? (
                <>
                  <Image src={selectedPerson.imageUrl} alt={selectedPerson.name} width={48} height={64} unoptimized className="h-16 w-12 rounded-md bg-[var(--app-card)] object-contain" />
                  <div className="min-w-0 flex-1">
                    <p className="studio-mono text-[var(--app-muted)]">Ảnh người mẫu</p>
                    <p className="mt-1 truncate text-sm font-medium text-[var(--app-fg)]">{selectedPerson.name}</p>
                  </div>
                  <button type="button" onClick={() => fileInputRef.current?.click()} className="shrink-0 rounded-full border border-[var(--app-hairline)] px-3 py-2 text-[11px] text-[var(--app-fg)]">
                    Tải ảnh
                  </button>
                  <button type="button" onClick={() => setSelectedPerson(null)} className="shrink-0 px-2 py-2 text-[11px] text-[var(--app-muted)]">
                    Bỏ chọn
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => fileInputRef.current?.click()} className="grid min-h-[96px] w-full place-items-center text-center">
                  <span>
                    <span className="studio-mono block text-[var(--app-muted)]">Person image · 01</span>
                    <span className="mt-2 block text-sm font-medium text-[var(--app-fg)]">Thả ảnh vào đây hoặc chọn ảnh người mẫu</span>
                    <span className="mt-1 block text-[11px] text-[var(--app-muted)]">JPEG, PNG hoặc WebP · tối đa 15 MB · nên dùng ảnh rõ toàn thân</span>
                  </span>
                </button>
              )}
              {photoError && <p role="alert" className="mt-2 w-full text-xs text-red-700">{photoError}</p>}
              {personImages.length > 0 && (
                <ul className="studio-scroll flex max-w-[42vw] gap-2 overflow-x-auto py-1 sm:max-w-[50vw] lg:max-w-[34vw]">
                  {personImages.map((person) => (
                    <li key={person.id} className="w-12 shrink-0">
                      <button
                        type="button"
                        onClick={() => setSelectedPerson(person)}
                        aria-pressed={selectedPerson?.id === person.id}
                        title={person.name}
                        className={`block w-full overflow-hidden rounded-md border ${
                          selectedPerson?.id === person.id ? "border-[var(--app-active-border)]" : "border-[var(--app-hairline)]"
                        }`}
                      >
                        <Image src={person.imageUrl} alt={person.name} width={48} height={64} unoptimized className="aspect-[3/4] w-full bg-[var(--app-card)] object-cover" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {selection.shoes && (
              <p className="mb-3 text-[11px] text-[var(--app-muted)]">
                Mẹo: Dùng ảnh chụp toàn thân thấy rõ chân để AI ghép giày chuẩn nhất
              </p>
            )}

            <ResultViewport
              task={task}
              garments={activeTaskGarments}
              selectedPerson={selectedPerson}
              onSave={saveCurrentTask}
            />

            <div className="studio-dock sticky bottom-0 z-10 -mx-4 mt-4 rounded-t-2xl p-3 sm:-mx-6 sm:px-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="grid min-w-0 flex-1 grid-cols-5 gap-1">
                  {primaryDockSlots.map((slot) => {
                    const item = selection[slot];
                    return (
                      <div key={slot} className="studio-dock-slot relative flex min-w-0 flex-col items-center justify-center rounded-lg border border-[var(--app-hairline)] px-1 py-2">
                        {item ? (
                          <>
                            <Image src={item.imageUrl} alt={item.name} width={44} height={44} unoptimized className="size-8 object-contain" />
                            <span className="studio-mono mt-1 max-w-full truncate text-[7px] text-[var(--app-fg)]">{shortSlotLabels[slot]}</span>
                            <button
                              type="button"
                              aria-label={`Bỏ chọn ${categoryLabels[slot]}`}
                              onClick={() => toggleGarment(item)}
                              className="absolute right-0.5 top-0.5 grid size-5 place-items-center rounded-full bg-[var(--app-card)] text-xs text-[var(--app-fg)]"
                            >
                              ×
                            </button>
                          </>
                        ) : (
                          <>
                            <span aria-hidden="true" className="grid size-8 place-items-center text-lg text-[var(--app-muted)]">＋</span>
                            <span className="studio-mono mt-1 max-w-full truncate text-[7px] text-[var(--app-muted)]">{shortSlotLabels[slot]}</span>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => void startTryOn()}
                  disabled={!selectedPerson || selectedGarments.length === 0 || startingTask || taskInProgress}
                  className="min-h-12 rounded-full bg-[var(--app-cta-bg)] px-6 text-sm font-semibold text-[var(--app-cta-fg)] transition-[transform,opacity] duration-300 hover:scale-[1.015] disabled:cursor-not-allowed disabled:opacity-45 sm:min-w-48"
                >
                  {startingTask ? "Đang gửi..." : `Mặc thử (${selectedGarments.length} món)`}
                </button>
              </div>

              {selectedGarments.some((item) => item.category === "outerwear" || item.category === "full_body") && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {selectedGarments.filter((item) => item.category === "outerwear" || item.category === "full_body").map((item) => (
                    <button key={item.id} type="button" onClick={() => toggleGarment(item)} className="inline-flex items-center gap-2 rounded-full border border-[var(--app-hairline)] px-2.5 py-1 text-[10px] text-[var(--app-fg)]">
                      <span className="studio-mono">{shortSlotLabels[item.category as TryOnSlot]}</span>
                      <span className="max-w-28 truncate">{item.name}</span>
                      <span aria-hidden="true">×</span>
                    </button>
                  ))}
                </div>
              )}
              {taskError && <p role="alert" className="mt-2 text-xs text-red-700">{taskError}</p>}
              {pollConnectionLost && taskId && (
                <button
                  type="button"
                  onClick={retryTaskPolling}
                  className="mt-2 text-xs font-medium text-[var(--app-fg)] underline underline-offset-4"
                >
                  Thử kết nối lại
                </button>
              )}
              {savedMessage && <p role="status" className="mt-2 text-xs text-[var(--app-muted)]">{savedMessage}</p>}
            </div>

            <section className="mt-7 border-t border-[var(--app-hairline)] py-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="studio-mono text-[var(--app-muted)]">Archive / Saved looks</p>
                  <h3 className="mt-1 text-sm font-semibold text-[var(--app-fg)]">Lịch sử thử đồ</h3>
                </div>
                <span className="studio-mono text-[var(--app-muted)]">{history.length}</span>
              </div>
              {historyLocked && (
                <p className="mt-2 text-xs leading-5 text-[var(--app-muted)]">
                  Tác vụ đang chạy; lịch sử tạm khóa để giữ nguyên tiến trình.
                </p>
              )}
              {history.length === 0 ? (
                <p className="mt-3 text-xs text-[var(--app-muted)]">Lưu một kết quả để xem lại tại đây.</p>
              ) : (
                <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {history.map((entry) => (
                    <li key={entry.id}>
                      <button
                        type="button"
                        onClick={() => openHistory(entry)}
                        disabled={historyLocked}
                        aria-disabled={historyLocked}
                        className="w-full text-left transition-[transform,opacity] duration-300 hover:opacity-70 disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <Image src={entry.resultImageUrl ?? entry.personImageUrl} alt="" width={300} height={360} unoptimized className="aspect-[3/4] w-full rounded-lg bg-[var(--app-card)] object-cover" />
                        <span className="mt-2 block truncate text-xs font-medium text-[var(--app-fg)]">{entry.garments.map((garment) => garment.name).join(" · ")}</span>
                        <span className="mt-1 block text-[10px] text-[var(--app-muted)]">{new Date(entry.savedAt ?? "").toLocaleDateString("vi-VN")}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </section>
        </div>
      )}
    </div>
  );
}
