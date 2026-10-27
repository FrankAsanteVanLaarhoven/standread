import { startApi } from "./api-process";

/** Stand up a real durable API before any browser opens. */
export default async function globalSetup(): Promise<void> {
  const port = Number(process.env.NQFIN_E2E_API_PORT ?? 8123);
  const control = await startApi(port);
  process.env.NQFIN_E2E_DB = control.dbPath;
}
