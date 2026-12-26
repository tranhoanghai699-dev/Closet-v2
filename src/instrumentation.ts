export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const { ensureTryOnWorker } = await import("@/services/tryOn/queue");
  await ensureTryOnWorker();
  console.info("[TryOn] Background worker started.");
}
