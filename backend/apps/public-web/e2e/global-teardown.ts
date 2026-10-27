import { stopApi } from "./api-process";

/** Leave nothing running and nothing on disk. */
export default async function globalTeardown(): Promise<void> {
  stopApi();
}
