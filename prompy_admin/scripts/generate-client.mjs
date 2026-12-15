// Generates the Prisma client from the main app's schema, the one source of
// truth for the database (../prompy/prisma/schema.prisma). The copy is written
// to prompy_admin/prisma/, the same depth as the original, so the schema's
// relative `output` ("../lib/generated/prisma") lands in prompy_admin/lib
// instead of prompy/lib. The output line is still set explicitly, in case the
// app changes it. This package never runs migrations.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = resolve(root, "../prompy/prisma/schema.prisma");
const target = resolve(root, "prisma/.schema.generated.prisma");

const schema = readFileSync(source, "utf8");
const outputLine = /^(\s*output\s*=\s*)"[^"]*"/m;
const rewritten = schema.replace(outputLine, '$1"../lib/generated/prisma"');
if (!outputLine.test(schema)) {
  console.error("generate-client: could not find the generator output line in the app schema.");
  process.exit(1);
}
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, rewritten);

const result = spawnSync(
  process.execPath,
  [resolve(root, "node_modules/prisma/build/index.js"), "generate", "--schema", target],
  { cwd: root, stdio: "inherit", env: { ...process.env, PRISMA_HIDE_UPDATE_MESSAGE: "1" } },
);
process.exit(result.status ?? 1);
