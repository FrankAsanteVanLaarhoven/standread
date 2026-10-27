import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

/**
 * Node by default; the DOM is opted into per file.
 *
 * Most checks read source and build output and want no browser at all. The
 * search bar is the one piece of behaviour that only exists in one — a keyboard
 * shortcut is either bound to a real listener or it is not — so its test asks
 * for jsdom in its own docblock rather than a glob rule here deciding for it.
 */
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  test: {
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    environment: "node",
  },
});
