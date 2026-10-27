import { boolean, pgTable, text, timestamp } from "drizzle-orm/pg-core"

/* ------------------------------------------------------------------ */
/* Better Auth tables — column names are Better Auth defaults (camelCase). */
/* Do not rename these columns.                                        */
/* ------------------------------------------------------------------ */

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("emailVerified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
})

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expiresAt").notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  ipAddress: text("ipAddress"),
  userAgent: text("userAgent"),
  userId: text("userId")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
})

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("accountId").notNull(),
  providerId: text("providerId").notNull(),
  userId: text("userId")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("accessToken"),
  refreshToken: text("refreshToken"),
  idToken: text("idToken"),
  accessTokenExpiresAt: timestamp("accessTokenExpiresAt"),
  refreshTokenExpiresAt: timestamp("refreshTokenExpiresAt"),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
})

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expiresAt").notNull(),
  createdAt: timestamp("createdAt").defaultNow(),
  updatedAt: timestamp("updatedAt").defaultNow(),
})

/* ------------------------------------------------------------------ */
/* App tables — plain userId column for per-user scoping (no FK by design). */
/* ------------------------------------------------------------------ */

/**
 * One profile per user. Holds the self-declared role and the pre-signup
 * intent answers. `tier` on this row is a preference. The plan the tools
 * use is `standread_seat`.
 */
export const profile = pgTable("profile", {
  id: text("id").primaryKey(),
  userId: text("userId").notNull(),
  // Preference only. Writers in app/actions/profile.ts may store "free".
  tier: text("tier").notNull().default("free"),
  // fan | journalist | pundit | coach | analyst | researcher | governance | player | gamer | club
  role: text("role").notNull().default("fan"),
  orgName: text("orgName"),
  purpose: text("purpose"),
  // JSON-encoded string[] of selected use cases
  useCases: text("useCases"),
  onboardingComplete: boolean("onboardingComplete").notNull().default(false),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
})

/**
 * The plan this server uses for capability gates. One row per user.
 * The account page writes it. The account locks and the shell both read it.
 * It is not `profile.tier` and it is not an NQ-FIN subscription.
 */
export const standreadSeat = pgTable("standread_seat", {
  id: text("id").primaryKey(),
  userId: text("userId").notNull().unique(),
  // "free" | "pro" | "enterprise"
  tier: text("tier").notNull().default("free"),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
})
