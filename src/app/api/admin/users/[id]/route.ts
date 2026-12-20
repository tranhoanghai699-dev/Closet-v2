import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import type { RowDataPacket } from "mysql2";
import { requireAdmin, sameOriginFailure } from "@/lib/auth";
import type { UserRole, AccountStatus } from "@/lib/auth-types";
import { getDb } from "@/lib/db";
import { errorResponse } from "@/lib/http";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

const updateUserSchema = z
  .object({
    role: z.enum(["user", "admin"]).optional(),
    status: z.enum(["active", "disabled"]).optional(),
  })
  .refine((value) => value.role !== undefined || value.status !== undefined, {
    message: "Choose a role or account status to update.",
  });

interface TargetUserRow extends RowDataPacket {
  id: string;
  role: UserRole;
  status: AccountStatus;
}

interface IdRow extends RowDataPacket {
  id: string;
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const originFailure = sameOriginFailure(request);
    if (originFailure) return originFailure;
    const auth = await requireAdmin(request);
    if ("response" in auth) return auth.response;

    const { id } = await context.params;
    const body = await request.json().catch(() => undefined);
    if (body === undefined) {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }
    const updates = updateUserSchema.parse(body);
    const connection = await getDb().getConnection();

    try {
      await connection.beginTransaction();
      const [admins] = await connection.execute<IdRow[]>(
        "SELECT id FROM users WHERE role = 'admin' AND status = 'active' FOR UPDATE",
      );
      const [targets] = await connection.execute<TargetUserRow[]>(
        "SELECT id, role, status FROM users WHERE id = ? LIMIT 1 FOR UPDATE",
        [id],
      );
      const target = targets[0];
      if (!target) {
        await connection.rollback();
        return NextResponse.json({ error: "User not found." }, { status: 404 });
      }

      const nextRole = updates.role ?? target.role;
      const nextStatus = updates.status ?? target.status;
      if (
        target.id === auth.user.id &&
        (nextRole !== target.role || nextStatus !== target.status)
      ) {
        await connection.rollback();
        return NextResponse.json(
          { error: "You cannot change your own role or disable your own account." },
          { status: 400 },
        );
      }
      if (
        target.role === "admin" &&
        target.status === "active" &&
        (nextRole !== "admin" || nextStatus !== "active") &&
        admins.length <= 1
      ) {
        await connection.rollback();
        return NextResponse.json(
          { error: "At least one active administrator must remain." },
          { status: 409 },
        );
      }

      await connection.execute(
        "UPDATE users SET role = ?, status = ? WHERE id = ?",
        [nextRole, nextStatus, id],
      );
      if (nextStatus === "disabled") {
        await connection.execute("DELETE FROM auth_sessions WHERE user_id = ?", [id]);
      }
      await connection.commit();
      return NextResponse.json({ success: true, role: nextRole, status: nextStatus });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  } catch (error) {
    return errorResponse(error);
  }
}
