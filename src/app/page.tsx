"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { categoryLabels } from "@/lib/wardrobe-types";
import type { WardrobeItem } from "@/lib/wardrobe-types";

type SavedOutfit = {
  id: string;
  name: string;
  createdAt: string;
  items: Array<{ itemId: string; itemName: string; imageUrl: string; slot: string }>;
};

async function fetchJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal, cache: "no-store" });
  if (!response.ok) throw new Error("Không thể tải dữ liệu tủ đồ.");
  return response.json() as Promise<T>;
}

export default function HomePage() {
  const [items, setItems] = useState<WardrobeItem[]>([]);
  const [outfits, setOutfits] = useState<SavedOutfit[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      fetchJson<{ items: WardrobeItem[] }>("/api/wardrobe", controller.signal),
      fetchJson<{ outfits: SavedOutfit[] }>("/api/outfits", controller.signal),
    ])
      .then(([wardrobe, saved]) => {
        setItems(wardrobe.items);
        setOutfits(saved.outfits);
      })
      .catch((loadError: unknown) => {
        if (loadError instanceof DOMException && loadError.name === "AbortError") return;
        setError(loadError instanceof Error ? loadError.message : "Không thể tải dữ liệu.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const recentItems = items.slice(0, 4);
  const recentOutfits = outfits.slice(0, 2);

  return (
    <div className="space-y-12">
      <section className="grid gap-8 border-b border-stone-200 pb-10 lg:grid-cols-[1.4fr_0.6fr] lg:items-end">
        <div className="max-w-3xl">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-stone-500">Không gian phong cách cá nhân</p>
          <h2 className="mt-4 text-4xl font-medium tracking-tight text-stone-900 sm:text-5xl">
            Mặc ít đắn đo,<br className="hidden sm:block" /> phối đồ có chủ đích.
          </h2>
          <p className="mt-5 max-w-xl text-sm leading-7 text-stone-600">
            Sắp xếp trang phục đã tách nền, thử các cách kết hợp và giữ lại những outfit bạn muốn mặc lại.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href="/fitting-room" className="rounded-full bg-stone-900 px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-stone-700">
              Thử đồ qua camera
            </Link>
            <Link href="/mix-match" className="rounded-full bg-stone-900 px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-stone-700">
              Bắt đầu phối đồ
            </Link>
            <Link href="/wardrobe" className="rounded-full border border-stone-300 px-5 py-3 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-100">
              Mở tủ đồ
            </Link>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-6 border-t border-stone-200 pt-5 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
          <div>
            <p className="text-xs uppercase tracking-[0.16em] text-stone-500">Món đồ</p>
            <p className="mt-2 text-3xl font-medium text-stone-900">{loading ? "—" : items.length}</p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-[0.16em] text-stone-500">Outfit đã lưu</p>
            <p className="mt-2 text-3xl font-medium text-stone-900">{loading ? "—" : outfits.length}</p>
          </div>
        </div>
      </section>

      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}

      <section>
        <div className="mb-5 flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-stone-500">Kho cá nhân</p>
            <h2 className="mt-2 text-xl font-semibold text-stone-900">Món đồ gần đây</h2>
          </div>
          <Link href="/wardrobe" className="text-sm font-medium text-stone-700 underline underline-offset-4">Xem tất cả</Link>
        </div>
        {loading ? (
          <p className="py-8 text-sm text-stone-500">Đang tải tủ đồ...</p>
        ) : recentItems.length === 0 ? (
          <div className="border-y border-stone-200 py-8">
            <p className="text-sm text-stone-600">Tủ đồ chưa có món nào.</p>
            <Link href="/wardrobe" className="mt-3 inline-block text-sm font-medium text-stone-900 underline underline-offset-4">
              Thêm trang phục đầu tiên
            </Link>
          </div>
        ) : (
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {recentItems.map((item) => (
              <li key={item.id}>
                <Link href="/wardrobe" className="group block">
                  <div className="flex aspect-[4/5] items-center justify-center bg-[#eeebe6] p-5 transition-transform group-hover:scale-[1.01]">
                    <Image src={item.imageUrl} alt={item.name} width={480} height={600} unoptimized className="h-full w-full object-contain" />
                  </div>
                  <p className="mt-3 truncate text-sm font-medium text-stone-900">{item.name}</p>
                  <p className="mt-1 text-xs text-stone-500">{categoryLabels[item.category]}</p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="border-t border-stone-200 pt-8">
        <div className="mb-5 flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-stone-500">Đã chọn trước đó</p>
            <h2 className="mt-2 text-xl font-semibold text-stone-900">Outfit đã lưu</h2>
          </div>
          <Link href="/mix-match" className="text-sm font-medium text-stone-700 underline underline-offset-4">Tạo outfit</Link>
        </div>
        {loading ? (
          <p className="py-6 text-sm text-stone-500">Đang tải outfit...</p>
        ) : recentOutfits.length === 0 ? (
          <p className="border-y border-stone-200 py-8 text-sm text-stone-600">Lưu cách phối đầu tiên từ Mix &amp; Match để xem lại ở đây.</p>
        ) : (
          <ul className="grid gap-5 md:grid-cols-2">
            {recentOutfits.map((outfit) => (
              <li key={outfit.id} className="border-b border-stone-200 pb-5">
                <p className="font-medium text-stone-900">{outfit.name}</p>
                <div className="mt-3 flex gap-3">
                  {outfit.items.map((item) => (
                    <div key={item.itemId} className="size-16 bg-[#eeebe6] p-2" title={item.itemName}>
                      <Image src={item.imageUrl} alt={item.itemName} width={64} height={64} unoptimized className="size-full object-contain" />
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-xs text-stone-500">
                  {new Date(outfit.createdAt).toLocaleDateString("vi-VN")}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
