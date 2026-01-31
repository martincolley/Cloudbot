/**
 * R2 Memory Key Schema and Helpers
 *
 * Key structure:
 * agents/{agentId}/
 *   ├── summary.json               - Rolling goal summary
 *   ├── learnings/
 *   │   └── {timestamp}-{topic}.json
 *   ├── artifacts/
 *   │   └── {timestamp}-{name}.json|html
 *   ├── conversations/
 *   │   └── {timestamp}.json
 *   └── skills/
 *       └── {skill-name}.json
 */

export interface MemoryObject {
  type: "learning" | "artifact" | "summary" | "skill" | "conversation";
  topic: string;
  content: any;
  savedAt: string;
  cycle: number;
  goal: string;
  relevanceScore?: number;
}

/**
 * Generate R2 key prefix for an agent
 */
export function agentPrefix(agentId: string): string {
  return `agents/${agentId}/`;
}

/**
 * Generate R2 key for a learning
 */
export function learningKey(agentId: string, topic: string): string {
  const timestamp = Date.now();
  const safeTopic = topic.replace(/\s+/g, "-").slice(0, 30).toLowerCase();
  return `${agentPrefix(agentId)}learnings/${timestamp}-${safeTopic}.json`;
}

/**
 * Generate R2 key for an artifact
 */
export function artifactKey(agentId: string, name: string, ext: string = "json"): string {
  const timestamp = Date.now();
  const safeName = name.replace(/\s+/g, "-").slice(0, 30).toLowerCase();
  return `${agentPrefix(agentId)}artifacts/${timestamp}-${safeName}.${ext}`;
}

/**
 * Generate R2 key for a conversation archive
 */
export function conversationKey(agentId: string): string {
  const timestamp = Date.now();
  return `${agentPrefix(agentId)}conversations/${timestamp}.json`;
}

/**
 * Generate R2 key for a skill
 */
export function skillKey(agentId: string, skillName: string): string {
  const safeName = skillName.replace(/\s+/g, "-").toLowerCase();
  return `${agentPrefix(agentId)}skills/${safeName}.json`;
}

/**
 * Generate R2 key for the agent summary
 */
export function summaryKey(agentId: string): string {
  return `${agentPrefix(agentId)}summary.json`;
}

/**
 * Parse an R2 key to extract type and metadata
 */
export function parseKey(key: string): { agentId: string; type: string; name: string } | null {
  const match = key.match(/^agents\/([^/]+)\/([^/]+)\/(.+)$/);
  if (!match) return null;

  return {
    agentId: match[1],
    type: match[2],
    name: match[3],
  };
}

/**
 * Save a memory object to R2
 */
export async function saveMemory(
  bucket: R2Bucket,
  key: string,
  data: Omit<MemoryObject, "savedAt">,
  agentId: string,
  cycle: number,
  goal: string
): Promise<void> {
  const memory: MemoryObject = {
    ...data,
    savedAt: new Date().toISOString(),
    cycle,
    goal,
  };

  await bucket.put(key, JSON.stringify(memory), {
    httpMetadata: {
      contentType: "application/json",
    },
    customMetadata: {
      agentId,
      type: data.type,
      topic: data.topic,
    },
  });
}

/**
 * Load a memory object from R2
 */
export async function loadMemory(
  bucket: R2Bucket,
  key: string
): Promise<MemoryObject | null> {
  const obj = await bucket.get(key);
  if (!obj) return null;

  try {
    return await obj.json();
  } catch {
    return null;
  }
}

/**
 * List memory objects for an agent
 */
export async function listMemories(
  bucket: R2Bucket,
  agentId: string,
  type?: string,
  limit: number = 100
): Promise<Array<{ key: string; size: number; uploaded: Date }>> {
  const prefix = type
    ? `${agentPrefix(agentId)}${type}/`
    : agentPrefix(agentId);

  const listed = await bucket.list({ prefix, limit });

  return listed.objects.map((obj) => ({
    key: obj.key.replace(agentPrefix(agentId), ""),
    size: obj.size,
    uploaded: obj.uploaded,
  }));
}

/**
 * Delete all memories for an agent
 */
export async function deleteAgentMemories(
  bucket: R2Bucket,
  agentId: string
): Promise<number> {
  const prefix = agentPrefix(agentId);
  let deleted = 0;
  let cursor: string | undefined;

  do {
    const listed = await bucket.list({ prefix, cursor, limit: 1000 });

    if (listed.objects.length > 0) {
      await Promise.all(
        listed.objects.map((obj) => bucket.delete(obj.key))
      );
      deleted += listed.objects.length;
    }

    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);

  return deleted;
}
