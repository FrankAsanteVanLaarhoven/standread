import { drizzle } from "drizzle-orm/node-postgres"
import { Pool } from "pg"
import { resolveAuthEnvironment } from "../auth-environment.ts"
import * as schema from "./schema"

// Select and validate credentials before opening any connection.
const configuration = resolveAuthEnvironment(process.env)
export const pool = new Pool(configuration.database)
export const db = drizzle(pool, { schema })
