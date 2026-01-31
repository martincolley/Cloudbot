import { nanoid } from "nanoid";
import { eq } from "drizzle-orm";
import { db, users, sessions, type User } from "./db";

const SESSION_TTL = 60 * 60 * 24 * 7; // 7 days in seconds

export interface SessionData {
  userId: string;
  email: string;
  plan: "free" | "pro" | "enterprise";
}

/**
 * Hash a password using PBKDF2 with a random salt
 */
export async function hashPassword(password: string): Promise<string> {
  const encoder = new TextEncoder();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const hash = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" },
    key,
    256
  );
  const saltB64 = btoa(String.fromCharCode(...salt));
  const hashB64 = btoa(String.fromCharCode(...new Uint8Array(hash)));
  return `${saltB64}:${hashB64}`;
}

/**
 * Verify a password against a stored hash
 */
export async function verifyPassword(
  password: string,
  stored: string
): Promise<boolean> {
  const [saltB64, hashB64] = stored.split(":");
  if (!saltB64 || !hashB64) return false;

  const salt = Uint8Array.from(atob(saltB64), (c) => c.charCodeAt(0));
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const hash = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" },
    key,
    256
  );
  return btoa(String.fromCharCode(...new Uint8Array(hash))) === hashB64;
}

/**
 * Create a new session and store it in KV
 */
export async function createSession(
  userId: string,
  email: string,
  plan: string,
  kv: KVNamespace
): Promise<string> {
  const token = nanoid(32);
  await kv.put(
    `session:${token}`,
    JSON.stringify({ userId, email, plan }),
    { expirationTtl: SESSION_TTL }
  );
  return token;
}

/**
 * Get session data from a request's cookies
 */
export async function getSession(
  request: Request,
  kv: KVNamespace,
  d1: D1Database
): Promise<SessionData | null> {
  const cookie = request.headers.get("cookie");
  const token = cookie?.match(/session=([^;]+)/)?.[1];
  if (!token) return null;

  const data = (await kv.get(`session:${token}`, "json")) as {
    userId: string;
    email: string;
    plan: string;
  } | null;
  if (!data) return null;

  // Optionally validate user still exists and fetch current plan
  const database = db(d1);
  const user = await database.query.users.findFirst({
    where: eq(users.id, data.userId),
  });

  if (!user) {
    // User deleted, invalidate session
    await kv.delete(`session:${token}`);
    return null;
  }

  return {
    userId: user.id,
    email: user.email,
    plan: user.plan as "free" | "pro" | "enterprise",
  };
}

/**
 * Destroy a session
 */
export async function destroySession(
  request: Request,
  kv: KVNamespace
): Promise<void> {
  const cookie = request.headers.get("cookie");
  const token = cookie?.match(/session=([^;]+)/)?.[1];
  if (token) {
    await kv.delete(`session:${token}`);
  }
}

/**
 * Create a session cookie header
 */
export function sessionCookie(token: string, maxAge: number = SESSION_TTL): string {
  return `session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}; Secure`;
}

/**
 * Create a cookie header that clears the session
 */
export function clearSessionCookie(): string {
  return `session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure`;
}

/**
 * Validate email format
 */
export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/**
 * Validate password strength
 */
export function isValidPassword(password: string): { valid: boolean; error?: string } {
  if (password.length < 8) {
    return { valid: false, error: "Password must be at least 8 characters" };
  }
  return { valid: true };
}
