"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { categories, categoryLabels } from "@/lib/wardrobe-types";
import type { WardrobeCategory } from "@/lib/wardrobe-types";

type CatalogItem = {
  id: string;
  name: string;
  brand: string | null;
  category: WardrobeCategory;
  styleTag: string | null;
  imageUrl: string;
  added: number;
};

export default function SearchPage() {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (category) params.set("category", category);
      void fetch(`/api/catalog?${params}`, { signal: controller.signal, cache: "no-store" })
        .then(async (response) => {
          const body = await response.json() as { items?: CatalogItem[]; error?: string };
          if (!response.ok) throw new Error(body.error ?? "Không thể tìm catalog.");
          setItems(body.items ?? []);
          setError("");
        })
        .catch((requestError: unknown) => {
          if (requestError instanceof DOMException && requestError.name === "AbortError") return;
          setError(requestError instanceof Error ? requestError.message : "Không thể tìm catalog.");
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 350);
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [category, search]);

  const addItem = async (item: CatalogItem) => {
    setAdding(item.id);
    setNotice("");
    try {
      const response = await fetch("/api/wardrobe/add-from-catalog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ catalogId: item.id }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Không thể thêm món đồ.");
      setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, added: 1 } : entry));
      setNotice(`Đã thêm “${item.name}” vào tủ đồ.`);
    } catch (requestError) {
      setNotice(requestError instanceof Error ? requestError.message : "Không thể thêm món đồ.");
    } finally {
      setAdding("");
    }
  };

  return (
    <div className="space-y-8">
      <section className="border-b border-stone-200 pb-7">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-stone-500">Catalog dùng chung</p>
        <h2 className="mt-2 text-3xl font-medium tracking-tight text-stone-900">Khám phá trang phục</h2>
        <p className="mt-2 max-w-xl text-sm leading-6 text-stone-600">
          Tìm món đồ trong catalog và thêm ảnh PNG đã tách nền vào tủ riêng của bạn.
        </p>
      </section>

      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px]">
        <label>
          <span className="sr-only">Tìm theo tên, thương hiệu hoặc phong cách</span>
          <input
            autoFocus
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Tìm tên, thương hiệu hoặc phong cách..."
            className="w-full rounded-lg border border-stone-300 bg-white px-4 py-3 text-sm outline-none focus:border-stone-700"
          />
        </label>
        <label>
          <span className="sr-only">Lọc theo danh mục</span>
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            className="w-full rounded-lg border border-stone-300 bg-white px-3.5 py-3 text-sm text-stone-700 outline-none focus:border-stone-700"
          >
            <option value="">Tất cả danh mục</option>
            {categories.map((entry) => <option key={entry} value={entry}>{categoryLabels[entry]}</option>)}
          </select>
        </label>
      </div>

      {notice && <p role="status" className="text-sm text-stone-700">{notice}</p>}
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      {loading ? (
        <p className="py-14 text-center text-sm text-stone-500">Đang tìm trang phục...</p>
      ) : items.length === 0 ? (
        <div className="border-y border-stone-200 py-12">
          <p className="text-sm font-medium text-stone-800">Chưa có kết quả trong catalog.</p>
          <p className="mt-2 max-w-xl text-sm leading-6 text-stone-600">
            Catalog hiện chưa có dữ liệu hoặc không có món đồ phù hợp. Quản trị viên có thể thêm sản phẩm tại mục Quản trị.
          </p>
          <Link href="/wardrobe" className="mt-4 inline-block text-sm font-medium text-stone-900 underline underline-offset-4">
            Thêm ảnh trực tiếp vào tủ đồ
          </Link>
        </div>
      ) : (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {items.map((item) => (
            <li key={item.id} className="group min-w-0">
              <div className="relative flex aspect-[4/5] items-center justify-center bg-[#eeebe6] p-5">
                <Image src={item.imageUrl} alt={item.name} width={480} height={600} unoptimized loading="lazy" className="h-full w-full object-contain" />
                <button
                  type="button"
                  disabled={Boolean(item.added) || adding === item.id}
                  onClick={() => void addItem(item)}
                  className="absolute inset-x-2 bottom-2 rounded-full bg-white/95 px-3 py-2 text-xs font-medium text-stone-800 opacity-100 shadow-sm transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 disabled:opacity-100"
                >
                  {item.added ? "Đã có trong tủ" : adding === item.id ? "Đang thêm..." : "Thêm vào tủ"}
                </button>
              </div>
              <h3 className="mt-3 truncate text-sm font-medium text-stone-900">{item.name}</h3>
              <p className="mt-1 truncate text-xs text-stone-500">
                {[item.brand, categoryLabels[item.category], item.styleTag].filter(Boolean).join(" · ")}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
