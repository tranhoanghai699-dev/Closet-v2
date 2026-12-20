import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  attachSessionCookie,
  checkLoginRateLimit,
  createSession,
  ensureAuthReady,
  hashPassword,
  sameOriginFailure,
  verifyPassword,
} from "@/lib/auth";
import { getDb } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import type { AuthUser } from "@/lib/auth-types";
import type { RowDataPacket } from "mysql2";

export const runtime = "nodejs";

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  password: z.string().min(1).max(128),
});

interface LoginUserRow extends RowDataPacket, AuthUser {
  passwordHash: string | null;
  username: string | null;
  avatarUrl: string | null;
}

let dummyPasswordHash: Promise<string> | undefined;

export async function POST(request: NextRequest) {
  const originFailure = sameOriginFailure(request);
  if (originFailure) return originFailure;

  try {
    const body = await request.json().catch(() => undefined);
    if (body === undefined) {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }
    const input = loginSchema.parse(body);
    await ensureAuthReady();

    const initialLimit = await checkLoginRateLimit(input.email);
    if (initialLimit.limited) {
      return NextResponse.json(
        { error: "Too many sign-in attempts. Try again later." },
        { status: 429, headers: { "Retry-After": String(initialLimit.retryAfter) } },
      );
    }

    const [rows] = await getDb().execute<LoginUserRow[]>(
      `SELECT id, email, full_name AS fullName, role, status,
              username, avatar_url AS avatarUrl,
              password_hash AS passwordHash
       FROM users WHERE email = ? LIMIT 1`,
      [input.email],
    );
    const account = rows[0];
    if ((!account || !account.passwordHash) && !dummyPasswordHash) {
      dummyPasswordHash = hashPassword("Closet V2 non-account timing placeholder");
    }
    const encodedHash = account?.passwordHash ?? (await dummyPasswordHash);
    const passwordMatches = await verifyPassword(input.password, encodedHash ?? null);
    const validAccount = Boolean(account && account.status === "active" && passwordMatches);
    const attempt = await checkLoginRateLimit(input.email, validAccount);

    if (!validAccount) {
      return NextResponse.json(
        {
          error: attempt.limited
            ? "Too many sign-in attempts. Try again later."
            : "Email or password is incorrect.",
        },
        {
          status: attempt.limited ? 429 : 401,
          headers: attempt.limited
            ? { "Retry-After": String(attempt.retryAfter) }
            : undefined,
        },
      );
    }

    const session = await createSession(account.id);
    const user: AuthUser = {
      id: account.id,
      email: account.email,
      fullName: account.fullName,
      role: account.role,
      status: account.status,
      username: account.username,
      avatarUrl: account.avatarUrl,
    };
    const response = NextResponse.json({ user });
    attachSessionCookie(response, session);
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
