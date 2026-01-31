import { defineMiddleware } from "astro:middleware";
import { getSession } from "./lib/auth";

const PUBLIC_PATHS = ["/", "/pricing", "/login", "/signup", "/api/auth/"];

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = context.url;

  // Skip auth for public routes and static assets
  if (
    PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p)) ||
    pathname.startsWith("/_") ||
    pathname.startsWith("/favicon") ||
    pathname.endsWith(".css") ||
    pathname.endsWith(".js") ||
    pathname.endsWith(".png") ||
    pathname.endsWith(".svg")
  ) {
    return next();
  }

  // Get Cloudflare bindings from the runtime
  const runtime = context.locals.runtime as { env: Env } | undefined;
  if (!runtime) {
    // In dev mode without wrangler, skip auth
    console.warn("No runtime available - skipping auth check");
    return next();
  }

  const { env } = runtime;

  // Check session
  const session = await getSession(context.request, env.SESSIONS, env.DB);

  if (!session && pathname.startsWith("/dashboard")) {
    return context.redirect("/login");
  }

  if (!session && pathname.startsWith("/api/") && !pathname.startsWith("/api/auth/")) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  // Attach session to locals for downstream use
  context.locals.session = session;

  return next();
});
