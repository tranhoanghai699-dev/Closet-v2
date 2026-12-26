import Image from "next/image";
import { type PointerEvent, useRef } from "react";
import type { TryOnGarment } from "@/services/tryOn/types";

const overlayAnchors = {
  top: { left: 27, top: 24, width: 46, height: 36 },
  bottom: { left: 29, top: 52, width: 42, height: 40 },
  outerwear: { left: 22, top: 20, width: 56, height: 55 },
  full_body: { left: 25, top: 17, width: 50, height: 77 },
  hat: { left: 35, top: 7, width: 30, height: 18 },
  bag: { left: 8, top: 35, width: 24, height: 36 },
  shoes: { left: 32, top: 87, width: 36, height: 10 },
} as const;

export default function TwoDView({
  personImageUrl,
  personWidth,
  personHeight,
  resultImageUrl,
  garments,
  comparison,
  onComparisonChange,
}: {
  personImageUrl: string;
  personWidth: number;
  personHeight: number;
  resultImageUrl: string | null;
  garments: TryOnGarment[];
  comparison: number;
  onComparisonChange: (value: number) => void;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const activePointerRef = useRef<number | null>(null);

  const updateComparison = (clientX: number) => {
    const frame = frameRef.current;
    if (!frame) return;
    const bounds = frame.getBoundingClientRect();
    if (bounds.width <= 0) return;
    const position = ((clientX - bounds.left) / bounds.width) * 100;
    onComparisonChange(Math.round(Math.max(0, Math.min(100, position))));
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    activePointerRef.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    updateComparison(event.clientX);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (activePointerRef.current === event.pointerId) updateComparison(event.clientX);
  };

  const endPointerDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (activePointerRef.current !== event.pointerId) return;
    if (event.type === "pointerup") updateComparison(event.clientX);
    activePointerRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  return (
    <div>
      <div
        ref={frameRef}
        className="studio-result-frame cursor-col-resize touch-pan-y select-none"
        style={{ aspectRatio: `${personWidth} / ${personHeight}` }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endPointerDrag}
        onPointerCancel={endPointerDrag}
        onLostPointerCapture={() => {
          activePointerRef.current = null;
        }}
      >
        <Image
          src={personImageUrl}
          alt="Ảnh người mẫu trước khi thử đồ"
          fill
          unoptimized
          sizes="(max-width: 1280px) 100vw, 65vw"
          className="object-contain"
        />
        <div
          className="absolute inset-0 overflow-hidden"
          style={{ clipPath: `inset(0 0 0 ${comparison}%)` }}
        >
          <Image
            src={resultImageUrl ?? personImageUrl}
            alt="Ảnh kết quả sau khi thử đồ"
            fill
            unoptimized
            sizes="(max-width: 1280px) 100vw, 65vw"
            className="object-contain"
          />
          {!resultImageUrl &&
            garments.map((garment) => {
              const anchor = overlayAnchors[garment.category];
              return (
                <span
                  key={garment.category}
                  className="absolute"
                  style={{
                    left: `${anchor.left}%`,
                    top: `${anchor.top}%`,
                    width: `${anchor.width}%`,
                    height: `${anchor.height}%`,
                    zIndex: garment.layerOrder,
                  }}
                >
                  <Image
                    src={garment.imageUrl}
                    alt={garment.name}
                    fill
                    unoptimized
                    sizes="(max-width: 1280px) 50vw, 35vw"
                    className="object-contain"
                  />
                </span>
              );
            })}
        </div>
        <div
          className="pointer-events-none absolute inset-y-0 z-10 w-[1.5px] bg-stone-50 shadow"
          style={{ left: `${comparison}%` }}
        >
          <span className="absolute left-1/2 top-1/2 grid size-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-white/40 bg-black/35 text-white shadow-sm backdrop-blur-xl">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="size-4">
              <path d="M7 8 3.5 12 7 16M17 8l3.5 4-3.5 4M4 12h16" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        </div>
        <span className="studio-mono absolute left-3 top-3 z-20 rounded-full bg-black/55 px-2.5 py-1.5 text-[9px] text-white backdrop-blur-md">
          Trước
        </span>
        <span className="studio-mono absolute right-3 top-3 z-20 rounded-full bg-black/55 px-2.5 py-1.5 text-[9px] text-white backdrop-blur-md">
          Sau
        </span>
      </div>
      <label className="mt-3 flex items-center gap-3 text-xs text-[var(--app-muted)]">
        <span className="studio-mono shrink-0 text-[9px]">Before / After</span>
        <input
          aria-label="Thanh trượt so sánh trước và sau"
          type="range"
          min="0"
          max="100"
          value={comparison}
          onChange={(event) => onComparisonChange(Number(event.target.value))}
          className="w-full accent-[var(--app-fg)]"
        />
      </label>
      {!resultImageUrl && (
        <p className="mt-3 text-xs leading-5 text-[var(--app-muted)]">
          Bản mô phỏng kiểm tra luồng chọn đồ và tiến trình; đây chưa phải ảnh AI photorealistic.
        </p>
      )}
    </div>
  );
}
