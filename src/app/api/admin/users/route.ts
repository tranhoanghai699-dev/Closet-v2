import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2";
import { requireAdmin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { errorResponse } from "@/lib/http";

export const runtime = "nodejs";

interface AdminUserRow extends RowDataPacket {
  id: string;
  email: string;
  fullName: string;
  role: "user" | "admin";
  status: "active" | "disabled";
  createdAt: Date;
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAdmin(request);
    if ("response" in auth) return auth.response;

    const [users] = await getDb().execute<AdminUserRow[]>(
      `SELECT id, email, full_name AS fullName, role, status, created_at AS createdAt
       FROM users ORDER BY created_at DESC LIMIT 100`,
    );
    const response = NextResponse.json({ users });
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
