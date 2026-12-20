"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  NormalizedLandmark,
  PoseLandmarker,
  PoseLandmarkerResult,
} from "@mediapipe/tasks-vision";
import type { WardrobeItem } from "@/lib/wardrobe-types";

const wasmPath = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm";
const poseModelPath =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
const shirtImageIndexes = {
  leftShoulder: 11,
  rightShoulder: 12,
  leftHip: 23,
  rightHip: 24,
} as const;
const minimumVisibility = 0.4;
const maxCanvasWidth = 1280;

function visible(landmark: NormalizedLandmark | undefined): landmark is NormalizedLandmark {
  return Boolean(landmark && landmark.visibility >= minimumVisibility);
}

function drawGarment(
  context: CanvasRenderingContext2D,
  garmentImage: HTMLImageElement,
  landmarks: NormalizedLandmark[],
  width: number,
  height: number,
  scale: number,
) {
  const leftShoulder = landmarks[shirtImageIndexes.leftShoulder];
  const rightShoulder = landmarks[shirtImageIndexes.rightShoulder];
  const leftHip = landmarks[shirtImageIndexes.leftHip];
  const rightHip = landmarks[shirtImageIndexes.rightHip];
  if (
    !visible(leftShoulder) ||
    !visible(rightShoulder) ||
    !visible(leftHip) ||
    !visible(rightHip)
  ) {
    return false;
  }

  const leftShoulderX = leftShoulder.x * width;
  const leftShoulderY = leftShoulder.y * height;
  const rightShoulderX = rightShoulder.x * width;
  const rightShoulderY = rightShoulder.y * height;
  const centerX = (leftShoulderX + rightShoulderX) / 2;
  const centerY = (leftShoulderY + rightShoulderY) / 2;
  const hipCenterY = ((leftHip.y + rightHip.y) / 2) * height;
  const shoulderWidth = Math.hypot(
    rightShoulderX - leftShoulderX,
    rightShoulderY - leftShoulderY,
  );
  const torsoLength = Math.max(hipCenterY - centerY, shoulderWidth * 0.8);
  const aspectRatio = garmentImage.naturalWidth / garmentImage.naturalHeight;
  const garmentHeight = torsoLength * 1.28 * scale;
  const garmentWidth = Math.min(
    garmentHeight * aspectRatio,
    shoulderWidth * 2.2 * scale,
  );
  const fittedHeight = garmentWidth / aspectRatio;
  const garmentCenterY = centerY + torsoLength * 0.54;
  const imageLeftShoulder = leftShoulderX < rightShoulderX
    ? { x: leftShoulderX, y: leftShoulderY }
    : { x: rightShoulderX, y: rightShoulderY };
  const imageRightShoulder = leftShoulderX < rightShoulderX
    ? { x: rightShoulderX, y: rightShoulderY }
    : { x: leftShoulderX, y: leftShoulderY };
  const rotation = Math.atan2(
    imageRightShoulder.y - imageLeftShoulder.y,
    imageRightShoulder.x - imageLeftShoulder.x,
  );

  context.save();
  context.translate(centerX, garmentCenterY);
  context.rotate(rotation);
  context.globalAlpha = 0.92;
  context.drawImage(
    garmentImage,
    -garmentWidth / 2,
    -fittedHeight / 2,
    garmentWidth,
    fittedHeight,
  );
  context.restore();
  return true;
}

function cameraErrorMessage(error: unknown) {
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError" || error.name === "PermissionDeniedError") {
      return "Chưa được cấp quyền camera. Hãy cho phép truy cập camera trong trình duyệt rồi thử lại.";
    }
    if (error.name === "NotFoundError" || error.name === "DevicesNotFoundError") {
      return "Không tìm thấy camera trên thiết bị này.";
    }
    if (error.name === "NotReadableError" || error.name === "TrackStartError") {
      return "Camera đang được ứng dụng khác sử dụng. Hãy đóng ứng dụng đó rồi thử lại.";
    }
    if (error.name === "SecurityError") {
      return "Camera chỉ hoạt động trên HTTPS hoặc localhost.";
    }
  }
  return error instanceof Error ? error.message : "Không thể khởi động thử đồ trực tiếp.";
}

