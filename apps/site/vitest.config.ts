import { readFileSync } from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vitest/config";

function markdownRaw(): Plugin {
  return {
    name: "markdown-raw",
    enforce: "pre",
    load(id) {
      const file = id.split("?")[0];
      if (!file.endsWith(".md")) return null;
      return `export default ${JSON.stringify(readFileSync(file, "utf8"))};\n`;
    },
  };
}

export default defineConfig({
  plugins: [markdownRaw()],
  esbuild: { jsx: "automatic" },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    fileParallelism: false,
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "src") },
  },
});
