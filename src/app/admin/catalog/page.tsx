"use client";

import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/auth-gate";
import { categoryLabels } from "@/lib/wardrobe-types";
import type { WardrobeCategory, WardrobeItem } from "@/lib/wardrobe-types";

type CatalogItem = {
  id: string;
  name: string;
  category: WardrobeCategory;
  styleTag: string | null;
  imageUrl: string;
};

export default function AdminCatalogPage() {
  const { user } = useAuth();
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [wardrobe, setWardrobe] = useState<WardrobeItem[]>([]);
  const [selectedItem, setSelectedItem] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadData = useCallback(async (signal?: AbortSignal) => {
    const [catalogResponse, wardrobeResponse] = await Promise.all([
      fetch("/api/admin/catalog", { signal, cache: "no-store" }),
      fetch("/api/wardrobe", { signal, cache: "no-store" }),
    ]);
    const [catalogBody, wardrobeBody] = await Promise.all([
      catalogResponse.json(),
      wardrobeResponse.json(),
    ]) as [
      { items?: CatalogItem[]; error?: string },
      { items?: WardrobeItem[]; error?: string },
    ];
    if (!catalogResponse.ok) throw new Error(catalogBody.error ?? "Không thể tải catalog.");
    if (!wardrobeResponse.ok) throw new Error(wardrobeBody.error ?? "Không thể tải tủ đồ.");
    setCatalog(catalogBody.items ?? []);
    setWardrobe(wardrobeBody.items ?? []);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve()
      .then(() => loadData(controller.signal))
      .catch((loadError: unknown) => {
        if (!(loadError instanceof DOMException && loadError.name === "AbortError")) {
          setError(loadError instanceof Error ? loadError.message : "Không thể tải catalog.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [loadData]);

  const publishItem = async () => {
    if (!selectedItem) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/catalog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wardrobeItemId: selectedItem }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Không thể thêm catalog.");
      const itemName = wardrobe.find((item) => item.id === selectedItem)?.name ?? "Trang phục";
      setSelectedItem("");
      await loadData();
      setMessage(`Đã đưa “${itemName}” vào catalog dùng chung.`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Không thể thêm catalog.");
    } finally {
      setBusy(false);
    }
  };

  const removeItem = async (item: CatalogItem) => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/admin/catalog/${item.id}`, { method: "DELETE" });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Không thể gỡ sản phẩm.");
      setCatalog((current) => current.filter((entry) => entry.id !== item.id));
      setMessage(`Đã gỡ “${item.name}” khỏi catalog.`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Không thể gỡ sản phẩm.");
    } finally {
      setBusy(false);
    }
  };

  if (user.role !== "admin") {
    return (
      <section className="py-12">
        <h2 className="text-xl font-semibold text-stone-900">Không có quyền truy cập</h2>
        <p className="mt-2 text-sm text-stone-600">Trang này chỉ dành cho quản trị viên.</p>
      </section>
    );
  }

  return (
    <div className="space-y-8">
      <section className="border-b border-stone-200 pb-7">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-stone-500">Quản trị</p>
        <h2 className="mt-2 text-3xl font-medium tracking-tight text-stone-900">Catalog dùng chung</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-stone-600">
          Đưa ảnh PNG đã tách nền từ tủ đồ quản trị viên vào catalog để thành viên có thể tìm và thêm vào tủ riêng.
        </p>
      </section>

      <section className="grid gap-4 border-b border-stone-200 pb-8 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
        <label className="block text-sm font-medium text-stone-700">
          Chọn trang phục đã tách nền
          <select value={selectedItem} onChange={(event) => setSelectedItem(event.target.value)} className="mt-1.5 w-full rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-stone-700">
            <option value="">Chọn món đồ trong tủ của bạn</option>
            {wardrobe.map((item) => (
              <option key={item.id} value={item.id}>{item.name} · {categoryLabels[item.category]}</option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => void publishItem()} disabled={!selectedItem || busy} className="rounded-full bg-stone-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-50">
          {busy ? "Đang xử lý..." : "Đưa vào catalog"}
        </button>
      </section>

      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      {message && <p role="status" className="text-sm text-stone-700">{message}</p>}
      {loading ? (
        <p className="py-8 text-sm text-stone-500">Đang tải catalog...</p>
      ) : catalog.length === 0 ? (
        <p className="border-y border-stone-200 py-10 text-sm text-stone-600">Catalog chưa có sản phẩm nào. Chọn món đồ đã xử lý từ tủ của bạn để bắt đầu.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {catalog.map((item) => (
            <li key={item.id} className="min-w-0">
              <div className="flex aspect-[4/5] items-center justify-center bg-[#eeebe6] p-5">
                <Image src={item.imageUrl} alt={item.name} width={480} height={600} unoptimized className="h-full w-full object-contain" />
              </div>
              <p className="mt-3 truncate text-sm font-medium text-stone-900">{item.name}</p>
              <p className="mt-1 text-xs text-stone-500">{categoryLabels[item.category]}{item.styleTag ? ` · ${item.styleTag}` : ""}</p>
              <button type="button" onClick={() => void removeItem(item)} disabled={busy} className="mt-3 text-xs text-stone-600 underline underline-offset-2 disabled:opacity-50">Gỡ khỏi catalog</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
