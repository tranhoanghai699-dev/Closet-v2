import { NextRequest, NextResponse } from "next/server";
import {
  clearSessionCookie,
  ensureAuthReady,
  getAuthenticatedUser,
  removeSession,
  sameOriginFailure,
} from "@/lib/auth";
import { errorResponse } from "@/lib/http";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request);
    const response = NextResponse.json({ user });
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request: NextRequest) {
  const originFailure = sameOriginFailure(request);
  if (originFailure) return originFailure;

  try {
    await ensureAuthReady();
    await removeSession(request);
    const response = NextResponse.json({ success: true });
    clearSessionCookie(response);
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
