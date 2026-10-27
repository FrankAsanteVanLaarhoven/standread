import { existsSync } from "node:fs";
import path from "node:path";

/**
 * Which Python the browser journeys drive the API with.
 *
 * One resolver, because there were four copies of the same expression and they
 * all failed the same way: `NQFIN_PY ?? <root>/.venv/bin/python`, spawned
 * without checking, producing `spawnSync ENOENT` from inside a helper. CI never
 * created `.venv` — it installed into the runner's system interpreter — so
 * every browser journey died on a message that named neither the missing
 * directory nor the variable that would have fixed it.
 *
 * **Resolved and validated, never guessed.** There is deliberately no fallback
 * to `python3` or to whatever is first on `PATH`: an interpreter that happens
 * to be present is not the one the project's dependencies were installed into,
 * and a journey that runs against the wrong environment fails in ways that look
 * like product defects. Missing is better than arbitrary, provided missing says
 * so.
 */
export function pythonExecutable(): string {
  const root = path.resolve(__dirname, "..", "..", "..");
  const configured = process.env.NQFIN_PY;
  const resolved = configured ?? path.join(root, ".venv", "bin", "python");

  if (!existsSync(resolved)) {
    const source = configured ? "NQFIN_PY" : "the default project virtualenv";
    throw new Error(
      `The browser journeys need a Python interpreter with this project installed.\n` +
        `  ${source} points at: ${resolved}\n` +
        `  ...which does not exist.\n\n` +
        `Create it:      python -m venv .venv && .venv/bin/python -m pip install -e ".[dev]"\n` +
        `Or point at it: NQFIN_PY=/path/to/python npx playwright test\n\n` +
        `No fallback to a system interpreter is attempted: the dependencies would ` +
        `not be there, and the resulting failures would read as product defects.`,
    );
  }
  return resolved;
}
