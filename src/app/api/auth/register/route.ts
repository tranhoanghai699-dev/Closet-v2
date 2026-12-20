import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  attachSessionCookie,
  createSession,
  ensureAuthReady,
  fullNameSchema,
  hashPassword,
  passwordSchema,
  sameOriginFailure,
} from "@/lib/auth";
import type { AuthUser } from "@/lib/auth-types";
import { getDb } from "@/lib/db";
import { errorResponse } from "@/lib/http";

export const runtime = "nodejs";

const registerSchema = z.object({
  fullName: fullNameSchema,
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  password: passwordSchema,
});

export async function POST(request: NextRequest) {
  const originFailure = sameOriginFailure(request);
  if (originFailure) return originFailure;

  try {
    const body = await request.json().catch(() => undefined);
    if (body === undefined) {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }
    const input = registerSchema.parse(body);
    await ensureAuthReady();

    const id = randomUUID();
    const passwordHash = await hashPassword(input.password);
    await getDb().execute(
      `INSERT INTO users (id, email, full_name, password_hash, role, status)
       VALUES (?, ?, ?, ?, 'user', 'active')`,
      [id, input.email, input.fullName, passwordHash],
    );
    const session = await createSession(id);
    const user: AuthUser = {
      id,
      email: input.email,
      fullName: input.fullName,
      role: "user",
      status: "active",
      username: null,
      avatarUrl: null,
    };
    const response = NextResponse.json({ user }, { status: 201 });
    attachSessionCookie(response, session);
    return response;
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String(error.code)
        : "";
    if (code === "ER_DUP_ENTRY") {
      return NextResponse.json({ error: "An account with that email already exists." }, { status: 409 });
    }
    return errorResponse(error);
  }
}
