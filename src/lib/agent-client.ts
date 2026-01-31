/**
 * Helper functions to communicate with AgentBrain Durable Objects
 */

export interface AgentConfig {
  maxCyclesPerDay: number;
  memoryRetentionDays: number;
  alarmIntervalMs: number;
  adaptiveScheduling: boolean;
  allowSandbox: boolean;
  notifyWebhook?: string;
}

export interface AgentInitParams {
  goal: string;
  systemPrompt: string;
  model: string;
  config: AgentConfig;
}

export interface AgentStatus {
  state: {
    goal: string;
    systemPrompt: string;
    model: string;
    status: "active" | "paused" | "dormant" | "error";
    cycle: number;
    config: AgentConfig;
  } | null;
  recentLog: Array<{
    cycle: number;
    action: string;
    reasoning?: string;
    result?: any;
    ts: number;
    durationMs?: number;
    error?: string;
  }>;
}

/**
 * Get a Durable Object stub for an agent
 */
export function getAgentStub(agentId: string, agentBrain: DurableObjectNamespace) {
  const doId = agentBrain.idFromName(agentId);
  return agentBrain.get(doId);
}

/**
 * Initialize a new agent
 */
export async function initAgent(
  agentId: string,
  params: AgentInitParams,
  agentBrain: DurableObjectNamespace
): Promise<{ status: string }> {
  const stub = getAgentStub(agentId, agentBrain);
  const response = await stub.fetch(
    new Request("https://agent/init", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    })
  );
  return response.json();
}

/**
 * Get agent status
 */
export async function getAgentStatus(
  agentId: string,
  agentBrain: DurableObjectNamespace
): Promise<AgentStatus> {
  const stub = getAgentStub(agentId, agentBrain);
  const response = await stub.fetch(new Request("https://agent/status"));
  return response.json();
}

/**
 * Set a new goal for an agent
 */
export async function setAgentGoal(
  agentId: string,
  goal: string,
  agentBrain: DurableObjectNamespace
): Promise<{ status: string; goal: string }> {
  const stub = getAgentStub(agentId, agentBrain);
  const response = await stub.fetch(
    new Request("https://agent/goal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ goal }),
    })
  );
  return response.json();
}

/**
 * Wake a dormant or paused agent
 */
export async function wakeAgent(
  agentId: string,
  agentBrain: DurableObjectNamespace
): Promise<{ status: string }> {
  const stub = getAgentStub(agentId, agentBrain);
  const response = await stub.fetch(
    new Request("https://agent/wake", { method: "POST" })
  );
  return response.json();
}

/**
 * Pause an active agent
 */
export async function pauseAgent(
  agentId: string,
  agentBrain: DurableObjectNamespace
): Promise<{ status: string }> {
  const stub = getAgentStub(agentId, agentBrain);
  const response = await stub.fetch(
    new Request("https://agent/pause", { method: "POST" })
  );
  return response.json();
}

/**
 * Browse agent memory
 */
export async function browseAgentMemory(
  agentId: string,
  prefix: string,
  agentBrain: DurableObjectNamespace
): Promise<{
  objects: Array<{ key: string; size: number; uploaded: string }>;
  truncated: boolean;
}> {
  const stub = getAgentStub(agentId, agentBrain);
  const response = await stub.fetch(
    new Request(`https://agent/memory?prefix=${encodeURIComponent(prefix)}&agentId=${agentId}`)
  );
  return response.json();
}

/**
 * Proxy WebSocket upgrade to Durable Object
 */
export function proxyWebSocket(
  agentId: string,
  request: Request,
  agentBrain: DurableObjectNamespace
): Promise<Response> {
  const stub = getAgentStub(agentId, agentBrain);
  return stub.fetch(
    new Request("https://agent/ws", {
      headers: request.headers,
    })
  );
}
