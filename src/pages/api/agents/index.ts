import type { APIRoute } from "astro";
import { nanoid } from "nanoid";
import { eq } from "drizzle-orm";
import { db, agents } from "@/lib/db";
import { initAgent, type AgentConfig } from "@/lib/agent-client";

const PLAN_LIMITS: Record<string, number> = {
  free: 1,
  pro: 5,
  enterprise: 25,
};

const DEFAULT_CONFIG: Record<string, Partial<AgentConfig>> = {
  free: {
    maxCyclesPerDay: 50,
    memoryRetentionDays: 7,
    alarmIntervalMs: 60_000, // 1 minute
    adaptiveScheduling: false,
    allowSandbox: false,
  },
  pro: {
    maxCyclesPerDay: 500,
    memoryRetentionDays: 30,
    alarmIntervalMs: 30_000, // 30 seconds
    adaptiveScheduling: true,
    allowSandbox: true,
  },
  enterprise: {
    maxCyclesPerDay: 2000,
    memoryRetentionDays: 90,
    alarmIntervalMs: 10_000, // 10 seconds
    adaptiveScheduling: true,
    allowSandbox: true,
  },
};

// GET: List all agents for the current user
export const GET: APIRoute = async ({ locals }) => {
  const session = locals.session;
  if (!session) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const runtime = locals.runtime as { env: Env };
  const { env } = runtime;
  const database = db(env.DB);

  try {
    const userAgents = await database.query.agents.findMany({
      where: eq(agents.userId, session.userId),
      orderBy: (agents, { desc }) => [desc(agents.createdAt)],
    });

    return Response.json({ agents: userAgents });
  } catch (error) {
    console.error("List agents error:", error);
    return Response.json({ error: "Failed to list agents" }, { status: 500 });
  }
};

// POST: Create a new agent
export const POST: APIRoute = async ({ request, locals }) => {
  const session = locals.session;
  if (!session) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const runtime = locals.runtime as { env: Env };
  const { env } = runtime;
  const database = db(env.DB);

  try {
    const { name, purpose, systemPrompt, model, config: userConfig } = await request.json();

    // Validate required fields
    if (!name || !purpose) {
      return Response.json(
        { error: "Name and purpose are required" },
        { status: 400 }
      );
    }

    // Check agent limit based on plan
    const existingAgents = await database.query.agents.findMany({
      where: eq(agents.userId, session.userId),
    });

    const limit = PLAN_LIMITS[session.plan] || 1;
    if (existingAgents.length >= limit) {
      return Response.json(
        {
          error: "agent_limit_reached",
          message: `Your ${session.plan} plan allows ${limit} agent${limit > 1 ? "s" : ""}. Upgrade to create more.`,
        },
        { status: 403 }
      );
    }

    // Generate agent ID
    const agentId = nanoid(12);

    // Merge default config with user config
    const planDefaults = DEFAULT_CONFIG[session.plan] || DEFAULT_CONFIG.free;
    const finalConfig: AgentConfig = {
      maxCyclesPerDay: planDefaults.maxCyclesPerDay!,
      memoryRetentionDays: planDefaults.memoryRetentionDays!,
      alarmIntervalMs: planDefaults.alarmIntervalMs!,
      adaptiveScheduling: planDefaults.adaptiveScheduling!,
      allowSandbox: planDefaults.allowSandbox!,
      ...userConfig,
    };

    // Insert into D1
    await database.insert(agents).values({
      id: agentId,
      userId: session.userId,
      name,
      purpose,
      systemPrompt: systemPrompt || null,
      model: model || "gpt-4o",
      status: "active",
      config: JSON.stringify(finalConfig),
      totalCycles: 0,
      totalTokens: 0,
      createdAt: new Date(),
    });

    // Initialize the Durable Object
    await initAgent(
      agentId,
      {
        goal: purpose,
        systemPrompt: systemPrompt || "",
        model: model || "gpt-4o",
        config: finalConfig,
      },
      env.AGENT_BRAIN
    );

    return Response.json(
      { agentId, status: "created" },
      { status: 201 }
    );
  } catch (error) {
    console.error("Create agent error:", error);
    return Response.json({ error: "Failed to create agent" }, { status: 500 });
  }
};
