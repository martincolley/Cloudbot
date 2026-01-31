/// <reference types="astro/client" />

interface Env {
  DB: D1Database;
  SESSIONS: KVNamespace;
  MEMORY_BUCKET: R2Bucket;
  AGENT_BRAIN: DurableObjectNamespace;
  AI_GATEWAY_URL: string;
  AI_TOKEN: string;
  SESSION_SECRET: string;
  PUBLIC_APP_NAME: string;
}

declare module "cloudflare:workers" {
  export const env: Env;
}

declare namespace App {
  interface Locals {
    session: {
      userId: string;
      email: string;
      plan: "free" | "pro" | "enterprise";
    } | null;
    runtime: {
      env: Env;
    };
  }
}
