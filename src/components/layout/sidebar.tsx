"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import type { AuthUser } from "@/lib/auth-types";

const primaryNavigation = [
  { href: "/", label: "Trang chủ", short: "01" },
  { href: "/wardrobe", label: "Tủ đồ", short: "02" },
  { href: "/mix-match", label: "Mix & Match", short: "03" },
  { href: "/try-on", label: "Try-On Studio", short: "04" },
  { href: "/search", label: "Khám phá", short: "05" },
  { href: "/settings", label: "Cài đặt", short: "06" },
];

const adminNavigation = [
  { href: "/admin/users", label: "Tài khoản", short: "A1" },
  { href: "/admin/catalog", label: "Catalog", short: "A2" },
];

export default function Sidebar({
  user,
  open,
  onClose,
}: {
  user: AuthUser;
  open: boolean;
  onClose: () => void;
}) {
  const pathname = usePathname();

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [open, onClose]);

  const navigationLink = (item: { href: string; label: string; short: string }) => {
    const active = pathname === item.href || (item.href !== "/" && pathname.startsWith(`${item.href}/`));
    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={onClose}
        aria-current={active ? "page" : undefined}
        className="app-nav-link flex items-center gap-3 px-4 py-3 text-sm"
      >
        <span className="w-7 text-[10px] font-semibold tracking-wider text-stone-400">{item.short}</span>
        <span className="font-medium">{item.label}</span>
      </Link>
    );
  };

  return (
    <>
      <button
        type="button"
        aria-label="Đóng menu"
        aria-hidden={!open}
        tabIndex={open ? 0 : -1}
        className={`fixed inset-0 z-30 bg-black/35 backdrop-blur-[2px] transition-opacity duration-300 ${
          open ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
        onClick={onClose}
      />
      <aside
        aria-label="Menu điều hướng"
        aria-hidden={!open}
        inert={!open}
        className={`app-sidebar fixed inset-y-0 left-0 z-40 flex w-[min(84vw,320px)] flex-col border-r transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="border-b border-[var(--app-hairline)] px-6 py-6">
          <Link href="/" onClick={onClose} className="inline-flex items-center gap-3">
            <span className="grid size-9 place-items-center rounded-full bg-[var(--app-cta-bg)] text-xs font-semibold tracking-widest text-[var(--app-cta-fg)]">
              C
            </span>
            <span>
              <span className="block text-sm font-semibold tracking-wide text-[var(--app-fg)]">CLOSET</span>
              <span className="mt-0.5 block text-[10px] uppercase tracking-[0.18em] text-[var(--app-muted)]">
                Wardrobe studio
              </span>
            </span>
          </Link>
        </div>

        <nav aria-label="Điều hướng chính" className="studio-scroll flex-1 space-y-1 overflow-y-auto px-3 py-6">
          <p className="studio-mono px-4 pb-2 text-[9px] text-[var(--app-muted)]">
            Không gian của bạn
          </p>
          {primaryNavigation.map(navigationLink)}
          {user.role === "admin" && (
            <div className="mt-8 border-t border-[var(--app-hairline)] pt-5">
              <p className="studio-mono px-4 pb-2 text-[9px] text-[var(--app-muted)]">
                Quản trị
              </p>
              {adminNavigation.map(navigationLink)}
            </div>
          )}
        </nav>

        <div className="border-t border-[var(--app-hairline)] px-6 py-5">
          <p className="truncate text-sm font-medium text-[var(--app-fg)]">{user.fullName}</p>
          <p className="mt-1 truncate text-xs text-[var(--app-muted)]">{user.email}</p>
        </div>
      </aside>
    </>
  );
}
