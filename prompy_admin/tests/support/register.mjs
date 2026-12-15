// Loaded with `node --import`. Lets Node's built-in test runner import the
// app's TypeScript: "@/..." paths, extensionless imports, and `server-only`.
import { register } from "node:module";

register("./resolve-hooks.mjs", import.meta.url);
