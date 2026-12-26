import { NextResponse } from "next/server";
import { ZodError } from "zod";

export const errorResponse = (error: unknown) => {
  if (error instanceof ZodError) {
    return NextResponse.json(
      { error: "Invalid request.", details: error.issues.map((issue) => issue.message) },
      { status: 400 },
    );
  }

  if (
    error instanceof Error &&
    (error.message.startsWith("Cloudinary is not configured") ||
      error.message.startsWith("DB_") ||
      error.message.startsWith("INITIAL_ADMIN_") ||
      error.message.startsWith("USE_MOCK_AI") ||
      error.message.startsWith("GEMINI_API_KEY") ||
      error.message.startsWith("TRYON_PROVIDER") ||
      error.message.startsWith("TRYON_STRATEGY") ||
      error.message.startsWith("MOCK_AI_STEP_DELAY_MS") ||
      error.message.startsWith("HF_TOKEN") ||
      error.message.startsWith("HF_SPACE_ID") ||
      error.message.startsWith("No production try-on provider"))
  ) {
    console.error("[API] Missing service configuration:", error.message);
    return NextResponse.json(
      {
        error: error.message.startsWith("GEMINI_API_KEY")
          ? error.message
          : error.message.startsWith("No production try-on provider")
            ? error.message
            : "A required service is not configured correctly.",
      },
      { status: 503 },
    );
  }

  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String(error.code)
      : "";
  const status = ["ECONNREFUSED", "ETIMEDOUT", "ENOTFOUND", "PROTOCOL_CONNECTION_LOST"].includes(
    code,
  )
    ? 503
    : 500;

  console.error("[API] Request failed:", error);
  return NextResponse.json(
    { error: status === 503 ? "A required service is unavailable." : "Request failed." },
    { status },
  );
};
