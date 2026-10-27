import { pool } from "@/lib/db"
import { resolveAuthEnvironment } from "@/lib/auth-environment"
import { createStandreadAuth } from "./auth-factory.ts"

const configuration = resolveAuthEnvironment(process.env)
export const isAuthConfigured = configuration.configured

export const auth = createStandreadAuth(configuration, pool)
