import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { pythonExecutable } from "./python";

/**
 * The API process, owned by the test run rather than by the developer.
 *
 * It lives in a module of its own because two separate processes need it:
 * global setup starts and stops it, and a spec restarts it mid-test to prove
 * what survives. They cannot share memory, so the handle is a small control
 * file on disk — the pid, the database URL and the port.
 *
 * Restarting for real, rather than clearing a cache and calling it a restart, is
 * the only way "the connection persisted" means anything. An in-process reset
 * would pass against a server that held everything in memory.
 */

const ROOT = path.resolve(__dirname, "..", "..", "..");
const PY = pythonExecutable();
const CONTROL = path.join(tmpdir(), "nqfin-e2e-api.json");

interface Control {
  pid: number;
  databaseUrl: string;
  dbPath: string;
  port: number;
  workdir: string;
  /** The identifiers the fixture created, so a spec addresses them by name
   *  rather than rediscovering them from a page it has not yet trusted. */
  corpus: Record<string, string>;
}

function readControl(): Control {
  return JSON.parse(readFileSync(CONTROL, "utf8")) as Control;
}

async function waitForHealth(port: number, timeoutMs = 90_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`);
      if (response.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`the API did not become healthy on :${port}`);
}

function launch(databaseUrl: string, port: number, workdir: string): number {
  const child = spawn(
    PY,
    [
      "-m",
      "uvicorn",
      "nqfin.api.server:create",
      "--factory",
      "--host",
      "127.0.0.1",
      "--port",
      String(port),
    ],
    {
      cwd: ROOT,
      env: { ...process.env, NQFIN_DATABASE_URL: databaseUrl },
      stdio: "ignore",
      detached: true,
    },
  );
  child.unref();
  return child.pid!;
}

export async function startApi(port: number): Promise<Control> {
  const workdir = mkdtempSync(path.join(tmpdir(), "nqfin-e2e-"));
  const dbPath = path.join(workdir, "e2e.db");
  const databaseUrl = `sqlite:///${dbPath}`;

  execFileSync(PY, ["-m", "alembic", "upgrade", "head"], {
    cwd: ROOT,
    env: { ...process.env, NQFIN_DATABASE_URL: databaseUrl },
    stdio: "ignore",
  });

  // Seed before the API starts, so the server reconstructs the corpus on boot
  // exactly as it reconstructs anything else — which is also what makes the
  // restart proof meaningful rather than a cache clear.
  const seeded = execFileSync(
    PY,
    [
      "-c",
      [
        "import json, dataclasses",
        "from sqlalchemy import create_engine",
        "from tests.support.seed_intelligence import seed",
        `print(json.dumps(dataclasses.asdict(seed(create_engine("${databaseUrl}")))))`,
      ].join("\n"),
    ],
    {
      cwd: ROOT,
      // Explicit opt-in. The fixture invents players, clubs and sources, and
      // refuses to run without it.
      env: { ...process.env, NQFIN_ALLOW_TEST_FIXTURES: "1" },
      encoding: "utf8",
    },
  );

  const corpus = JSON.parse(seeded.trim()) as Record<string, string>;

  const pid = launch(databaseUrl, port, workdir);
  const control: Control = { pid, databaseUrl, dbPath, port, workdir, corpus };
  writeFileSync(CONTROL, JSON.stringify(control));
  await waitForHealth(port);
  return control;
}

/** Kill the process and start a new one against the same store. */
export async function restartApi(): Promise<void> {
  const control = readControl();
  try {
    process.kill(-control.pid, "SIGTERM");
  } catch {
    // already gone
  }
  await new Promise((r) => setTimeout(r, 1200));

  const pid = launch(control.databaseUrl, control.port, control.workdir);
  writeFileSync(CONTROL, JSON.stringify({ ...control, pid }));
  await waitForHealth(control.port);
}

export function stopApi(): void {
  if (!existsSync(CONTROL)) return;
  const control = readControl();
  try {
    process.kill(-control.pid, "SIGTERM");
  } catch {
    // already gone
  }
  rmSync(control.workdir, { recursive: true, force: true });
  rmSync(CONTROL, { force: true });
}

/** Where the store lives, for the one thing a test cannot get any other way:
 *  seeding a verification digest, because tokens deliberately reach only the
 *  delivery adapter. */
export function databasePath(): string {
  return readControl().dbPath;
}

/** What the fixture seeded. */
export function corpus(): Record<string, string> {
  return readControl().corpus;
}
