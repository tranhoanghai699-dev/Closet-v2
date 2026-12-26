"use client";

import Image from "next/image";
import { ChangeEvent, FormEvent, useEffect, useState } from "react";
import { useAuth } from "@/components/auth-gate";

type Profile = {
  fullName: string;
  email: string;
  username: string | null;
  bio: string | null;
  avatarUrl: string | null;
};

function readError(body: { error?: string; details?: string[] }) {
  return body.details?.join(" ") || body.error || "Đã xảy ra lỗi. Vui lòng thử lại.";
}

export default function SettingsPage() {
  const { user, updateUser, changePassword } = useAuth();
  const [profile, setProfile] = useState<Profile>({
    fullName: user.fullName,
    email: user.email,
    username: user.username ?? null,
    bio: null,
    avatarUrl: user.avatarUrl ?? null,
  });
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    typeof window !== "undefined" && window.localStorage.getItem("closet-theme") === "dark"
      ? "dark"
      : "light",
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/auth/profile", { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const body = await response.json() as { profile?: Profile; error?: string };
        if (!response.ok || !body.profile) throw new Error(body.error ?? "Không thể tải hồ sơ.");
        setProfile(body.profile);
      })
      .catch((loadError: unknown) => {
        if (!(loadError instanceof DOMException && loadError.name === "AbortError")) {
          setError(loadError instanceof Error ? loadError.message : "Không thể tải hồ sơ.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const setField = (field: "fullName" | "username" | "bio", value: string) => {
    setProfile((current) => ({ ...current, [field]: value }));
  };

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/auth/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: profile.fullName,
          username: profile.username ?? "",
          bio: profile.bio ?? "",
        }),
      });
      const body = await response.json() as {
        user?: typeof user;
        error?: string;
        details?: string[];
      };
      if (!response.ok || !body.user) throw new Error(readError(body));
      updateUser({ ...body.user, avatarUrl: profile.avatarUrl });
      setMessage("Đã lưu hồ sơ.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Không thể lưu hồ sơ.");
    } finally {
      setSaving(false);
    }
  };

  const uploadAvatar = async () => {
    if (!file) return;
    setError("");
    setMessage("");
    const formData = new FormData();
    formData.set("avatar", file);
    try {
      const response = await fetch("/api/auth/avatar", { method: "POST", body: formData });
      const body = await response.json() as { avatarUrl?: string; error?: string };
      if (!response.ok || !body.avatarUrl) throw new Error(body.error ?? "Không thể tải ảnh đại diện.");
      setProfile((current) => ({ ...current, avatarUrl: body.avatarUrl ?? null }));
      updateUser({ ...user, avatarUrl: body.avatarUrl });
      setFile(null);
      setMessage("Đã cập nhật ảnh đại diện.");
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Không thể tải ảnh đại diện.");
    }
  };

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0] ?? null;
    event.target.value = "";
    setFile(selected);
  };

  const toggleTheme = (nextTheme: "light" | "dark") => {
    setTheme(nextTheme);
    window.localStorage.setItem("closet-theme", nextTheme);
    document.documentElement.classList.toggle("dark", nextTheme === "dark");
  };

  const submitPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    setPasswordSaving(true);
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setMessage("Đã đổi mật khẩu và làm mới phiên đăng nhập.");
    } catch (passwordError) {
      setError(passwordError instanceof Error ? passwordError.message : "Không thể đổi mật khẩu.");
    } finally {
      setPasswordSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-10">
      <section className="border-b border-stone-200 pb-7">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-stone-500">Tài khoản</p>
        <h2 className="mt-2 text-3xl font-medium tracking-tight text-stone-900">Cài đặt</h2>
        <p className="mt-2 text-sm leading-6 text-stone-600">Cập nhật hồ sơ và tùy chỉnh không gian làm việc của bạn.</p>
      </section>

      {loading ? (
        <p className="text-sm text-stone-500">Đang tải hồ sơ...</p>
      ) : (
        <>
          <section>
            <h3 className="text-base font-semibold text-stone-900">Hồ sơ cá nhân</h3>
            <div className="mt-5 flex flex-wrap items-center gap-5">
              {profile.avatarUrl ? (
                <Image src={profile.avatarUrl} alt="Ảnh đại diện" width={76} height={76} unoptimized className="size-[76px] rounded-full object-cover" />
              ) : (
                <span className="grid size-[76px] place-items-center rounded-full bg-stone-200 text-xl font-medium text-stone-700">
                  {profile.fullName.trim().slice(0, 1).toUpperCase()}
                </span>
              )}
              <div>
                <label className="block text-sm font-medium text-stone-800">
                  Ảnh đại diện
                  <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleFile} className="mt-2 block max-w-full text-xs text-stone-600 file:mr-3 file:rounded-full file:border-0 file:bg-stone-200 file:px-3 file:py-2 file:text-xs file:font-medium file:text-stone-800" />
                </label>
                <div className="mt-2 flex items-center gap-3">
                  <span className="text-xs text-stone-500">PNG, JPG hoặc WebP · tối đa 5 MB</span>
                  {file && <button type="button" onClick={() => void uploadAvatar()} className="text-xs font-medium text-stone-900 underline underline-offset-2">Tải lên</button>}
                </div>
              </div>
            </div>
            <form onSubmit={saveProfile} className="mt-7 space-y-4">
              <label className="block text-sm font-medium text-stone-700">
                Tên hiển thị
                <input required maxLength={120} value={profile.fullName} onChange={(event) => setField("fullName", event.target.value)} className="mt-1.5 w-full rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-stone-700" />
              </label>
              <label className="block text-sm font-medium text-stone-700">
                Tên người dùng
                <input maxLength={30} pattern="[a-zA-Z0-9_]*" value={profile.username ?? ""} onChange={(event) => setField("username", event.target.value)} placeholder="username" className="mt-1.5 w-full rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-stone-700" />
              </label>
              <label className="block text-sm font-medium text-stone-700">
                Giới thiệu
                <textarea maxLength={280} rows={3} value={profile.bio ?? ""} onChange={(event) => setField("bio", event.target.value)} className="mt-1.5 w-full resize-y rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-stone-700" />
              </label>
              <div>
                <p className="text-sm font-medium text-stone-700">Email</p>
                <p className="mt-1.5 text-sm text-stone-500">{profile.email}</p>
              </div>
              <button type="submit" disabled={saving} className="rounded-full bg-stone-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-50">
                {saving ? "Đang lưu..." : "Lưu hồ sơ"}
              </button>
            </form>
          </section>

          <form onSubmit={submitPassword} className="border-t border-stone-200 pt-8">
            <h3 className="text-base font-semibold text-stone-900">Bảo mật</h3>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-medium text-stone-700">
                Mật khẩu hiện tại
                <input type="password" autoComplete="current-password" required maxLength={128} value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} className="mt-1.5 w-full rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-stone-700" />
              </label>
              <label className="block text-sm font-medium text-stone-700">
                Mật khẩu mới
                <input type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} className="mt-1.5 w-full rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-stone-700" />
              </label>
            </div>
            <button type="submit" disabled={passwordSaving} className="mt-5 rounded-full border border-stone-300 px-5 py-2.5 text-sm font-medium text-stone-800 hover:bg-stone-100 disabled:opacity-50">
              {passwordSaving ? "Đang cập nhật..." : "Đổi mật khẩu"}
            </button>
          </form>

          <section className="border-t border-stone-200 pt-8">
            <h3 className="text-base font-semibold text-stone-900">Giao diện</h3>
            <p className="mt-1 text-sm text-stone-600">Chọn LIGHT EDITORIAL hoặc DARK STUDIO cho toàn bộ không gian Closet.</p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                aria-pressed={theme === "light"}
                onClick={() => toggleTheme("light")}
                className={`rounded-full px-4 py-2 text-xs font-medium ${
                  theme === "light" ? "bg-stone-900 text-white" : "border border-stone-300 text-stone-700 hover:bg-stone-100"
                }`}
              >
                LIGHT EDITORIAL
              </button>
              <button
                type="button"
                aria-pressed={theme === "dark"}
                onClick={() => toggleTheme("dark")}
                className={`rounded-full px-4 py-2 text-xs font-medium ${
                  theme === "dark" ? "bg-stone-900 text-white" : "border border-stone-300 text-stone-700 hover:bg-stone-100"
                }`}
              >
                DARK STUDIO
              </button>
            </div>
          </section>
        </>
      )}

      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      {message && <p role="status" className="text-sm text-stone-700">{message}</p>}
    </div>
  );
}
