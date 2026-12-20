import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  attachSessionCookie,
  changePassword,
  requireUser,
  sameOriginFailure,
  verifyPassword,
} from "@/lib/auth";
import { getDb } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import type { RowDataPacket } from "mysql2";
import { passwordSchema } from "@/lib/auth";

export const runtime = "nodejs";

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});

interface PasswordRow extends RowDataPacket {
  passwordHash: string | null;
}

export async function PATCH(request: NextRequest) {
  const originFailure = sameOriginFailure(request);
  if (originFailure) return originFailure;

  try {
    const auth = await requireUser(request);
    if ("response" in auth) return auth.response;

    const body = await request.json().catch(() => undefined);
    if (body === undefined) {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }
    const input = changePasswordSchema.parse(body);
    const [rows] = await getDb().execute<PasswordRow[]>(
      "SELECT password_hash AS passwordHash FROM users WHERE id = ? LIMIT 1",
      [auth.user.id],
    );
    if (!(await verifyPassword(input.currentPassword, rows[0]?.passwordHash ?? null))) {
      return NextResponse.json({ error: "Current password is incorrect." }, { status: 400 });
    }

    const session = await changePassword(auth.user.id, input.newPassword);
    const response = NextResponse.json({ success: true });
    attachSessionCookie(response, session);
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
