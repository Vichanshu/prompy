import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const stub = new URL("./server-only-stub.mjs", import.meta.url).href;
const EXTENSIONS = [".ts", ".tsx", "/index.ts"];

function withExtension(path) {
  for (const extension of EXTENSIONS) {
    if (existsSync(path + extension)) return pathToFileURL(path + extension).href;
  }
  return null;
}

export async function resolve(specifier, context, next) {
  if (specifier === "server-only") return { url: stub, shortCircuit: true };
  // Next.js ships CommonJS entry files; Node's ESM loader needs the extension.
  if (/^next\/(server|headers|navigation)$/.test(specifier)) return next(`${specifier}.js`, context);
  let path = null;
  if (specifier.startsWith("@/")) path = root + specifier.slice(2);
  else if (/^\.\.?\//.test(specifier) && context.parentURL?.includes("/prompy_admin/")) {
    path = fileURLToPath(new URL(specifier, context.parentURL));
  }
  if (path && !/\.\w+$/.test(path)) {
    const url = withExtension(path);
    if (url) return { url, shortCircuit: true };
  }
  return next(specifier, context);
}
