import type { ITryOnProvider } from "@/services/tryOn/types";
import { GeminiTryOnProvider } from "@/services/tryOn/gemini-provider";
import { HuggingFaceTryOnProvider } from "@/services/tryOn/huggingface-provider";
import { MockTryOnProvider } from "@/services/tryOn/mock-provider";

export { resolveTryOnStrategy } from "@/services/tryOn/mock-provider";

export type TryOnProviderName = "mock" | "gemini" | "huggingface";

export function resolveTryOnProviderName(): TryOnProviderName {
  const configuredProvider = process.env.TRYON_PROVIDER?.trim().toLowerCase();
  if (configuredProvider) {
    if (
      configuredProvider === "mock" ||
      configuredProvider === "gemini" ||
      configuredProvider === "huggingface"
    ) {
      return configuredProvider;
    }
    throw new Error("TRYON_PROVIDER must be mock, gemini, or huggingface.");
  }

  const mockSetting = process.env.USE_MOCK_AI ?? "true";
  if (mockSetting !== "true" && mockSetting !== "false") {
    throw new Error("USE_MOCK_AI must be true or false.");
  }
  return mockSetting === "true" ? "mock" : "gemini";
}

export function createTryOnProvider(): ITryOnProvider {
  const providerName = resolveTryOnProviderName();
  if (providerName === "huggingface") {
    return new HuggingFaceTryOnProvider();
  }
  if (providerName === "gemini") {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY must be configured on the server when TRYON_PROVIDER=gemini.");
    }
    return new GeminiTryOnProvider(apiKey);
  }

  const configuredDelay = Number(process.env.MOCK_AI_STEP_DELAY_MS ?? 1200);
  if (!Number.isInteger(configuredDelay) || configuredDelay < 100 || configuredDelay > 30_000) {
    throw new Error("MOCK_AI_STEP_DELAY_MS must be between 100 and 30000.");
  }
  return new MockTryOnProvider(configuredDelay);
}
