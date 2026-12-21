"use client";

import Image from "next/image";
import { ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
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
const slotOrder: Record<TryOnSlot, number> = {
  bottom: 10,
  top: 20,
  full_body: 20,
  outerwear: 30,
};
const slotOrderList: TryOnSlot[] = ["top", "bottom", "outerwear", "full_body"];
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
    if (aspectRatio < 0.2 || aspectRatio > 2.2) {
      throw new Error("Tỷ lệ ảnh cần nằm trong khoảng 1:5 đến 2.2:1.");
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
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [task, setTask] = useState<TryOnTask | null>(null);
  const [taskGarments, setTaskGarments] = useState<TryOnGarment[]>([]);
  const [taskId, setTaskId] = useState("");
  const [photoName, setPhotoName] = useState("");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState("");
  const [photoWarnings, setPhotoWarnings] = useState<string[]>([]);
  const [photoError, setPhotoError] = useState("");
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [loadingData, setLoadingData] = useState(true);
  const [loadingError, setLoadingError] = useState("");
  const [startingTask, setStartingTask] = useState(false);
  const [taskError, setTaskError] = useState("");
  const [savedMessage, setSavedMessage] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const selectedGarments = useMemo(
    () => Object.values(selection).filter((item): item is WardrobeItem => Boolean(item))
      .sort((left, right) => slotOrder[left.category as TryOnSlot] - slotOrder[right.category as TryOnSlot]),
    [selection],
  );
  const garmentGroups = useMemo(
    () => slotOrderList.map((slot) => ({
      slot,
      label: categoryLabels[slot],
      items: wardrobe.filter((item) => item.category === slot),
    })),
    [wardrobe],
  );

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
    let timeout: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const response = await fetch(`/api/try-on/tasks/${taskId}`, { cache: "no-store" });
        const body = await responseJson<{ task: TryOnTask; garments: TryOnGarment[] }>(response);
        if (!active) return;
        setTask(body.task);
        setTaskGarments(body.garments);
        if (body.task.status === "completed") {
          setSavedMessage("");
          return;
        }
        if (body.task.status === "failed") {
          setTaskError(body.task.errorMessage ?? "Tác vụ thử đồ thất bại.");
          return;
        }
        timeout = setTimeout(() => void poll(), 900);
      } catch (error) {
        if (active) {
          setTaskError(error instanceof Error ? error.message : "Không thể cập nhật tiến trình.");
        }
      }
    };
    void poll();
    return () => {
      active = false;
      clearTimeout(timeout);
    };
  }, [taskId]);

  useEffect(
    () => () => {
      if (photoPreview) URL.revokeObjectURL(photoPreview);
    },
    [photoPreview],
  );

  const handlePhotoChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    event.target.value = "";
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
    if (!selectedPerson || selectedGarments.length === 0) return;
    setStartingTask(true);
    setTaskError("");
    setSavedMessage("");
    setTask(null);
    setTaskId("");
    setTaskGarments(selectedGarments.map(toTryOnGarment));
    try {
      const response = await fetch("/api/try-on", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          personImageId: selectedPerson.id,
          garmentIds: selectedGarments.map((item) => item.id),
        }),
      });
      const body = await responseJson<{ taskId: string }>(response);
      setTaskId(body.taskId);
    } catch (error) {
      setTaskError(error instanceof Error ? error.message : "Không thể bắt đầu thử đồ.");
    } finally {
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
    setTask(entry);
    setTaskGarments(entry.garments);
    setTaskId(entry.id);
    setSavedMessage("");
    setTaskError("");
  };

  const activeTaskGarments = task ? taskGarments : [];

  return (
    <div className="space-y-8">
      <section className="border-b border-stone-200 pb-7">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-stone-500">Virtual try-on · v1</p>
        <h2 className="mt-2 text-3xl font-medium tracking-tight text-stone-900">Try-On Studio</h2>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-stone-600">
          Chọn ảnh người mẫu, phối nhiều lớp trang phục và theo dõi tiến trình tạo ảnh. Ảnh và tủ đồ của bạn được phân quyền theo tài khoản.
        </p>
      </section>

      {loadingError && <p role="alert" className="text-sm text-red-800">{loadingError}</p>}
      {loadingData ? (
        <p className="py-12 text-sm text-stone-500">Đang tải ảnh mẫu và trang phục...</p>
      ) : (
        <div className="grid items-start gap-8 2xl:grid-cols-[minmax(270px,0.72fr)_minmax(320px,0.9fr)_minmax(380px,1.35fr)]">
          <section aria-labelledby="person-image-title" className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-stone-500">01 · Người mẫu</p>
            <h3 id="person-image-title" className="mt-1 text-lg font-semibold text-stone-900">Ảnh người mẫu</h3>
            {selectedPerson ? (
              <div className="mt-4">
                <div className="relative flex max-h-[420px] min-h-64 items-center justify-center bg-stone-100">
                  <Image src={selectedPerson.imageUrl} alt={selectedPerson.name} width={720} height={960} unoptimized className="max-h-[420px] w-full object-contain" />
                </div>
                <div className="mt-3 flex items-center justify-between gap-3">
                  <p className="truncate text-sm font-medium text-stone-800">{selectedPerson.name}</p>
                  <div className="flex shrink-0 gap-3">
                    <button type="button" onClick={() => fileInputRef.current?.click()} className="text-xs text-stone-600 underline underline-offset-2">
                      Tải ảnh mới
                    </button>
                    <button type="button" onClick={() => setSelectedPerson(null)} className="text-xs text-stone-600 underline underline-offset-2">
                      Bỏ chọn
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-4 grid min-h-48 w-full place-items-center border border-dashed border-stone-300 bg-stone-100 px-5 text-center hover:bg-stone-200/60"
              >
                <span>
                  <span className="block text-sm font-medium text-stone-800">Tải ảnh người mẫu</span>
                  <span className="mt-1 block text-xs text-stone-500">JPEG, PNG hoặc WebP · tối đa 15 MB</span>
                </span>
              </button>
            )}

            <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => void handlePhotoChange(event)} className="sr-only" />
            {photoPreview && photoFile && (
              <div className="mt-4 space-y-3">
                <div className="flex max-h-52 justify-center bg-stone-100 p-3">
                  <Image src={photoPreview} alt="Xem trước ảnh người mẫu mới" width={320} height={420} unoptimized className="max-h-44 w-full object-contain" />
                </div>
                <label className="block text-xs font-medium text-stone-700">
                  Tên ảnh
                  <input value={photoName} maxLength={120} onChange={(event) => setPhotoName(event.target.value)} className="mt-1.5 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm" />
                </label>
                {photoWarnings.map((warning) => (
                  <p key={warning} className="text-xs leading-5 text-amber-900">{warning}</p>
                ))}
                <div className="flex gap-2">
                  <button type="button" onClick={() => void uploadPersonPhoto()} disabled={uploadingPhoto} className="rounded-full bg-stone-900 px-4 py-2 text-xs font-medium text-white hover:bg-stone-700 disabled:opacity-50">
                    {uploadingPhoto ? "Đang lưu..." : "Lưu ảnh vào thư viện"}
                  </button>
                  <button type="button" onClick={() => fileInputRef.current?.click()} className="rounded-full border border-stone-300 px-4 py-2 text-xs text-stone-700">
                    Chọn ảnh khác
                  </button>
                </div>
              </div>
            )}
            {photoError && <p role="alert" className="mt-3 text-sm text-red-800">{photoError}</p>}

            <div className="mt-7 border-t border-stone-200 pt-5">
              <h4 className="text-sm font-semibold text-stone-800">Thư viện ảnh đã lưu</h4>
              {personImages.length === 0 ? (
                <p className="mt-2 text-xs leading-5 text-stone-500">Ảnh bạn tải lên sẽ xuất hiện tại đây để dùng lại.</p>
              ) : (
                <ul className="mt-3 grid grid-cols-3 gap-2">
                  {personImages.map((person) => (
                    <li key={person.id}>
                      <button type="button" onClick={() => setSelectedPerson(person)} aria-pressed={selectedPerson?.id === person.id} className={`w-full text-left ${selectedPerson?.id === person.id ? "outline outline-2 outline-stone-800 outline-offset-2" : "hover:opacity-80"}`}>
                        <Image src={person.imageUrl} alt={person.name} width={180} height={220} unoptimized className="aspect-[4/5] w-full bg-stone-100 object-cover" />
                        <span className="mt-1 block truncate text-[11px] text-stone-600">{person.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <p className="mt-4 text-xs leading-5 text-stone-500">
              Ảnh phù hợp có ánh sáng đều, người mẫu đứng rõ trong khung và không bị che khuất. Cảnh báo độ mờ/tỷ lệ chỉ mang tính tham khảo.
            </p>
          </section>

          <section aria-labelledby="outfit-builder-title" className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-stone-500">02 · Outfit Builder</p>
            <h3 id="outfit-builder-title" className="mt-1 text-lg font-semibold text-stone-900">Chọn set đồ</h3>
            <p className="mt-1 text-xs leading-5 text-stone-500">
              Mỗi slot chọn một món; áo khoác được ghép sau lớp trong. Đầm/set nguyên bộ thay áo và quần.
            </p>

            <div className="mt-5 space-y-6">
              {garmentGroups.map((group) => (
                <div key={group.slot}>
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <h4 className="text-sm font-medium text-stone-800">{group.label}</h4>
                    <span className="text-[11px] text-stone-500">{group.items.length} món</span>
                  </div>
                  {group.items.length === 0 ? (
                    <p className="border-y border-stone-200 py-3 text-xs text-stone-500">Chưa có món trong slot này.</p>
                  ) : (
                    <ul className="grid grid-cols-3 gap-2">
                      {group.items.map((item) => {
                        const selected = selection[group.slot]?.id === item.id;
                        return (
                          <li key={item.id}>
                            <button type="button" onClick={() => toggleGarment(item)} aria-pressed={selected} className={`w-full text-left ${selected ? "outline outline-2 outline-stone-800 outline-offset-2" : "hover:opacity-80"}`}>
                              <span className="flex aspect-[4/5] items-center justify-center bg-[#eeebe6] p-2">
                                <Image src={item.imageUrl} alt={item.name} width={180} height={220} unoptimized className="h-full w-full object-contain" />
                              </span>
                              <span className="mt-1 block truncate text-[11px] text-stone-700">{item.name}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              ))}
            </div>

            <div className="mt-6 border-t border-stone-200 pt-5">
              <h4 className="text-sm font-semibold text-stone-900">Set đồ đang chọn</h4>
              {selectedGarments.length === 0 ? (
                <p className="mt-2 text-xs text-stone-500">Chọn món ở các slot để tạo set nhiều lớp.</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {selectedGarments.map((item) => (
                    <li key={item.id} className="flex items-center justify-between gap-3 text-xs">
                      <span className="truncate text-stone-700">{categoryLabels[item.category]} · {item.name}</span>
                      <button type="button" onClick={() => toggleGarment(item)} className="shrink-0 text-stone-500 underline underline-offset-2">Bỏ</button>
                    </li>
                  ))}
                </ul>
              )}
              <button
                type="button"
                onClick={() => void startTryOn()}
                disabled={!selectedPerson || selectedGarments.length === 0 || startingTask || task?.status === "queued" || task?.status === "processing"}
                className="mt-5 w-full rounded-full bg-stone-900 px-5 py-3 text-sm font-medium text-white hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {startingTask ? "Đang gửi tác vụ..." : "Thử bộ trang phục này"}
              </button>
              {taskError && <p role="alert" className="mt-3 text-sm text-red-800">{taskError}</p>}
              {savedMessage && <p role="status" className="mt-3 text-sm text-stone-700">{savedMessage}</p>}
            </div>
          </section>

          <div className="min-w-0 space-y-7">
            <ResultViewport
              task={task}
              garments={activeTaskGarments}
              onSave={saveCurrentTask}
            />
            {task && (task.status === "queued" || task.status === "processing") && (
              <section aria-label="Tiến trình xử lý" className="border-t border-stone-200 pt-5">
                <div className="flex items-center justify-between gap-3">
                  <p aria-live="polite" className="text-sm font-medium text-stone-800">
                    {task.currentStepLabel ?? "Đang chờ worker..."}
                  </p>
                  <span className="shrink-0 text-xs tabular-nums text-stone-600">{task.progressPercent}%</span>
                </div>
                <div className="mt-3 h-1.5 bg-stone-200">
                  <div className="h-full bg-stone-800 transition-[width] duration-300" style={{ width: `${task.progressPercent}%` }} />
                </div>
                <p className="mt-2 text-[11px] text-stone-500">
                  {task.strategy === "SEQUENTIAL_CHAIN" ? "Ghép từng lớp theo thứ tự mặc" : "Gửi toàn bộ set trong một lượt"}
                </p>
              </section>
            )}

            <section className="border-t border-stone-200 pt-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-stone-500">Lịch sử đã lưu</p>
                  <h3 className="mt-1 text-sm font-semibold text-stone-900">Set đồ thử gần đây</h3>
                </div>
                <span className="text-xs text-stone-500">{history.length}</span>
              </div>
              {history.length === 0 ? (
                <p className="mt-3 text-xs text-stone-500">Lưu một kết quả để xem lại ở đây.</p>
              ) : (
                <ul className="mt-3 grid grid-cols-2 gap-3">
                  {history.map((entry) => (
                    <li key={entry.id}>
                      <button type="button" onClick={() => openHistory(entry)} className="w-full border-b border-stone-200 pb-3 text-left hover:opacity-80">
                        <Image src={entry.personImageUrl} alt="" width={300} height={360} unoptimized className="aspect-[4/5] w-full bg-stone-100 object-cover" />
                        <span className="mt-2 block truncate text-xs font-medium text-stone-800">{entry.garments.map((garment) => garment.name).join(" · ")}</span>
                        <span className="mt-1 block text-[11px] text-stone-500">{new Date(entry.savedAt ?? "").toLocaleDateString("vi-VN")}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
