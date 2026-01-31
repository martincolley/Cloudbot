import type { APIRoute } from "astro";
import { destroySession, clearSessionCookie } from "@/lib/auth";

export const POST: APIRoute = async ({ request, locals }) => {
  const runtime = locals.runtime as { env: Env } | undefined;
  if (!runtime) {
    return Response.json({ error: "Server configuration error" }, { status: 500 });
  }

  const { env } = runtime;

  try {
    await destroySession(request, env.SESSIONS);

    return new Response(
      JSON.stringify({ success: true }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Set-Cookie": clearSessionCookie(),
        },
      }
    );
  } catch (error) {
    console.error("Logout error:", error);
    return Response.json(
      { error: "Failed to log out" },
      { status: 500 }
    );
  }
};
