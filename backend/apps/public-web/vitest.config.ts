import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  test: {
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    // Playwright owns e2e/. Two runners over one directory is a race.
    exclude: ["e2e/**", "node_modules/**"],
    environment: "jsdom",

    /**
     * Coverage thresholds, per file, on the code a unit test can actually reach.
     *
     * A single project-wide percentage would be dishonest here. Roughly half
     * this application is Next server components and `server-only` modules that
     * make HTTP calls — vitest neither renders nor executes them, so including
     * them would produce a number that drops whenever somebody adds a page and
     * says nothing about whether the logic is tested.
     *
     * Those files are not ungated; they are gated differently. `next build`
     * proves the pages compile and render, and the workspace is driven end to
     * end against a live backend before release (see the app README). Listed
     * below is the code where a unit test is the right instrument: pure
     * derivation, state mapping, and component behaviour.
     *
     * `perFile` rather than an aggregate, so a well-covered module cannot carry
     * an untested one. The numbers sit just under current coverage so they
     * ratchet: they exist to stop a regression, not as an aspiration. Raise one
     * when the real figure rises; never lower one to make a change pass.
     */
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      include: ["src/lib/**", "src/components/workspace/**"],
      exclude: [
        // Transport types only. No behaviour to cover.
        "src/lib/types.ts",
        // `server-only`: reached over HTTP by the end-to-end run, never by a
        // unit test. Mocking them here would test the mock.
        "src/lib/client.ts",
        "src/lib/actions.ts",
        "src/lib/config.ts",
        // Same category: importing it throws `server-only` before a single
        // assertion runs. What it decides — a tier refusal is not a fault — is
        // proved where it is observable: the end-to-end run drives a refused
        // capability through a real 403, and tests/intelligence-contract.test.ts
        // pins the refusal code it matches on to the router that raises it.
        "src/lib/facade.ts",
        // Also `server-only`: cookie read/write inside a request. Exercised by
        // the sandbox-linking journey in scripts/smoke_web.py, which drives the
        // real consent flow against a running server.
        "src/lib/provider-flow.ts",
        // Presentational shells whose correctness is "does it render", which
        // `next build` and the end-to-end run answer better than a snapshot.
        "src/components/workspace/Dock.tsx",
        "src/components/workspace/shell.tsx",
      ],
      thresholds: {
        perFile: true,
        statements: 80,
        branches: 70,
        functions: 75,
        lines: 80,
      },
    },
  },
});
