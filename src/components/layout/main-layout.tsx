"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/components/auth-gate";
import Header from "@/components/layout/header";
import Sidebar from "@/components/layout/sidebar";

export default function MainLayout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [logoutError, setLogoutError] = useState("");

  useEffect(() => {
    document.documentElement.classList.toggle(
      "dark",
      window.localStorage.getItem("closet-theme") === "dark",
    );
  }, []);

  const handleLogout = async () => {
    setLogoutError("");
    try {
      await logout();
    } catch (error) {
      setLogoutError(error instanceof Error ? error.message : "Không thể đăng xuất.");
    }
  };

  return (
    <div className="min-h-screen lg:flex">
      <Sidebar user={user} open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="min-w-0 flex-1">
        <Header
          pathname={pathname}
          user={user}
          onMenu={() => setSidebarOpen(true)}
          onLogout={handleLogout}
        />
        {logoutError && (
          <p role="alert" className="border-b border-red-200 bg-red-50 px-6 py-2 text-sm text-red-800">
            {logoutError}
          </p>
        )}
        <main className="mx-auto w-full max-w-[1480px] px-5 py-8 sm:px-8 lg:px-10 lg:py-10">
          {children}
        </main>
      </div>
    </div>
  );
}
