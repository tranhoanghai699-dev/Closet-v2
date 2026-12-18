import { NextResponse } from "next/server";
import { ZodError } from "zod";

export const errorResponse = (error: unknown) => {
  if (error instanceof ZodError) {
    return NextResponse.json(
      { error: "Invalid request.", details: error.issues.map((issue) => issue.message) },
      { status: 400 },
    );
  }

  if (error instanceof Error && error.message.startsWith("WARDROBE_USER_ID")) {
    console.error("[API] Invalid wardrobe user configuration:", error.message);
    return NextResponse.json(
      { error: "Server configuration error." },
      { status: 500 },
    );
  }

  if (
    error instanceof Error &&
    (error.message.startsWith("Cloudinary is not configured") ||
      error.message.startsWith("DB_"))
  ) {
    console.error("[API] Missing service configuration:", error.message);
    return NextResponse.json(
      { error: "Image storage or database is not configured." },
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
