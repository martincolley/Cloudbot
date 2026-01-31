import type { APIRoute } from "astro";
import { eq, and } from "drizzle-orm";
import { db, agents } from "@/lib/db";
import { getAgentStatus, pauseAgent } from "@/lib/agent-client";
import { deleteAgentMemories } from "@/lib/r2-memory";

// GET: Get agent status
export const GET: APIRoute = async ({ params, locals }) => {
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

    // Get live status from Durable Object
    const doStatus = await getAgentStatus(agentId, env.AGENT_BRAIN);

    // Sync status back to D1 if different
    if (doStatus.state && doStatus.state.status !== agent.status) {
      await database
        .update(agents)
        .set({
          status: doStatus.state.status,
          totalCycles: doStatus.state.cycle,
          lastActiveAt: new Date(),
        })
        .where(eq(agents.id, agentId));
    }

    return Response.json({
      agent,
      live: doStatus,
    });
  } catch (error) {
    console.error("Get agent error:", error);
    return Response.json({ error: "Failed to get agent" }, { status: 500 });
  }
};

// PATCH: Update agent configuration
export const PATCH: APIRoute = async ({ params, request, locals }) => {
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

    const updates = await request.json();
    const allowedFields = ["name", "purpose", "systemPrompt", "model", "config"];
    const filteredUpdates: Record<string, any> = {};

    for (const field of allowedFields) {
      if (updates[field] !== undefined) {
        if (field === "config") {
          filteredUpdates[field] = JSON.stringify(updates[field]);
        } else {
          filteredUpdates[field] = updates[field];
        }
      }
    }

    if (Object.keys(filteredUpdates).length === 0) {
      return Response.json({ error: "No valid fields to update" }, { status: 400 });
    }

    await database
      .update(agents)
      .set(filteredUpdates)
      .where(eq(agents.id, agentId));

    return Response.json({ status: "updated" });
  } catch (error) {
    console.error("Update agent error:", error);
    return Response.json({ error: "Failed to update agent" }, { status: 500 });
  }
};

// DELETE: Delete an agent
export const DELETE: APIRoute = async ({ params, locals }) => {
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

    // Pause the agent first
    await pauseAgent(agentId, env.AGENT_BRAIN);

    // Delete R2 memories
    const deletedMemories = await deleteAgentMemories(env.MEMORY_BUCKET, agentId);

    // Delete from D1
    await database.delete(agents).where(eq(agents.id, agentId));

    return Response.json({
      status: "deleted",
      deletedMemories,
    });
  } catch (error) {
    console.error("Delete agent error:", error);
    return Response.json({ error: "Failed to delete agent" }, { status: 500 });
  }
};
