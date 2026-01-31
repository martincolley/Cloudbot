import { sqliteTable, text, integer, real } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: text("id").primaryKey(), // nanoid
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  plan: text("plan").notNull().default("free"), // free | pro | enterprise
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
});

export const agents = sqliteTable("agents", {
  id: text("id").primaryKey(), // nanoid — this IS the DO name
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  name: text("name").notNull(), // human-friendly label
  purpose: text("purpose").notNull(), // the agent's mission
  systemPrompt: text("system_prompt"), // custom system prompt
  model: text("model").notNull().default("gpt-4o"), // preferred LLM
  status: text("status").notNull().default("idle"), // idle | active | paused | dormant | error
  config: text("config", { mode: "json" }), // JSON: { maxCyclesPerDay, memoryRetention, ... }
  totalCycles: integer("total_cycles").default(0),
  totalTokens: integer("total_tokens").default(0),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
  lastActiveAt: integer("last_active_at", { mode: "timestamp" }),
});

export const agentLogs = sqliteTable("agent_logs", {
  id: text("id").primaryKey(),
  agentId: text("agent_id")
    .notNull()
    .references(() => agents.id),
  cycle: integer("cycle").notNull(),
  action: text("action").notNull(), // think | act | remember | sandbox | error
  summary: text("summary").notNull(), // one-line description
  detail: text("detail", { mode: "json" }), // full structured log
  tokensUsed: integer("tokens_used").default(0),
  durationMs: integer("duration_ms"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
});

export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(), // session token
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
});

// Type exports for use throughout the app
export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Agent = typeof agents.$inferSelect;
export type NewAgent = typeof agents.$inferInsert;
export type AgentLog = typeof agentLogs.$inferSelect;
export type NewAgentLog = typeof agentLogs.$inferInsert;
export type Session = typeof sessions.$inferSelect;
export type NewSession = typeof sessions.$inferInsert;
