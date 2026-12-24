import { defineConfig } from "tsdown";

export default defineConfig({
  entry: { index: "src/index.ts", tools: "src/tools.ts" },
  format: "esm",
  platform: "node",
  dts: true,
  clean: true,
});
