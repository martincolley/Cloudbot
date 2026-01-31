/**
 * AgentBrain Durable Object
 *
 * The core of the Infinite Agent platform. One instance per user-agent.
 * Manages the autonomous think-act-remember loop via Cloudflare alarms.
 */

export interface Env {
  MEMORY_BUCKET: R2Bucket;
  AI_GATEWAY_URL: string;
  AI_TOKEN: string;
  DB: D1Database;
}

interface AgentConfig {
  maxCyclesPerDay: number;
  memoryRetentionDays: number;
  alarmIntervalMs: number;
  adaptiveScheduling: boolean;
  allowSandbox: boolean;
  notifyWebhook?: string;
}

interface AgentState {
  goal: string;
  systemPrompt: string;
  model: string;
  status: "active" | "paused" | "dormant" | "error";
  cycle: number;
  config: AgentConfig;
}

interface ThinkResult {
  action: string;
  params: Record<string, any>;
  reasoning: string;
  persist?: { type: string; topic: string; content: any };
  delay?: number;
  done?: boolean;
  notify?: string;
}

interface LogEntry {
  cycle: number;
  action: string;
  reasoning?: string;
  result?: any;
  ts: number;
  durationMs?: number;
  error?: string;
}

export class AgentBrain {
  private state: DurableObjectState;
  private env: Env;

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
  }

  // ─── HTTP Interface ─────────────────────────────────────

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    switch (url.pathname) {
      case "/init":
        return this.handleInit(request);
      case "/goal":
        return this.handleSetGoal(request);
      case "/status":
        return this.handleStatus();
      case "/wake":
        return this.handleWake();
      case "/pause":
        return this.handlePause();
      case "/memory":
        return this.handleMemoryBrowse(url);
      case "/ws":
        return this.handleWebSocket(request);
      default:
        return new Response("Not found", { status: 404 });
    }
  }

  // Initialize a new agent
  private async handleInit(request: Request): Promise<Response> {
    const { goal, systemPrompt, model, config } = await request.json<{
      goal: string;
      systemPrompt: string;
      model: string;
      config: AgentConfig;
    }>();

    const agentState: AgentState = {
      goal,
      systemPrompt,
      model,
      status: "active",
      cycle: 0,
      config,
    };

    await this.state.storage.put<AgentState>("state", agentState);
    await this.state.storage.put<LogEntry[]>("actionLog", []);
    await this.state.storage.put<number>("cyclesToday", 0);
    await this.state.storage.put<string>("dayStart", this.getToday());

    // Start the loop
    await this.state.storage.setAlarm(Date.now() + 500);

    return Response.json({ status: "initialized" });
  }

  // Set a new goal (resets context, keeps memory)
  private async handleSetGoal(request: Request): Promise<Response> {
    const { goal } = await request.json<{ goal: string }>();
    const agentState = await this.state.storage.get<AgentState>("state");

    if (!agentState) {
      return Response.json({ error: "not_initialized" }, { status: 400 });
    }

    agentState.goal = goal;
    agentState.status = "active";
    agentState.cycle = 0;
    await this.state.storage.put("state", agentState);
    await this.state.storage.put<LogEntry[]>("actionLog", []);

    await this.state.storage.setAlarm(Date.now() + 500);
    return Response.json({ status: "goal_set", goal });
  }

  private async handleStatus(): Promise<Response> {
    const agentState = await this.state.storage.get<AgentState>("state");
    const log = (await this.state.storage.get<LogEntry[]>("actionLog")) || [];
    return Response.json({
      state: agentState,
      recentLog: log.slice(-20),
    });
  }

  private async handleWake(): Promise<Response> {
    const agentState = await this.state.storage.get<AgentState>("state");

    if (!agentState) {
      return Response.json({ error: "not_initialized" }, { status: 400 });
    }

    agentState.status = "active";
    await this.state.storage.put("state", agentState);
    await this.state.storage.setAlarm(Date.now() + 500);
    return Response.json({ status: "awakened" });
  }

  private async handlePause(): Promise<Response> {
    const agentState = await this.state.storage.get<AgentState>("state");

    if (!agentState) {
      return Response.json({ error: "not_initialized" }, { status: 400 });
    }

    agentState.status = "paused";
    await this.state.storage.put("state", agentState);
    await this.state.storage.deleteAlarm();
    return Response.json({ status: "paused" });
  }

  private async handleMemoryBrowse(url: URL): Promise<Response> {
    const prefix = url.searchParams.get("prefix") || "memories/";
    const agentId = url.searchParams.get("agentId") || "unknown";
    const fullPrefix = `agents/${agentId}/${prefix}`;

    const listed = await this.env.MEMORY_BUCKET.list({
      prefix: fullPrefix,
      limit: 100,
    });

    return Response.json({
      objects: listed.objects.map((o) => ({
        key: o.key.replace(`agents/${agentId}/`, ""),
        size: o.size,
        uploaded: o.uploaded,
      })),
      truncated: listed.truncated,
    });
  }

  // ─── WebSocket (Hibernatable) ──────────────────────────

  private async handleWebSocket(request: Request): Promise<Response> {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    this.state.acceptWebSocket(server);

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    try {
      const cmd = JSON.parse(message as string);
      if (cmd.type === "ping") {
        ws.send(JSON.stringify({ type: "pong", ts: Date.now() }));
      }
    } catch {
      // Ignore invalid messages
    }
  }

  async webSocketClose(ws: WebSocket) {
    // Cleanup handled automatically by hibernation API
  }

  private broadcast(data: any) {
    const msg = JSON.stringify(data);
    for (const ws of this.state.getWebSockets()) {
      try {
        ws.send(msg);
      } catch {
        // WebSocket may be closed
      }
    }
  }

  // ─── THE CORE LOOP ─────────────────────────────────────

  async alarm() {
    const agentState = await this.state.storage.get<AgentState>("state");
    if (!agentState || agentState.status !== "active") return;

    // Rate limiting: check cycles today
    const today = this.getToday();
    const dayStart = await this.state.storage.get<string>("dayStart");
    let cyclesToday = (await this.state.storage.get<number>("cyclesToday")) || 0;

    if (dayStart !== today) {
      cyclesToday = 0;
      await this.state.storage.put("dayStart", today);
    }

    if (cyclesToday >= agentState.config.maxCyclesPerDay) {
      agentState.status = "paused";
      await this.state.storage.put("state", agentState);
      this.broadcast({ type: "rate_limited", cyclesToday });
      return;
    }

    // Increment cycle
    agentState.cycle += 1;
    cyclesToday += 1;
    await this.state.storage.put("state", agentState);
    await this.state.storage.put("cyclesToday", cyclesToday);

    const cycleStart = Date.now();
    let logEntry: LogEntry;

    try {
      // 1. Gather context
      const actionLog =
        (await this.state.storage.get<LogEntry[]>("actionLog")) || [];
      const deepMemory = await this.loadDeepMemory(agentState);

      // 2. Think — call LLM through AI Gateway
      this.broadcast({ type: "thinking", cycle: agentState.cycle });

      const decision = await this.think(agentState, actionLog, deepMemory);

      // 3. Act
      this.broadcast({
        type: "acting",
        cycle: agentState.cycle,
        action: decision.action,
      });

      const result = await this.act(decision, agentState);

      // 4. Log
      logEntry = {
        cycle: agentState.cycle,
        action: decision.action,
        reasoning: decision.reasoning,
        result,
        ts: Date.now(),
        durationMs: Date.now() - cycleStart,
      };
      actionLog.push(logEntry);

      // Keep working memory bounded (last 50 entries)
      if (actionLog.length > 50) actionLog.splice(0, actionLog.length - 50);
      await this.state.storage.put("actionLog", actionLog);

      // 5. Persist to deep memory if needed
      if (decision.persist) {
        await this.saveDeepMemory(agentState, decision.persist);
      }

      // 6. Broadcast to WebSocket observers
      this.broadcast({ type: "cycle_complete", ...logEntry });

      // 7. Notify user if requested
      if (decision.notify && agentState.config.notifyWebhook) {
        fetch(agentState.config.notifyWebhook, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            agentId: "self",
            message: decision.notify,
            cycle: agentState.cycle,
          }),
        }).catch(() => {}); // fire and forget
      }

      // 8. Schedule next alarm (THE INFINITE PART)
      if (decision.done) {
        agentState.status = "dormant";
        await this.state.storage.put("state", agentState);
        this.broadcast({ type: "dormant", reason: "goal_complete" });
      } else {
        const delay = agentState.config.adaptiveScheduling
          ? decision.delay || agentState.config.alarmIntervalMs
          : agentState.config.alarmIntervalMs;

        await this.state.storage.setAlarm(Date.now() + delay);
      }
    } catch (error) {
      logEntry = {
        cycle: agentState.cycle,
        action: "error",
        error: (error as Error).message,
        ts: Date.now(),
      };

      agentState.status = "error";
      await this.state.storage.put("state", agentState);
      this.broadcast({ type: "error", ...logEntry });

      // Retry with backoff — don't die permanently
      await this.state.storage.setAlarm(Date.now() + 60_000);
    }
  }

  // ─── LLM Integration via AI Gateway ────────────────────

  private async think(
    agentState: AgentState,
    actionLog: LogEntry[],
    deepMemory: any
  ): Promise<ThinkResult> {
    const systemMessage = `${agentState.systemPrompt || "You are an autonomous agent."}

GOAL: ${agentState.goal}
CYCLE: ${agentState.cycle}

You have these available actions:
- search: { query } — Search the web for information
- analyze: { topic, data } — Analyze data or a topic in depth
- store: { key, content } — Store a finding or artifact
- synthesize: { sources } — Combine multiple findings
- notify: { message } — Send a message to the user
- sandbox: { code } — Execute JavaScript code in an isolated sandbox
- wait: { reason } — Skip this cycle, try again later

Respond with JSON only:
{
  "action": "action_name",
  "params": { ... },
  "reasoning": "why you chose this action",
  "persist": null | { "type": "learning|artifact|summary", "topic": "...", "content": ... },
  "delay": null | milliseconds_until_next_cycle,
  "done": false | true,
  "notify": null | "message for the user"
}`;

    const response = await fetch(this.env.AI_GATEWAY_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.env.AI_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: agentState.model,
        messages: [
          { role: "system", content: systemMessage },
          {
            role: "user",
            content: JSON.stringify({
              recentActions: actionLog.slice(-10),
              deepMemory,
              currentTime: new Date().toISOString(),
            }),
          },
        ],
        response_format: { type: "json_object" },
        max_tokens: 2000,
      }),
    });

    if (!response.ok) {
      throw new Error(
        `AI Gateway error: ${response.status} ${await response.text()}`
      );
    }

    const data = await response.json<any>();
    return JSON.parse(data.choices[0].message.content);
  }

  // ─── Action Execution ──────────────────────────────────

  private async act(
    decision: ThinkResult,
    agentState: AgentState
  ): Promise<any> {
    switch (decision.action) {
      case "search":
        return this.actionSearch(decision.params);
      case "analyze":
        return { status: "analyzed", summary: decision.params.topic };
      case "store":
        return this.actionStore(decision.params, agentState);
      case "synthesize":
        return { status: "synthesized" };
      case "sandbox":
        if (!agentState.config.allowSandbox) {
          return { status: "sandbox_disabled" };
        }
        return this.actionSandbox(decision.params);
      case "notify":
        return {
          status: "notification_queued",
          message: decision.params.message,
        };
      case "wait":
        return { status: "waiting", reason: decision.params.reason };
      default:
        return { status: "unknown_action" };
    }
  }

  private async actionSearch(params: { query: string }): Promise<any> {
    // Placeholder for search API integration
    // Route through AI Gateway for caching
    return { status: "search_complete", query: params.query, results: [] };
  }

  private async actionStore(
    params: { key: string; content: any },
    agentState: AgentState
  ): Promise<any> {
    // Use a safe agent identifier from the goal
    const agentPrefix = this.sanitizeForKey(agentState.goal.slice(0, 20));
    const r2Key = `agents/${agentPrefix}/${params.key}`;
    await this.env.MEMORY_BUCKET.put(r2Key, JSON.stringify(params.content));
    return { status: "stored", key: r2Key };
  }

  private async actionSandbox(params: { code: string }): Promise<any> {
    // Placeholder for sandboxed code execution
    // Could use Workers for Platforms or a dedicated sandbox worker
    return { status: "sandbox_not_implemented" };
  }

  // ─── Deep Memory (R2) ──────────────────────────────────

  private async loadDeepMemory(agentState: AgentState): Promise<any> {
    const bucket = this.env.MEMORY_BUCKET;
    const agentPrefix = `agents/${this.sanitizeForKey(agentState.goal.slice(0, 20))}/`;

    try {
      // Load recent learnings
      const learnings = await bucket.list({
        prefix: `${agentPrefix}learnings/`,
        limit: 20,
      });

      const recentLearnings = await Promise.all(
        learnings.objects.slice(-5).map(async (obj) => {
          const item = await bucket.get(obj.key);
          return item ? await item.json() : null;
        })
      );

      // Load goal-specific summary if exists
      const summaryKey = `${agentPrefix}summary.json`;
      const summary = await bucket.get(summaryKey);

      return {
        learnings: recentLearnings.filter(Boolean),
        goalSummary: summary ? await summary.json() : null,
        totalMemoryObjects: learnings.objects.length,
      };
    } catch {
      return { learnings: [], goalSummary: null, totalMemoryObjects: 0 };
    }
  }

  private async saveDeepMemory(agentState: AgentState, data: any): Promise<void> {
    const bucket = this.env.MEMORY_BUCKET;
    const agentPrefix = `agents/${this.sanitizeForKey(agentState.goal.slice(0, 20))}/`;
    const safeTopic = this.sanitizeForKey(data.topic.slice(0, 30));
    const key = `${agentPrefix}${data.type}s/${Date.now()}-${safeTopic}.json`;

    await bucket.put(
      key,
      JSON.stringify({
        ...data,
        savedAt: new Date().toISOString(),
        cycle: agentState.cycle,
        goal: agentState.goal,
      })
    );
  }

  // ─── Helpers ───────────────────────────────────────────

  private getToday(): string {
    return new Date().toISOString().split("T")[0];
  }

  private sanitizeForKey(str: string): string {
    return str.replace(/[^a-zA-Z0-9-_]/g, "-").toLowerCase();
  }
}

// Export for wrangler
export default {
  async fetch() {
    return new Response("AgentBrain DO - not directly accessible");
  },
};
