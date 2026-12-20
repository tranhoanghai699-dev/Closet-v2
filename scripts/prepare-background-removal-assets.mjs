import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const packageDist = join(
  projectRoot,
  "node_modules",
  "@imgly",
  "background-removal",
  "dist",
);
const publicDirectory = join(projectRoot, "public", "imgly-background-removal");
const resources = JSON.parse(
  await readFile(join(packageDist, "resources.json"), "utf8"),
);
const requiredResources = [
  "/models/small",
  "/onnxruntime-web/ort-wasm.wasm",
  "/onnxruntime-web/ort-wasm-simd.wasm",
];
const localResources = {};

await mkdir(publicDirectory, { recursive: true });

for (const resourcePath of requiredResources) {
  const resource = resources[resourcePath];
  if (!resource) {
    throw new Error(`Missing background-removal resource: ${resourcePath}`);
  }

  for (const fileName of Object.keys(resource.chunks)) {
    if (!/^[a-f0-9]{64}$/.test(fileName)) {
      throw new Error(`Unexpected background-removal asset name: ${fileName}`);
    }
    await copyFile(join(packageDist, fileName), join(publicDirectory, fileName));
  }

  localResources[resourcePath] = resource;
}

await writeFile(
  join(publicDirectory, "resources.json"),
  `${JSON.stringify(localResources)}\n`,
);
