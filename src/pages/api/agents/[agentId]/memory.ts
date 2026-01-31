import type { APIRoute } from "astro";
import { eq, and } from "drizzle-orm";
import { db, agents } from "@/lib/db";
import { agentPrefix, loadMemory } from "@/lib/r2-memory";

// GET: Browse agent memory
export const GET: APIRoute = async ({ params, url, locals }) => {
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

    const prefix = url.searchParams.get("prefix") || "";
    const key = url.searchParams.get("key");

    // If a specific key is requested, fetch its content
    if (key) {
      const fullKey = `${agentPrefix(agentId)}${key}`;
      const content = await loadMemory(env.MEMORY_BUCKET, fullKey);

      if (!content) {
        return Response.json({ error: "Memory not found" }, { status: 404 });
      }

      return Response.json(content);
    }

    // Otherwise, list objects
    const fullPrefix = `${agentPrefix(agentId)}${prefix}`;
    const listed = await env.MEMORY_BUCKET.list({
      prefix: fullPrefix,
      limit: 100,
    });

    return Response.json({
      objects: listed.objects.map((obj) => ({
        key: obj.key.replace(agentPrefix(agentId), ""),
        size: obj.size,
        uploaded: obj.uploaded,
      })),
      truncated: listed.truncated,
    });
  } catch (error) {
    console.error("Browse memory error:", error);
    return Response.json({ error: "Failed to browse memory" }, { status: 500 });
  }
};
