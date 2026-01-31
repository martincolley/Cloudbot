# Infinite Agent

> A platform where users sign up, define a purpose, and launch a self-sustaining autonomous agent that runs on Cloudflare's primitives.

Built with Astro, deployed on Cloudflare Workers with Durable Objects for true autonomous agent execution.

## Features

- **Autonomous Agents**: Launch AI agents that think, act, learn, and remember on their own
- **Infinite Loop**: Durable Objects with alarms enable truly persistent, self-scheduling agents
- **Deep Memory**: R2 storage for long-term memory and artifacts
- **Real-time Dashboard**: WebSocket-powered live log streaming
- **Multi-Model Support**: GPT-4o, Claude Sonnet, Llama 3.3 (via Workers AI)
- **Simple Auth**: Session-based authentication with D1 and KV

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    ASTRO (SSR on Workers)                    │
│  Landing Page · Auth · Dashboard · Agent Config · Logs UI    │
└──────────┬──────────────────────────────────┬───────────────┘
           │ API routes                       │ WebSocket
           ▼                                  ▼
┌─────────────────────────────────────────────────────────────┐
│              DURABLE OBJECT: AgentBrain                      │
│  One instance per agent. Addressable by agentId.             │
│                                                              │
│  ┌─────────────┐  ┌──────────────┐  ┌──────────────────┐   │
│  │ Transactional│  │ alarm()      │  │ WebSocket        │   │
│  │ KV Storage   │  │ self-schedule│  │ hibernation API  │   │
│  └─────────────┘  └──────────────┘  └──────────────────┘   │
└─────────────────────────────────────────────────────────────┘
           │              │              │
           ▼              ▼              ▼
   ┌──────────────┐ ┌──────────┐ ┌──────────────┐
   │  AI Gateway   │ │    R2    │ │   D1         │
   │  (LLM calls)  │ │  (deep   │ │  (platform   │
   └──────────────┘ │  memory) │ │   database)  │
                    └──────────┘ └──────────────┘
```

## Tech Stack

| Layer | Technology |
|-------|------------|
| Framework | Astro 5+ with Cloudflare adapter |
| Styling | Tailwind CSS 4 |
| Database | D1 (SQLite at edge) |
| ORM | Drizzle ORM |
| Agent Runtime | Durable Objects |
| Deep Memory | R2 |
| Sessions | KV |
| LLM Routing | AI Gateway |

## Getting Started

### Prerequisites

- Node.js 22+
- pnpm
- Cloudflare account
- Wrangler CLI (`npm i -g wrangler`)

### Setup

1. **Clone and install dependencies**

```bash
cd Cloudbot
pnpm install
```

2. **Create Cloudflare resources**

```bash
# Create D1 database
wrangler d1 create infinite-agent-db

# Create R2 bucket
wrangler r2 bucket create agent-deep-memory

# Create KV namespace for sessions
wrangler kv namespace create SESSIONS
```

3. **Update wrangler.toml**

Copy the IDs from the commands above into `wrangler.toml`:

```toml
[[d1_databases]]
binding = "DB"
database_name = "infinite-agent-db"
database_id = "YOUR_DATABASE_ID"

[[kv_namespaces]]
binding = "SESSIONS"
id = "YOUR_KV_NAMESPACE_ID"
```

4. **Set secrets**

```bash
wrangler secret put AI_TOKEN
wrangler secret put SESSION_SECRET
```

5. **Run migrations**

```bash
pnpm run db:migrate
```

6. **Start development**

```bash
pnpm dev
```

### Development

```bash
# Run dev server
pnpm dev

# Build for production
pnpm build

# Deploy to Cloudflare
wrangler deploy

# Generate new migration from schema changes
pnpm run db:generate

# Apply migration locally
pnpm run db:migrate

# Apply migration to production
pnpm run db:migrate:prod
```

## Project Structure

```
infinite-agent/
├── astro.config.ts
├── wrangler.toml              # Cloudflare bindings
├── drizzle.config.ts
├── drizzle/                   # D1 migrations
│
├── src/
│   ├── layouts/
│   │   ├── Base.astro
│   │   ├── Marketing.astro
│   │   └── Dashboard.astro
│   │
│   ├── components/
│   │   ├── landing/           # Marketing page components
│   │   ├── dashboard/         # Dashboard components
│   │   └── ui/                # Reusable UI components
│   │
│   ├── pages/
│   │   ├── index.astro        # Landing page
│   │   ├── login.astro
│   │   ├── signup.astro
│   │   ├── dashboard/         # Dashboard pages
│   │   └── api/               # API routes
│   │
│   ├── lib/
│   │   ├── auth.ts            # Authentication helpers
│   │   ├── db/                # Database schema & helpers
│   │   ├── agent-client.ts    # DO client helpers
│   │   ├── r2-memory.ts       # R2 memory helpers
│   │   └── agent-templates.ts # Starter templates
│   │
│   ├── workers/
│   │   └── agent-brain.ts     # THE DURABLE OBJECT
│   │
│   └── middleware.ts          # Auth guard
│
└── public/
    └── favicon.svg
```

## The Agent Loop

Each agent runs an infinite loop via Durable Object alarms:

```typescript
async alarm() {
  // 1. Think — Call LLM to decide action
  const decision = await this.think(context);

  // 2. Act — Execute the chosen action
  const result = await this.act(decision);

  // 3. Remember — Store learnings in R2
  if (decision.persist) {
    await this.saveDeepMemory(decision.persist);
  }

  // 4. Schedule next cycle (THE INFINITE PART)
  await this.state.storage.setAlarm(Date.now() + delay);
}
```

## Agent Actions

Agents can perform these actions:

- `search` — Search the web for information
- `analyze` — Analyze data or topics in depth
- `store` — Store findings or artifacts
- `synthesize` — Combine multiple findings
- `notify` — Send a message to the user
- `sandbox` — Execute JavaScript code (Pro+ plans)
- `wait` — Skip cycle, try again later

## Pricing Tiers

| Plan | Agents | Cycles/Day | Sandbox |
|------|--------|------------|---------|
| Free | 1 | 50 | No |
| Pro ($20/mo) | 5 | 500 | Yes |
| Enterprise | Unlimited | Custom | Yes |

## Environment Variables

Set these via `wrangler secret put`:

| Variable | Description |
|----------|-------------|
| `AI_TOKEN` | OpenAI or Anthropic API key |
| `SESSION_SECRET` | Random string for session signing |

## API Reference

### Authentication

- `POST /api/auth/signup` — Create account
- `POST /api/auth/login` — Log in
- `POST /api/auth/logout` — Log out

### Agents

- `GET /api/agents` — List all agents
- `POST /api/agents` — Create agent
- `GET /api/agents/:id` — Get agent status
- `PATCH /api/agents/:id` — Update agent
- `DELETE /api/agents/:id` — Delete agent
- `POST /api/agents/:id/goal` — Set new goal
- `POST /api/agents/:id/wake` — Wake agent
- `POST /api/agents/:id/pause` — Pause agent
- `GET /api/agents/:id/memory` — Browse memory
- `GET /api/agents/:id/ws` — WebSocket connection

## License

MIT
