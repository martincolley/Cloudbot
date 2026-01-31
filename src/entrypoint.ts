/**
 * Custom Entrypoint for Cloudflare Workers
 *
 * This file exports the Durable Object class for wrangler to register.
 * The Astro application handles the default export via the adapter.
 */

export { AgentBrain } from "./workers/agent-brain";
