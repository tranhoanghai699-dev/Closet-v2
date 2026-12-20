"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { AuthUser } from "@/lib/auth-types";

const primaryNavigation = [
  { href: "/", label: "Trang chủ", short: "01" },
  { href: "/wardrobe", label: "Tủ đồ", short: "02" },
  { href: "/mix-match", label: "Mix & Match", short: "03" },
  { href: "/fitting-room", label: "Thử đồ realtime", short: "04" },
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

  const navigationLink = (item: { href: string; label: string; short: string }) => {
    const active = pathname === item.href || (item.href !== "/" && pathname.startsWith(`${item.href}/`));
    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={onClose}
        aria-current={active ? "page" : undefined}
        className={`flex items-center gap-3 border-l-[5px] px-4 py-3 text-sm transition-colors ${
          active
            ? "border-stone-900 bg-stone-100 text-stone-950"
            : "border-transparent text-stone-600 hover:bg-stone-100 hover:text-stone-900"
        }`}
      >
        <span className="w-7 text-[10px] font-semibold tracking-wider text-stone-400">{item.short}</span>
        <span className="font-medium">{item.label}</span>
      </Link>
    );
  };

  return (
    <>
      {open && (
        <button
          type="button"
          aria-label="Đóng menu"
          className="fixed inset-0 z-30 bg-stone-950/30 lg:hidden"
          onClick={onClose}
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[min(82vw,280px)] flex-col border-r border-stone-200 bg-[#f7f5f2] transition-transform lg:sticky lg:top-0 lg:h-screen lg:w-64 lg:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="border-b border-stone-200 px-6 py-7">
          <Link href="/" onClick={onClose} className="inline-flex items-center gap-3">
            <span className="grid size-9 place-items-center rounded-full bg-stone-900 text-xs font-semibold tracking-widest text-white">
              C
            </span>
            <span>
              <span className="block text-sm font-semibold tracking-wide text-stone-900">CLOSET</span>
              <span className="mt-0.5 block text-[10px] uppercase tracking-[0.18em] text-stone-500">
                Wardrobe studio
              </span>
            </span>
          </Link>
        </div>

        <nav aria-label="Điều hướng chính" className="flex-1 space-y-1 px-3 py-6">
          <p className="px-4 pb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-stone-400">
            Không gian của bạn
          </p>
          {primaryNavigation.map(navigationLink)}
          {user.role === "admin" && (
            <div className="mt-8 border-t border-stone-200 pt-5">
              <p className="px-4 pb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-stone-400">
                Quản trị
              </p>
              {adminNavigation.map(navigationLink)}
            </div>
          )}
        </nav>

        <div className="border-t border-stone-200 px-6 py-5">
          <p className="truncate text-sm font-medium text-stone-800">{user.fullName}</p>
          <p className="mt-1 truncate text-xs text-stone-500">{user.email}</p>
        </div>
      </aside>
    </>
  );
}
