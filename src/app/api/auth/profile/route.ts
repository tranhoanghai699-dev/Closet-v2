import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import type { RowDataPacket } from "mysql2";
import { requireUser, sameOriginFailure } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { errorResponse } from "@/lib/http";

export const runtime = "nodejs";

const profileSchema = z.object({
  fullName: z.string().trim().min(1).max(120),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .max(30)
    .regex(/^[a-z0-9_]*$/, "Username can contain only letters, numbers, and underscores.")
    .transform((value) => value || null),
  bio: z.string().trim().max(280),
});

interface ProfileRow extends RowDataPacket {
  id: string;
  email: string;
  fullName: string;
  username: string | null;
  bio: string | null;
  avatarUrl: string | null;
  role: "user" | "admin";
  status: "active" | "disabled";
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireUser(request);
    if ("response" in auth) return auth.response;

    const [rows] = await getDb().execute<ProfileRow[]>(
      `SELECT id, email, full_name AS fullName, username, bio,
              avatar_url AS avatarUrl, role, status
       FROM users WHERE id = ? LIMIT 1`,
      [auth.user.id],
    );
    if (!rows[0]) {
      return NextResponse.json({ error: "Profile not found." }, { status: 404 });
    }

    const response = NextResponse.json({ profile: rows[0] });
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const originFailure = sameOriginFailure(request);
    if (originFailure) return originFailure;
    const auth = await requireUser(request);
    if ("response" in auth) return auth.response;

    const body = await request.json().catch(() => undefined);
    if (body === undefined) {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }
    const profile = profileSchema.parse(body);
    await getDb().execute(
      "UPDATE users SET full_name = ?, username = ?, bio = ? WHERE id = ?",
      [profile.fullName, profile.username, profile.bio || null, auth.user.id],
    );

    const response = NextResponse.json({
      user: {
        ...auth.user,
        fullName: profile.fullName,
        username: profile.username,
      },
    });
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String(error.code)
        : "";
    if (code === "ER_DUP_ENTRY") {
      return NextResponse.json({ error: "That username is already in use." }, { status: 409 });
    }
    return errorResponse(error);
  }
}
