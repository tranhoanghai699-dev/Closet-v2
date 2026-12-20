"use client";

import Image from "next/image";
import Link from "next/link";
import type { AuthUser } from "@/lib/auth-types";

const routeTitles: Record<string, string> = {
  "/": "Tổng quan",
  "/wardrobe": "Tủ đồ",
  "/mix-match": "Mix & Match",
  "/fitting-room": "Thử đồ realtime",
  "/search": "Khám phá",
  "/settings": "Cài đặt",
  "/admin/users": "Quản lý tài khoản",
  "/admin/catalog": "Quản lý catalog",
};

export default function Header({
  pathname,
  user,
  onMenu,
  onLogout,
}: {
  pathname: string;
  user: AuthUser;
  onMenu: () => void;
  onLogout: () => Promise<void>;
}) {
  const title = routeTitles[pathname] ?? "Closet";
  return (
    <header className="sticky top-0 z-20 flex h-[76px] items-center justify-between border-b border-stone-200 bg-[#f7f5f2]/95 px-5 backdrop-blur sm:px-8">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          aria-label="Mở menu"
          onClick={onMenu}
          className="grid size-10 shrink-0 place-items-center rounded-full text-stone-700 hover:bg-stone-200 lg:hidden"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="size-5">
            <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          </svg>
        </button>
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-stone-500">Closet / Studio</p>
          <h1 className="truncate text-base font-semibold text-stone-900">{title}</h1>
        </div>
      </div>
      <div className="flex items-center gap-2 sm:gap-4">
        <Link
          href="/search"
          aria-label="Tìm trong catalog"
          className="grid size-10 place-items-center rounded-full text-stone-600 hover:bg-stone-200"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="size-5">
            <circle cx="10.8" cy="10.8" r="6.8" stroke="currentColor" strokeWidth="1.7" />
            <path d="m16 16 4 4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          </svg>
        </Link>
        <div className="hidden items-center gap-2 sm:flex">
          {user.avatarUrl ? (
            <Image
              src={user.avatarUrl}
              alt=""
              width={34}
              height={34}
              unoptimized
              className="size-[34px] rounded-full object-cover"
            />
          ) : (
            <span className="grid size-[34px] place-items-center rounded-full bg-stone-200 text-xs font-semibold text-stone-700">
              {user.fullName.trim().slice(0, 1).toUpperCase()}
            </span>
          )}
          <span className="max-w-32 truncate text-sm font-medium text-stone-700">{user.fullName}</span>
        </div>
        <button
          type="button"
          onClick={() => void onLogout()}
          className="rounded-full border border-stone-300 px-3 py-2 text-xs font-medium text-stone-700 transition-colors hover:bg-stone-200"
        >
          Đăng xuất
        </button>
      </div>
    </header>
  );
}
