"use client";

import { createContext, FormEvent, useCallback, useContext, useEffect, useState } from "react";
import MainLayout from "@/components/layout/main-layout";
import type { AuthUser } from "@/lib/auth-types";

type ApiError = { error?: string; details?: string[] };

async function responseError(response: Response) {
  const body = (await response.json().catch(() => ({}))) as ApiError;
  return body.details?.join(" ") || body.error || "Có lỗi xảy ra. Vui lòng thử lại.";
}

export type AuthContextValue = {
  user: AuthUser;
  updateUser: (user: AuthUser) => void;
  logout: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside the authenticated app.");
  return value;
}

export default function AuthGate({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [sessionError, setSessionError] = useState("");

  const refreshSession = useCallback(async () => {
    setCheckingSession(true);
    setSessionError("");
    try {
      const response = await fetch("/api/auth/session", { cache: "no-store" });
      if (!response.ok) throw new Error(await responseError(response));
      const result = (await response.json()) as { user: AuthUser | null };
      setUser(result.user);
    } catch (error) {
      setSessionError(error instanceof Error ? error.message : "Không thể kiểm tra phiên đăng nhập.");
    } finally {
      setCheckingSession(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(refreshSession);
  }, [refreshSession]);

  const logout = async () => {
    const response = await fetch("/api/auth/session", { method: "DELETE" });
    if (!response.ok) throw new Error(await responseError(response));
    setUser(null);
  };

  const changePassword = async (currentPassword: string, newPassword: string) => {
    const response = await fetch("/api/auth/password", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    if (!response.ok) throw new Error(await responseError(response));
  };

  if (checkingSession) {
    return (
      <main className="grid min-h-screen place-items-center px-6">
        <p className="text-sm text-stone-600">Đang kiểm tra phiên đăng nhập...</p>
      </main>
    );
  }

  if (sessionError) {
    return (
      <main className="grid min-h-screen place-items-center px-6">
        <section className="w-full max-w-md">
          <h1 className="text-2xl font-semibold text-stone-900">Không thể kết nối</h1>
          <p role="alert" className="mt-3 text-sm leading-6 text-stone-600">{sessionError}</p>
          <button
            type="button"
            onClick={() => void refreshSession()}
            className="mt-6 rounded-lg bg-stone-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-stone-700"
          >
            Thử lại
          </button>
        </section>
      </main>
    );
  }

  if (!user) return <AuthScreen onAuthenticated={setUser} />;

  return (
    <AuthContext.Provider value={{ user, updateUser: setUser, logout, changePassword }}>
      <MainLayout>{children}</MainLayout>
    </AuthContext.Provider>
  );
}

function AuthScreen({ onAuthenticated }: { onAuthenticated: (user: AuthUser) => void }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setIsSubmitting(true);
    try {
      const response = await fetch(`/api/auth/${mode === "login" ? "login" : "register"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(mode === "register" ? { fullName } : {}),
          email,
          password,
        }),
      });
      if (!response.ok) throw new Error(await responseError(response));
      const result = (await response.json()) as { user: AuthUser };
      onAuthenticated(result.user);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Không thể đăng nhập.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center px-5 py-12">
      <section className="w-full max-w-md">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-stone-500">Closet / Wardrobe</p>
        <h1 className="mt-4 text-3xl font-semibold tracking-tight text-stone-900">
          {mode === "login" ? "Chào mừng trở lại" : "Tạo tài khoản"}
        </h1>
        <p className="mt-2 text-sm leading-6 text-stone-600">
          {mode === "login"
            ? "Đăng nhập để xem và quản lý tủ đồ cá nhân."
            : "Tạo không gian riêng để bắt đầu lưu trang phục của bạn."}
        </p>

        <form onSubmit={handleSubmit} className="mt-8 space-y-4">
          {mode === "register" && (
            <label className="block text-sm font-medium text-stone-700">
              Tên hiển thị
              <input
                autoComplete="name"
                required
                maxLength={120}
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                className="mt-1.5 w-full rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 outline-none focus:border-stone-700 focus:ring-2 focus:ring-stone-200"
              />
            </label>
          )}
          <label className="block text-sm font-medium text-stone-700">
            Email
            <input
              autoComplete="email"
              type="email"
              required
              maxLength={254}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-1.5 w-full rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 outline-none focus:border-stone-700 focus:ring-2 focus:ring-stone-200"
            />
          </label>
          <label className="block text-sm font-medium text-stone-700">
            Mật khẩu
            <input
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              type="password"
              required
              minLength={mode === "login" ? 1 : 12}
              maxLength={128}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="mt-1.5 w-full rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 outline-none focus:border-stone-700 focus:ring-2 focus:ring-stone-200"
            />
            {mode === "register" && (
              <span className="mt-1 block text-xs font-normal text-stone-500">
                Dùng ít nhất 12 ký tự.
              </span>
            )}
          </label>
          {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-lg bg-stone-900 px-4 py-3 text-sm font-medium text-white transition hover:bg-stone-700 disabled:opacity-50"
          >
            {isSubmitting
              ? "Đang xử lý..."
              : mode === "login" ? "Đăng nhập" : "Tạo tài khoản"}
          </button>
        </form>

        <p className="mt-6 text-sm text-stone-600">
          {mode === "login" ? "Chưa có tài khoản?" : "Đã có tài khoản?"}{" "}
          <button
            type="button"
            onClick={() => {
              setMode((current) => current === "login" ? "register" : "login");
              setError("");
            }}
            className="font-semibold text-stone-900 underline underline-offset-4"
          >
            {mode === "login" ? "Đăng ký" : "Đăng nhập"}
          </button>
        </p>
      </section>
    </main>
  );
}
