import type { APIRoute } from "astro";
import { eq } from "drizzle-orm";
import { db, users } from "@/lib/db";
import {
  verifyPassword,
  createSession,
  sessionCookie,
} from "@/lib/auth";

export const POST: APIRoute = async ({ request, locals }) => {
  const runtime = locals.runtime as { env: Env } | undefined;
  if (!runtime) {
    return Response.json({ error: "Server configuration error" }, { status: 500 });
  }

  const { env } = runtime;

  try {
    const { email, password } = await request.json();

    // Validate input
    if (!email || !password) {
      return Response.json(
        { error: "Email and password are required" },
        { status: 400 }
      );
    }

    const database = db(env.DB);

    // Find user
    const user = await database.query.users.findFirst({
      where: eq(users.email, email.toLowerCase()),
    });

    if (!user) {
      return Response.json(
        { error: "Invalid email or password" },
        { status: 401 }
      );
    }

    // Verify password
    const valid = await verifyPassword(password, user.passwordHash);

    if (!valid) {
      return Response.json(
        { error: "Invalid email or password" },
        { status: 401 }
      );
    }

    // Create session
    const sessionToken = await createSession(
      user.id,
      user.email,
      user.plan,
      env.SESSIONS
    );

    return new Response(
      JSON.stringify({ success: true, userId: user.id }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Set-Cookie": sessionCookie(sessionToken),
        },
      }
    );
  } catch (error) {
    console.error("Login error:", error);
    return Response.json(
      { error: "Failed to log in" },
      { status: 500 }
    );
  }
};
