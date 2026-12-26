"use client";

import Image from "next/image";
import Link from "next/link";
import type { AuthUser } from "@/lib/auth-types";

const routeTitles: Record<string, string> = {
  "/": "Tổng quan",
  "/wardrobe": "Tủ đồ",
  "/mix-match": "Mix & Match",
  "/try-on": "Try-On Studio",
  "/search": "Khám phá",
  "/settings": "Cài đặt",
  "/admin/users": "Quản lý tài khoản",
  "/admin/catalog": "Quản lý catalog",
};

export default function Header({
  pathname,
  user,
  menuOpen,
  onMenu,
  onLogout,
}: {
  pathname: string;
  user: AuthUser;
  menuOpen: boolean;
  onMenu: () => void;
  onLogout: () => Promise<void>;
}) {
  const title = routeTitles[pathname] ?? "Closet";
  return (
    <header className="app-header">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          aria-label="Mở menu"
          aria-expanded={menuOpen}
          onClick={onMenu}
          className="app-menu-button shrink-0"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="size-5">
            <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          </svg>
        </button>
        <div className="min-w-0">
          <p className="studio-mono hidden text-[9px] text-[var(--app-muted)] sm:block">Closet / Studio</p>
          <h1 className="truncate text-sm font-semibold tracking-[-0.02em] text-[var(--app-fg)]">{title}</h1>
        </div>
      </div>
      <div className="flex items-center gap-2 sm:gap-4">
        <Link
          href="/search"
          aria-label="Tìm trong catalog"
          className="app-menu-button"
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
            <span className="grid size-[30px] place-items-center rounded-full bg-[var(--app-card)] text-xs font-semibold text-[var(--app-fg)]">
              {user.fullName.trim().slice(0, 1).toUpperCase()}
            </span>
          )}
          <span className="max-w-32 truncate text-xs font-medium text-[var(--app-fg)]">{user.fullName}</span>
        </div>
        <button
          type="button"
          onClick={() => void onLogout()}
          className="rounded-full border border-[var(--app-hairline)] px-3 py-2 text-[11px] font-medium text-[var(--app-fg)] transition-[transform,opacity] duration-300 hover:opacity-70"
        >
          Đăng xuất
        </button>
      </div>
    </header>
  );
}
