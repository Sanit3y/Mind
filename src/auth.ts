// Sign-in that keeps the password on this device. Supabase gets a value derived
// from it, which can't be used to unlock the API key (see vault.ts).
import type { SupabaseClient } from "@supabase/supabase-js";

const ITERATIONS = 250_000;
const enc = new TextEncoder();

/** The same email and password give the same value on every device. */
export async function authPassword(email: string, password: string): Promise<string> {
  const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const salt = enc.encode(`mind-auth:v1:${email.trim().toLowerCase()}`);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: ITERATIONS, hash: "SHA-256" }, base, 256);
  return btoa(String.fromCharCode(...new Uint8Array(bits)));
}

/** Signs in, moving an account made before this change over to the derived value. */
export async function signIn(client: SupabaseClient, email: string, password: string) {
  const derived = await authPassword(email, password);
  const result = await client.auth.signInWithPassword({ email, password: derived });
  if (result.error?.code !== "invalid_credentials") return result;

  // Older accounts still have the password itself on file.
  const old = await client.auth.signInWithPassword({ email, password });
  if (old.error) return old;
  // If this fails, the account still works and is moved at a later sign-in.
  await client.auth.updateUser({ password: derived }).catch(() => {});
  return old;
}
