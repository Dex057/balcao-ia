import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({ resolve: { alias: { "@": path.resolve(".") } }, test: { testTimeout: 30_000 } });
