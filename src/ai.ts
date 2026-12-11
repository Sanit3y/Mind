import Anthropic from "@anthropic-ai/sdk";

export type Provider = "claude" | "gemini";
export interface Turn { role: "user" | "assistant"; text: string }
export interface Result { refused: boolean; truncated: boolean }

/** An error with a message that's safe to show the user. */
export class ChatError extends Error {
  constructor(message: string, readonly badKey = false) { super(message); }
}

// Key formats change over time, so we don't insist on a prefix. We only reject
// keys that are clearly wrong; the AI company's server is the real check.
const plausible = (k: string) => k.length >= 20 && !/\s/.test(k);
const CLAUDE_PREFIX = "sk-ant-";

export const PROVIDERS: Record<Provider, {
  label: string; placeholder: string; getKeyUrl: string; getKeyHost: string; note: string;
  problem: (key: string) => string;
}> = {
  claude: {
    label: "Claude (Anthropic)",
    placeholder: "Paste your Anthropic key",
    getKeyUrl: "https://platform.claude.com/settings/keys",
    getKeyHost: "platform.claude.com",
    note: "Usage is billed to your Anthropic account.",
    problem: (k) => (plausible(k) ? "" : "That doesn't look like a full API key. Copy the whole key, with no spaces."),
  },
  gemini: {
    label: "Gemini (Google)",
    placeholder: "Paste your Gemini key",
    getKeyUrl: "https://aistudio.google.com/apikey",
    getKeyHost: "aistudio.google.com",
    note: "Google's free tier may be enough, and may use your chats to improve its products.",
    problem: (k) =>
      k.startsWith(CLAUDE_PREFIX)
        ? "That's a Claude key. Pick Claude above, or paste a Gemini key."
        : plausible(k) ? "" : "That doesn't look like a full API key. Copy the whole key, with no spaces.",
  },
};

const CLAUDE_MODEL = "claude-opus-5-5";
const GEMINI_MODEL = "gemini-flash-latest"; // Google's always-current Flash model

export async function streamReply(
  provider: Provider,
  apiKey: string,
  system: string,
  turns: Turn[],
  onText: (delta: string) => void,
): Promise<Result> {
  return provider === "gemini"
    ? gemini(apiKey, system, turns, onText)
    : claude(apiKey, system, turns, onText);
}

// --- Claude -----------------------------------------------------------------

async function claude(apiKey: string, system: string, turns: Turn[], onText: (d: string) => void): Promise<Result> {
  // The key belongs to the user and lives only in their browser.
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  try {
    const stream = client.beta.messages.stream({
      model: CLAUDE_MODEL,
      max_tokens: 64000,
      system,
      thinking: { type: "adaptive" },
      output_config: { effort: "medium" },
      // If a request is declined, the API retries it on a suitable fallback model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      messages: turns.map((t) => ({ role: t.role, content: t.text })),
    });
    stream.on("text", onText);
    const final = await stream.finalMessage();
    return { refused: final.stop_reason === "refusal", truncated: final.stop_reason === "max_tokens" };
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw new ChatError("That API key didn't work. Change it in Settings.", true);
    if (err instanceof Anthropic.PermissionDeniedError) throw new ChatError("This API key isn't allowed to use that model.");
    if (err instanceof Anthropic.RateLimitError) throw new ChatError("Slow down a little: rate limit reached. Try again in a moment.");
    if (err instanceof Anthropic.APIError) throw new ChatError(`Something went wrong (${err.status ?? "network"}): ${err.message}`);
    throw new ChatError("Couldn't reach the API. Check your connection.");
  }
}

// --- Gemini -----------------------------------------------------------------

async function gemini(apiKey: string, system: string, turns: Turn[], onText: (d: string) => void): Promise<Result> {
  let res: Response;
  try {
    res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:streamGenerateContent?alt=sse`,
      {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: turns.map((t) => ({ role: t.role === "assistant" ? "model" : "user", parts: [{ text: t.text }] })),
        }),
      },
    );
  } catch {
    throw new ChatError("Couldn't reach the API. Check your connection.");
  }

  if (!res.ok) {
    let detail = "";
    try { detail = (await res.json())?.error?.message ?? ""; } catch { /* not JSON */ }
    if (res.status === 400 && /api key/i.test(detail)) throw new ChatError("That API key didn't work. Change it in Settings.", true);
    if (res.status === 401 || res.status === 403) throw new ChatError("That API key didn't work. Change it in Settings.", true);
    if (res.status === 429) throw new ChatError("Slow down a little: rate limit reached. Try again in a moment.");
    throw new ChatError(`Something went wrong (${res.status}): ${detail || "unknown error"}`);
  }
  if (!res.body) throw new ChatError("Couldn't read the reply.");

  const result: Result = { refused: false, truncated: false };
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const handle = (line: string) => {
    if (!line.startsWith("data:")) return;
    let chunk: any;
    try { chunk = JSON.parse(line.slice(5)); } catch { return; }
    if (chunk.promptFeedback?.blockReason) result.refused = true;
    const cand = chunk.candidates?.[0];
    for (const part of cand?.content?.parts ?? []) if (typeof part.text === "string") onText(part.text);
    if (cand?.finishReason === "MAX_TOKENS") result.truncated = true;
    if (["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION"].includes(cand?.finishReason)) result.refused = true;
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    lines.forEach(handle);
  }
  handle(buffer);
  return result;
}
