import type { APIRoute } from "astro";
import { eq, and } from "drizzle-orm";
import { db, agents } from "@/lib/db";
import { setAgentGoal } from "@/lib/agent-client";

// POST: Set a new goal for the agent
export const POST: APIRoute = async ({ params, request, locals }) => {
  const session = locals.session;
  if (!session) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const runtime = locals.runtime as { env: Env };
  const { env } = runtime;
  const database = db(env.DB);
  const { agentId } = params;

  if (!agentId) {
    return Response.json({ error: "Agent ID is required" }, { status: 400 });
  }

  try {
    // Verify ownership
    const agent = await database.query.agents.findFirst({
      where: and(eq(agents.id, agentId), eq(agents.userId, session.userId)),
    });

    if (!agent) {
      return Response.json({ error: "Agent not found" }, { status: 404 });
    }

    const { goal } = await request.json();

    if (!goal || typeof goal !== "string") {
      return Response.json({ error: "Goal is required" }, { status: 400 });
    }

    // Set goal on Durable Object
    const result = await setAgentGoal(agentId, goal, env.AGENT_BRAIN);

    // Update D1
    await database
      .update(agents)
      .set({
        purpose: goal,
        status: "active",
        lastActiveAt: new Date(),
      })
      .where(eq(agents.id, agentId));

    return Response.json(result);
  } catch (error) {
    console.error("Set goal error:", error);
    return Response.json({ error: "Failed to set goal" }, { status: 500 });
  }
};
