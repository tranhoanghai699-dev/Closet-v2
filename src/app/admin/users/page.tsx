"use client";

import { useRouter } from "next/navigation";
import AdminUserManagement from "@/components/admin-user-management";
import { useAuth } from "@/components/auth-gate";

export default function AdminUsersPage() {
  const { user } = useAuth();
  const router = useRouter();
  if (user.role !== "admin") {
    return (
      <section className="py-12">
        <h2 className="text-xl font-semibold text-stone-900">Không có quyền truy cập</h2>
        <p className="mt-2 text-sm text-stone-600">Trang này chỉ dành cho quản trị viên.</p>
      </section>
    );
  }
  return <AdminUserManagement onBack={() => router.push("/wardrobe")} />;
}
