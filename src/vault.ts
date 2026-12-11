// Encrypts the user's API key with their password before it is saved to their
// account, so the server only ever holds a locked copy it can't read.

const ITERATIONS = 250_000;
const enc = new TextEncoder();

const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function deriveKey(password: string, salt: Uint8Array) {
  const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt as BufferSource, iterations: ITERATIONS, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function lock(secret: string, password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt);
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(secret));
  return JSON.stringify({ v: 1, s: b64(salt), iv: b64(iv), c: b64(data) });
}

/** Returns null if the password is wrong or the data is damaged. */
export async function unlock(locked: string, password: string): Promise<string | null> {
  try {
    const { s, iv, c } = JSON.parse(locked);
    const key = await deriveKey(password, unb64(s));
    const data = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, key, unb64(c));
    return new TextDecoder().decode(data);
  } catch {
    return null;
  }
}