export default function FittingRoom() {
  const [garments, setGarments] = useState<WardrobeItem[]>([]);
  const [selectedGarment, setSelectedGarment] = useState<WardrobeItem | null>(null);
  const [garmentReady, setGarmentReady] = useState(false);
  const [loadingWardrobe, setLoadingWardrobe] = useState(true);
  const [starting, setStarting] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [poseDetected, setPoseDetected] = useState(false);
  const [garmentScale, setGarmentScale] = useState(1);
  const [cameraError, setCameraError] = useState("");
  const [wardrobeError, setWardrobeError] = useState("");
  const [metricsConsent, setMetricsConsent] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<PoseLandmarker | null>(null);
  const garmentImageRef = useRef<HTMLImageElement | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const garmentScaleRef = useRef(garmentScale);
  const poseDetectedRef = useRef(false);
  const mountedRef = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/wardrobe?category=top", {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const body = await response.json() as { items?: WardrobeItem[]; error?: string };
        if (!response.ok) throw new Error(body.error ?? "Không thể tải áo trong tủ đồ.");
        const items = body.items ?? [];
        setGarments(items);
        setSelectedGarment(items[0] ?? null);
      })
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          setWardrobeError(error instanceof Error ? error.message : "Không thể tải áo trong tủ đồ.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingWardrobe(false);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    garmentScaleRef.current = garmentScale;
  }, [garmentScale]);

  useEffect(() => {
    if (!selectedGarment) {
      garmentImageRef.current = null;
      return;
    }

    let active = true;
    const image = new window.Image();
    image.onload = () => {
      if (!active) return;
      garmentImageRef.current = image;
      setGarmentReady(true);
      setCameraError("");
    };
    image.onerror = () => {
      if (!active) return;
      garmentImageRef.current = null;
      setGarmentReady(false);
      setCameraError("Không thể tải ảnh PNG của chiếc áo đã chọn.");
    };
    image.src = selectedGarment.imageUrl;

    return () => {
      active = false;
      image.onload = null;
      image.onerror = null;
      garmentImageRef.current = null;
    };
  }, [selectedGarment]);

  const stopCamera = useCallback(() => {
    if (animationFrameRef.current !== null) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    landmarkerRef.current?.close();
    landmarkerRef.current = null;
    poseDetectedRef.current = false;
    setPoseDetected(false);
    setStreaming(false);
    setStarting(false);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (animationFrameRef.current !== null) {
        cancelAnimationFrame(animationFrameRef.current);
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
      landmarkerRef.current?.close();
    };
  }, []);

  const startCamera = async () => {
    setCameraError("");
    setStarting(true);
    let stream: MediaStream | null = null;
    let landmarker: PoseLandmarker | null = null;

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Camera cần HTTPS hoặc localhost và một trình duyệt hỗ trợ WebRTC.");
      }
      if (!garmentReady) {
        throw new Error("Đợi ảnh áo tải xong rồi mới bắt đầu thử đồ.");
      }

      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: "user",
          width: { ideal: 960 },
          height: { ideal: 720 },
          frameRate: { ideal: 30, max: 30 },
        },
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) throw new Error("Không thể khởi tạo khung hình camera.");
      video.srcObject = stream;
      await video.play();

      const { FilesetResolver, PoseLandmarker } = await import("@mediapipe/tasks-vision");
      const vision = await FilesetResolver.forVisionTasks(wasmPath);
      try {
        landmarker = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: poseModelPath, delegate: "GPU" },
          runningMode: "VIDEO",
          numPoses: 1,
          minPoseDetectionConfidence: 0.55,
          minPosePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      } catch {
        landmarker = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: poseModelPath, delegate: "CPU" },
          runningMode: "VIDEO",
          numPoses: 1,
          minPoseDetectionConfidence: 0.55,
          minPosePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      }
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        landmarker.close();
        return;
      }

      const canvas = canvasRef.current;
      const context = canvas?.getContext("2d");
      if (!canvas || !context) throw new Error("Trình duyệt không hỗ trợ Canvas 2D.");
      if (!video.videoWidth || !video.videoHeight) {
        await new Promise<void>((resolve, reject) => {
          video.addEventListener("loadedmetadata", () => resolve(), { once: true });
          video.addEventListener("error", () => reject(new Error("Không đọc được hình ảnh từ camera.")), { once: true });
        });
      }

      const frameScale = Math.min(1, maxCanvasWidth / video.videoWidth);
      canvas.width = Math.round(video.videoWidth * frameScale);
      canvas.height = Math.round(video.videoHeight * frameScale);
      landmarkerRef.current = landmarker;
      streamRef.current = stream;
      setStreaming(true);
      setStarting(false);

      let lastDetectionAt = 0;
      let landmarks: PoseLandmarkerResult["landmarks"][number] | null = null;
      const renderFrame = (timestamp: number) => {
        const currentVideo = videoRef.current;
        if (!currentVideo || currentVideo.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
          animationFrameRef.current = requestAnimationFrame(renderFrame);
          return;
        }

        try {
          if (timestamp - lastDetectionAt >= 66) {
            landmarks = landmarker?.detectForVideo(currentVideo, timestamp).landmarks[0] ?? null;
            lastDetectionAt = timestamp;
            const detected = Boolean(landmarks);
            if (poseDetectedRef.current !== detected) {
              poseDetectedRef.current = detected;
              setPoseDetected(detected);
            }
          }

          context.clearRect(0, 0, canvas.width, canvas.height);
          context.save();
          context.translate(canvas.width, 0);
          context.scale(-1, 1);
          context.drawImage(currentVideo, 0, 0, canvas.width, canvas.height);
          const garmentImage = garmentImageRef.current;
          if (landmarks && garmentImage?.complete && garmentImage.naturalWidth > 0) {
            drawGarment(
              context,
              garmentImage,
              landmarks,
              canvas.width,
              canvas.height,
              garmentScaleRef.current,
            );
          }
          context.restore();
          animationFrameRef.current = requestAnimationFrame(renderFrame);
        } catch (error) {
          setCameraError(error instanceof Error ? error.message : "Không thể xử lý khung hình pose.");
          stopCamera();
        }
      };
      animationFrameRef.current = requestAnimationFrame(renderFrame);
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      if (streamRef.current === stream) streamRef.current = null;
      landmarker?.close();
      if (videoRef.current) videoRef.current.srcObject = null;
      if (mountedRef.current) {
        setCameraError(cameraErrorMessage(error));
        setStarting(false);
      }
    }
  };

  return (
    <div className="space-y-8">
      <section className="border-b border-stone-200 pb-7">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-stone-500">Thử đồ trực tiếp</p>
        <h2 className="mt-2 text-3xl font-medium tracking-tight text-stone-900">Fitting Room</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-stone-600">
          Chọn áo PNG trong tủ, bật camera và căn chỉnh vị trí theo vai bằng MediaPipe Pose.
        </p>
      </section>

      <div className="grid gap-8 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.65fr)]">
        <section aria-label="Khung thử đồ trực tiếp" className="min-w-0">
          <div className="relative aspect-[4/5] overflow-hidden bg-stone-900 sm:aspect-video">
            <video
              ref={videoRef}
              autoPlay
              muted
              playsInline
              aria-hidden="true"
              className="pointer-events-none absolute size-px opacity-0"
            />
            <canvas
              ref={canvasRef}
              aria-label="Hình ảnh camera với áo được ghép theo tư thế"
              className="absolute inset-0 h-full w-full object-cover"
            />
            {!streaming && !starting && (
              <div className="absolute inset-0 grid place-items-center px-8 text-center">
                <div>
                  <span className="mx-auto grid size-14 place-items-center rounded-full border border-stone-500 text-stone-200">
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="size-6">
                      <path d="M4 8.5h3l1.5-2h7l1.5 2h3v10H4v-10Z" stroke="currentColor" strokeWidth="1.5" />
                      <circle cx="12" cy="13.5" r="3.2" stroke="currentColor" strokeWidth="1.5" />
                    </svg>
                  </span>
                  <p className="mt-4 text-sm font-medium text-stone-100">Khung thử đồ của bạn</p>
                  <p className="mt-1 text-xs leading-5 text-stone-300">
                    Chọn một chiếc áo rồi bật camera để bắt đầu.
                  </p>
                </div>
              </div>
            )}
            {starting && (
              <div className="absolute inset-0 grid place-items-center bg-stone-950/60 px-8 text-center">
                <p className="text-sm text-stone-100">Đang khởi tạo camera và pose landmarker...</p>
              </div>
            )}
            {streaming && !poseDetected && (
              <p className="absolute inset-x-4 bottom-4 rounded-lg bg-stone-950/70 px-4 py-3 text-center text-xs text-stone-100">
                Đưa phần thân trên vào khung hình để nhận diện vai và hông.
              </p>
            )}
            {streaming && poseDetected && (
              <p className="absolute left-4 top-4 rounded-full bg-stone-950/70 px-3 py-1.5 text-xs text-stone-100">
                Đã nhận diện tư thế
              </p>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            {streaming ? (
              <button
                type="button"
                onClick={stopCamera}
                className="rounded-full bg-stone-900 px-5 py-3 text-sm font-medium text-white hover:bg-stone-700"
              >
                Tắt camera
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void startCamera()}
                disabled={starting || !selectedGarment || !garmentReady || !metricsConsent}
                className="rounded-full bg-stone-900 px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {starting ? "Đang khởi động..." : "Bật camera và thử áo"}
              </button>
            )}
            {selectedGarment && (
              <span className="text-sm text-stone-600">
                Đang chọn: <strong className="font-medium text-stone-800">{selectedGarment.name}</strong>
              </span>
            )}
          </div>
          {cameraError && <p role="alert" className="mt-3 text-sm text-red-800">{cameraError}</p>}
        </section>

        <aside className="space-y-7">
          <section>
            <div className="flex items-end justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-stone-900">Chọn áo trong tủ</h3>
                <p className="mt-1 text-xs text-stone-500">Chỉ hiển thị ảnh áo PNG đã tách nền.</p>
              </div>
              <Link href="/wardrobe" className="text-xs font-medium text-stone-700 underline underline-offset-4">
                Quản lý tủ
              </Link>
            </div>

            {loadingWardrobe ? (
              <p className="py-8 text-sm text-stone-500">Đang tải áo...</p>
            ) : wardrobeError ? (
              <div role="alert" className="mt-4 border-y border-stone-200 py-5">
                <p className="text-sm text-red-800">{wardrobeError}</p>
              </div>
            ) : garments.length === 0 ? (
              <div className="mt-4 border-y border-stone-200 py-6">
                <p className="text-sm text-stone-700">Tủ đồ chưa có áo để thử.</p>
                <Link href="/wardrobe" className="mt-3 inline-block text-sm font-medium text-stone-900 underline underline-offset-4">
                  Thêm áo vào tủ
                </Link>
              </div>
            ) : (
              <ul className="mt-4 grid max-h-[380px] grid-cols-3 gap-3 overflow-y-auto pr-1 sm:grid-cols-4 xl:grid-cols-3">
                {garments.map((garment) => (
                  <li key={garment.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedGarment(garment);
                        setGarmentReady(false);
                        setCameraError("");
                      }}
                      aria-pressed={selectedGarment?.id === garment.id}
                      className={`w-full text-left ${
                        selectedGarment?.id === garment.id
                          ? "outline outline-2 outline-stone-800 outline-offset-2"
                          : "hover:opacity-80"
                      }`}
                    >
                      <span className="flex aspect-[4/5] items-center justify-center bg-[#eeebe6] p-3">
                        <Image
                          src={garment.imageUrl}
                          alt={garment.name}
                          width={240}
                          height={300}
                          unoptimized
                          className="h-full w-full object-contain"
                        />
                      </span>
                      <span className="mt-2 block truncate text-xs font-medium text-stone-800">
                        {garment.name}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="border-t border-stone-200 pt-6">
            <label htmlFor="garment-scale" className="flex items-center justify-between gap-3 text-sm font-medium text-stone-800">
              Kích thước áo
              <span className="text-xs font-normal text-stone-500">{Math.round(garmentScale * 100)}%</span>
            </label>
            <input
              id="garment-scale"
              type="range"
              min="0.7"
              max="1.4"
              step="0.05"
              value={garmentScale}
              onChange={(event) => setGarmentScale(Number(event.target.value))}
              disabled={!selectedGarment}
              className="mt-3 w-full accent-stone-800"
            />
            <div className="flex justify-between text-[11px] text-stone-500">
              <span>Nhỏ hơn</span>
              <span>Lớn hơn</span>
            </div>
          </section>

          <section className="border-t border-stone-200 pt-6">
            <label className="flex items-start gap-3 text-xs leading-5 text-stone-600">
              <input
                type="checkbox"
                checked={metricsConsent}
                onChange={(event) => setMetricsConsent(event.target.checked)}
                className="mt-0.5 accent-stone-800"
              />
              <span>
                Tôi hiểu camera chỉ được xử lý trong trình duyệt và không tải video lên Closet.
                MediaPipe có thể gửi số liệu sử dụng và hiệu suất tới Google theo tài liệu của họ.
              </span>
            </label>
          </section>

          <p className="text-xs leading-5 text-stone-500">
            Cần cấp quyền camera. Trên mạng nội bộ hoặc môi trường production, trang phải chạy qua HTTPS.
          </p>
        </aside>
      </div>
    </div>
  );
}
