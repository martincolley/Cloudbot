import type { APIRoute } from "astro";
import { nanoid } from "nanoid";
import { eq } from "drizzle-orm";
import { db, users } from "@/lib/db";
import {
  hashPassword,
  createSession,
  sessionCookie,
  isValidEmail,
  isValidPassword,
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

    if (!isValidEmail(email)) {
      return Response.json(
        { error: "Invalid email format" },
        { status: 400 }
      );
    }

    const passwordCheck = isValidPassword(password);
    if (!passwordCheck.valid) {
      return Response.json(
        { error: passwordCheck.error },
        { status: 400 }
      );
    }

    const database = db(env.DB);

    // Check if user already exists
    const existingUser = await database.query.users.findFirst({
      where: eq(users.email, email.toLowerCase()),
    });

    if (existingUser) {
      return Response.json(
        { error: "An account with this email already exists" },
        { status: 409 }
      );
    }

    // Create user
    const userId = nanoid(12);
    const passwordHash = await hashPassword(password);

    await database.insert(users).values({
      id: userId,
      email: email.toLowerCase(),
      passwordHash,
      plan: "free",
      createdAt: new Date(),
    });

    // Create session
    const sessionToken = await createSession(
      userId,
      email.toLowerCase(),
      "free",
      env.SESSIONS
    );

    return new Response(
      JSON.stringify({ success: true, userId }),
      {
        status: 201,
        headers: {
          "Content-Type": "application/json",
          "Set-Cookie": sessionCookie(sessionToken),
        },
      }
    );
  } catch (error) {
    console.error("Signup error:", error);
    return Response.json(
      { error: "Failed to create account" },
      { status: 500 }
    );
  }
};
