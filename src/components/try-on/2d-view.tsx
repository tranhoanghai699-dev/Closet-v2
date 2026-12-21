import Image from "next/image";
import type { TryOnGarment } from "@/services/tryOn/types";

const overlayAnchors = {
  top: { left: 27, top: 24, width: 46, height: 36 },
  bottom: { left: 29, top: 52, width: 42, height: 40 },
  outerwear: { left: 22, top: 20, width: 56, height: 55 },
  full_body: { left: 25, top: 17, width: 50, height: 77 },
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
  return (
    <div>
      <div
        className="relative mx-auto max-h-[72vh] max-w-full overflow-hidden bg-stone-100"
        style={{ aspectRatio: `${personWidth} / ${personHeight}` }}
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
          className="pointer-events-none absolute inset-y-0 z-10 w-px bg-stone-50 shadow"
          style={{ left: `${comparison}%` }}
        >
          <span className="absolute left-1/2 top-1/2 grid size-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-stone-900 text-xs text-white">
            ↔
          </span>
        </div>
        <span className="absolute left-3 top-3 z-20 bg-stone-950/70 px-2.5 py-1 text-[11px] font-medium text-white">
          Trước
        </span>
        <span className="absolute right-3 top-3 z-20 bg-stone-950/70 px-2.5 py-1 text-[11px] font-medium text-white">
          Sau
        </span>
      </div>
      <label className="mt-5 flex items-center gap-4 text-xs text-stone-600">
        <span className="shrink-0">Trước / Sau</span>
        <input
          aria-label="Thanh trượt so sánh trước và sau"
          type="range"
          min="0"
          max="100"
          value={comparison}
          onChange={(event) => onComparisonChange(Number(event.target.value))}
          className="w-full accent-stone-800"
        />
      </label>
      {!resultImageUrl && (
        <p className="mt-3 text-xs leading-5 text-stone-500">
          Bản mô phỏng kiểm tra luồng chọn đồ và tiến trình; đây chưa phải ảnh AI photorealistic.
        </p>
      )}
    </div>
  );
}
