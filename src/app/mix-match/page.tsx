"use client";

import Image from "next/image";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { categoryLabels, mixMatchCategories } from "@/lib/wardrobe-types";
import type { WardrobeCategory, WardrobeItem } from "@/lib/wardrobe-types";

type Slot = "top" | "bottom" | "shoes" | "acc1" | "acc2";
type Selection = Partial<Record<Slot, WardrobeItem>>;
type SavedOutfit = {
  id: string;
  name: string;
  items: Array<{ itemId: string; itemName: string; imageUrl: string; slot: Slot }>;
};

const slots: Array<{ id: Slot; category: WardrobeCategory; label: string }> = [
  { id: "top", category: "top", label: "Áo" },
  { id: "bottom", category: "bottom", label: "Quần" },
  { id: "shoes", category: "shoes", label: "Giày" },
  { id: "acc1", category: "acc", label: "Phụ kiện 1" },
  { id: "acc2", category: "acc", label: "Phụ kiện 2" },
];

const styleOptions = ["Casual", "Minimalist", "Streetwear", "Workwear", "Y2K", "Gorpcore"];
const errorText = (body: { error?: string; details?: string[] }) =>
  body.details?.join(" ") || body.error || "Đã xảy ra lỗi. Vui lòng thử lại.";

export default function MixMatchPage() {
  const [wardrobe, setWardrobe] = useState<WardrobeItem[]>([]);
  const [selection, setSelection] = useState<Selection>({});
  const [saved, setSaved] = useState<SavedOutfit[]>([]);
  const [enabledCategories, setEnabledCategories] = useState<Record<WardrobeCategory, boolean>>({
    top: true,
    bottom: true,
    outerwear: false,
    full_body: false,
    shoes: true,
    acc: true,
  });
  const [selectedStyles, setSelectedStyles] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  const loadData = useCallback(async (signal?: AbortSignal) => {
    const [wardrobeResponse, savedResponse] = await Promise.all([
      fetch("/api/wardrobe", { signal, cache: "no-store" }),
      fetch("/api/outfits", { signal, cache: "no-store" }),
    ]);
    const [wardrobeBody, savedBody] = await Promise.all([
      wardrobeResponse.json(),
      savedResponse.json(),
    ]) as [
      { items?: WardrobeItem[]; error?: string },
      { outfits?: SavedOutfit[]; error?: string },
    ];
    if (!wardrobeResponse.ok) throw new Error(wardrobeBody.error ?? "Không thể tải tủ đồ.");
    if (!savedResponse.ok) throw new Error(savedBody.error ?? "Không thể tải outfit đã lưu.");
    setWardrobe(wardrobeBody.items ?? []);
    setSaved(savedBody.outfits ?? []);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve()
      .then(() => loadData(controller.signal))
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          setMessage(error instanceof Error ? error.message : "Không thể tải dữ liệu.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [loadData]);

  const filteredWardrobe = useMemo(
    () => wardrobe.filter((item) => selectedStyles.length === 0 || selectedStyles.includes(item.styleTag ?? "")),
    [selectedStyles, wardrobe],
  );

  const assignItem = (slot: Slot, item: WardrobeItem) => {
    setSelection((current) => ({ ...current, [slot]: item }));
    setMessage("");
  };

  const randomize = () => {
    const next = { ...selection };
    const usedIds = new Set<string>();
    for (const slot of slots) {
      if (!enabledCategories[slot.category]) {
        const existingItem = next[slot.id];
        if (existingItem) usedIds.add(existingItem.id);
        continue;
      }
      const candidates = filteredWardrobe.filter(
        (item) => item.category === slot.category && !usedIds.has(item.id),
      );
      const selectedItem = candidates[Math.floor(Math.random() * candidates.length)];
      if (selectedItem) {
        next[slot.id] = selectedItem;
        usedIds.add(selectedItem.id);
      } else {
        delete next[slot.id];
      }
    }
    setSelection(next);
    setMessage("Đã tạo cách phối ngẫu nhiên từ các món trong tủ.");
  };

  const saveOutfit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selection.top || !selection.bottom) {
      setMessage("Chọn ít nhất một áo và một quần trước khi lưu outfit.");
      return;
    }
    const selectedIds = Object.values(selection).map((item) => item?.id);
    if (new Set(selectedIds).size !== selectedIds.length) {
      setMessage("Mỗi vị trí cần một món đồ khác nhau.");
      return;
    }
    const items = Object.fromEntries(
      Object.entries(selection).map(([slot, item]) => [slot, item?.id]),
    );
    setSaving(true);
    setMessage("");
    try {
      const response = await fetch("/api/outfits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() || "Outfit chưa đặt tên", items }),
      });
      const body = await response.json() as { error?: string; details?: string[] };
      if (!response.ok) throw new Error(errorText(body));
      setName("");
      await loadData();
      setMessage("Đã lưu outfit vào bộ sưu tập.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không thể lưu outfit.");
    } finally {
      setSaving(false);
    }
  };

  const deleteOutfit = async (id: string) => {
    try {
      const response = await fetch(`/api/outfits/${id}`, { method: "DELETE" });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Không thể xóa outfit.");
      setSaved((current) => current.filter((outfit) => outfit.id !== id));
      setMessage("Đã xóa outfit.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Không thể xóa outfit.");
    }
  };

  return (
    <div className="space-y-10">
      <section className="flex flex-col gap-5 border-b border-stone-200 pb-7 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-stone-500">Phối từ tủ đồ cá nhân</p>
          <h2 className="mt-2 text-3xl font-medium tracking-tight text-stone-900">Mix &amp; Match</h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-stone-600">
            Chọn trang phục cho từng vị trí, thử cách phối ngẫu nhiên và lưu lại outfit yêu thích.
          </p>
        </div>
        <button
          type="button"
          onClick={randomize}
          disabled={loading || wardrobe.length === 0}
          className="rounded-full bg-stone-900 px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-stone-700 disabled:opacity-50"
        >
          Phối ngẫu nhiên
        </button>
      </section>

      <section className="grid gap-8 xl:grid-cols-[minmax(0,1.3fr)_minmax(300px,0.7fr)]">
        <div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3">
            {slots.map((slot) => {
              const selectedItem = selection[slot.id];
              return (
                <div key={slot.id}>
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-stone-800">{slot.label}</h3>
                    {selectedItem && (
                      <button
                        type="button"
                        onClick={() => setSelection((current) => {
                          const next = { ...current };
                          delete next[slot.id];
                          return next;
                        })}
                        className="text-xs text-stone-500 underline underline-offset-2"
                      >
                        Bỏ chọn
                      </button>
                    )}
                  </div>
                  <div className="flex aspect-[4/5] items-center justify-center bg-[#eeebe6] p-5">
                    {selectedItem ? (
                      <Image src={selectedItem.imageUrl} alt={selectedItem.name} width={420} height={525} unoptimized className="h-full w-full object-contain" />
                    ) : (
                      <span className="text-xs text-stone-500">Chưa chọn {slot.label.toLowerCase()}</span>
                    )}
                  </div>
                  {selectedItem && <p className="mt-2 truncate text-xs text-stone-600">{selectedItem.name}</p>}
                </div>
              );
            })}
          </div>

          <form onSubmit={saveOutfit} className="mt-8 flex flex-col gap-3 border-t border-stone-200 pt-6 sm:flex-row">
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={120}
              placeholder="Tên outfit (không bắt buộc)"
              className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-stone-700"
            />
            <button type="submit" disabled={saving} className="rounded-lg border border-stone-300 px-5 py-2.5 text-sm font-medium text-stone-800 hover:bg-stone-100 disabled:opacity-50">
              {saving ? "Đang lưu..." : "Lưu outfit"}
            </button>
          </form>
          <p aria-live="polite" className="mt-3 min-h-5 text-sm text-stone-600">{message}</p>
        </div>

        <aside className="border-t border-stone-200 pt-6 xl:border-l xl:border-t-0 xl:pl-8 xl:pt-0">
          <h3 className="text-sm font-semibold text-stone-900">Tùy chọn phối</h3>
          <p className="mt-1 text-xs leading-5 text-stone-500">Bật danh mục muốn đổi khi phối ngẫu nhiên.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {mixMatchCategories.map((category) => (
              <button
                key={category}
                type="button"
                aria-pressed={enabledCategories[category]}
                onClick={() => setEnabledCategories((current) => ({ ...current, [category]: !current[category] }))}
                className={`rounded-full px-3.5 py-2 text-xs font-medium transition-colors ${
                  enabledCategories[category] ? "bg-stone-900 text-white" : "bg-stone-200 text-stone-700"
                }`}
              >
                {categoryLabels[category]}
              </button>
            ))}
          </div>
          <h4 className="mt-7 text-xs font-semibold uppercase tracking-[0.15em] text-stone-500">Phong cách</h4>
          <div className="mt-3 flex flex-wrap gap-2">
            {styleOptions.map((style) => {
              const selected = selectedStyles.includes(style);
              return (
                <button
                  key={style}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setSelectedStyles((current) => selected ? current.filter((entry) => entry !== style) : [...current, style])}
                  className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
                    selected ? "border-stone-900 bg-stone-900 text-white" : "border-stone-300 text-stone-700 hover:bg-stone-100"
                  }`}
                >
                  {style}
                </button>
              );
            })}
          </div>

          <h4 className="mt-8 border-t border-stone-200 pt-6 text-xs font-semibold uppercase tracking-[0.15em] text-stone-500">
            Chọn từ tủ đồ
          </h4>
          {loading ? (
            <p className="mt-4 text-sm text-stone-500">Đang tải tủ đồ...</p>
          ) : wardrobe.length === 0 ? (
            <p className="mt-4 text-sm leading-6 text-stone-600">Thêm trang phục vào tủ đồ để bắt đầu phối.</p>
          ) : (
            <div className="mt-4 max-h-[560px] space-y-6 overflow-y-auto pr-1">
              {mixMatchCategories.map((category) => {
                const items = filteredWardrobe.filter((item) => item.category === category);
                if (items.length === 0) return null;
                return (
                  <div key={category}>
                    <p className="mb-2 text-xs font-medium text-stone-600">{categoryLabels[category]}</p>
                    <ul className="grid grid-cols-3 gap-2">
                      {items.map((item) => (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => {
                              const slot = slots.find((entry) =>
                                entry.category === item.category && !selection[entry.id],
                              ) ?? slots.find((entry) => entry.category === item.category);
                              if (slot) assignItem(slot.id, item);
                            }}
                            className="group w-full text-left"
                          >
                            <span className="flex aspect-square items-center justify-center bg-[#eeebe6] p-2">
                              <Image src={item.imageUrl} alt="" width={120} height={120} unoptimized className="h-full w-full object-contain transition-transform group-hover:scale-[1.03]" />
                            </span>
                            <span className="mt-1 block truncate text-[11px] text-stone-600">{item.name}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          )}
        </aside>
      </section>

      <section className="border-t border-stone-200 pt-8">
        <div className="mb-5">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-stone-500">Bộ sưu tập</p>
          <h3 className="mt-2 text-xl font-semibold text-stone-900">Outfit đã lưu</h3>
        </div>
        {saved.length === 0 ? (
          <p className="text-sm text-stone-600">Chưa có outfit nào được lưu.</p>
        ) : (
          <ul className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {saved.map((outfit) => (
              <li key={outfit.id} className="border-b border-stone-200 pb-5">
                <div className="flex items-center justify-between gap-3">
                  <p className="truncate text-sm font-medium text-stone-900">{outfit.name}</p>
                  <button type="button" onClick={() => void deleteOutfit(outfit.id)} className="text-xs text-stone-500 underline underline-offset-2">Xóa</button>
                </div>
                <div className="mt-3 flex gap-2">
                  {outfit.items.map((item) => (
                    <div key={item.itemId} className="size-14 bg-[#eeebe6] p-2">
                      <Image src={item.imageUrl} alt={item.itemName} width={56} height={56} unoptimized className="size-full object-contain" />
                    </div>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
