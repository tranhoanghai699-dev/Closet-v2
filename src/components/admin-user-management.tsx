"use client";

import { useCallback, useEffect, useState } from "react";
import type { AccountStatus, UserRole } from "@/lib/auth-types";

type AdminUser = {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  status: AccountStatus;
  createdAt: string;
};

type ApiError = { error?: string; details?: string[] };

async function responseError(response: Response) {
  const body = (await response.json().catch(() => ({}))) as ApiError;
  return body.details?.join(" ") || body.error || "Không thể hoàn tất yêu cầu.";
}

export default function AdminUserManagement({ onBack }: { onBack: () => void }) {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState("");

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/users", { cache: "no-store" });
      if (!response.ok) throw new Error(await responseError(response));
      const result = (await response.json()) as { users: AdminUser[] };
      setUsers(result.users);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Không thể tải danh sách.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadUsers();
    });
    return () => {
      active = false;
    };
  }, [loadUsers]);

  const updateUser = async (
    user: AdminUser,
    patch: Partial<Pick<AdminUser, "role" | "status">>,
  ) => {
    setUpdatingId(user.id);
    setError("");
    try {
      const response = await fetch(`/api/admin/users/${user.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!response.ok) throw new Error(await responseError(response));
      await loadUsers();
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Không thể cập nhật tài khoản.");
    } finally {
      setUpdatingId("");
    }
  };

  return (
    <div className="mx-auto max-w-5xl py-2">
      <header className="flex flex-col gap-5 border-b border-stone-200 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-stone-500">Closet / Admin</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-stone-900">Quản lý tài khoản</h1>
          <p className="mt-2 text-sm text-stone-600">Cấp quyền quản trị hoặc khóa quyền truy cập.</p>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="w-fit rounded-lg border border-stone-300 px-4 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-100"
        >
          Quay lại tủ đồ
        </button>
      </header>

      {error && (
        <div role="alert" className="mt-6 flex items-center justify-between gap-4 text-sm text-red-800">
          <p>{error}</p>
          <button type="button" onClick={() => void loadUsers()} className="font-semibold underline">Thử lại</button>
        </div>
      )}
      {loading ? (
        <p className="py-12 text-sm text-stone-600">Đang tải tài khoản...</p>
      ) : users.length === 0 ? (
        <p className="py-12 text-sm text-stone-600">Chưa có tài khoản.</p>
      ) : (
        <div className="mt-6 overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-stone-300 text-xs uppercase tracking-wide text-stone-500">
                <th scope="col" className="py-3 pr-4 font-medium">Tài khoản</th>
                <th scope="col" className="py-3 pr-4 font-medium">Vai trò</th>
                <th scope="col" className="py-3 pr-4 font-medium">Trạng thái</th>
                <th scope="col" className="py-3 font-medium">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id} className="border-b border-stone-200">
                  <td className="py-4 pr-4">
                    <p className="font-medium text-stone-900">{user.fullName}</p>
                    <p className="mt-1 text-xs text-stone-600">{user.email}</p>
                  </td>
                  <td className="py-4 pr-4 text-stone-700">{user.role === "admin" ? "Quản trị viên" : "Thành viên"}</td>
                  <td className="py-4 pr-4 text-stone-700">{user.status === "active" ? "Đang hoạt động" : "Đã khóa"}</td>
                  <td className="py-4">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={updatingId === user.id}
                        onClick={() => void updateUser(user, { role: user.role === "admin" ? "user" : "admin" })}
                        className="rounded-md border border-stone-300 px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50"
                      >
                        {user.role === "admin" ? "Bỏ quyền admin" : "Cấp quyền admin"}
                      </button>
                      <button
                        type="button"
                        disabled={updatingId === user.id}
                        onClick={() => void updateUser(user, { status: user.status === "active" ? "disabled" : "active" })}
                        className="rounded-md border border-stone-300 px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50"
                      >
                        {user.status === "active" ? "Khóa" : "Mở khóa"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-4 text-xs text-stone-500">Hiển thị tối đa 100 tài khoản mới nhất.</p>
        </div>
      )}
    </div>
  );
}
