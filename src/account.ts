import { createClient } from "@supabase/supabase-js";

// Set these when building (see README). Without them Mind runs in
// "this browser only" mode and has no accounts.
const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabase = url && anonKey ? createClient(url, anonKey) : null;

export interface Profile {
  name?: string;
  /** Which AI the key is for: "claude" or "gemini". */
  provider?: string;
  /** The API key, encrypted with the user's password (see vault.ts). */
  key_locked?: string;
}
