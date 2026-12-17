import Anthropic from "@anthropic-ai/sdk";

export type Provider = "claude" | "gemini";
export interface Img { mime: string; data: string } // data = base64
export interface Turn { role: "user" | "assistant"; text: string; images?: Img[] }
/** What the AI sees for a turn: images aren't sent back, so say one was made. */
const turnText = (t: Turn) => t.text || (t.images?.length ? "(Mind created an image.)" : "(no text)");
export interface Result { refused: boolean; truncated: boolean; usedWeb: boolean }
/** Something Mind did besides writing: so far, searching the web. */
export type OnActivity = (kind: "web") => void;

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
const GEMINI_FAST_MODEL = "gemini-flash-lite-latest"; // smaller and quicker; tried first

export async function streamReply(
  provider: Provider,
  apiKey: string,
  system: string,
  turns: Turn[],
  onText: (delta: string) => void,
  onActivity: OnActivity = () => {},
): Promise<Result> {
  return provider === "gemini"
    ? gemini(apiKey, system, turns, onText, onActivity)
    : claude(apiKey, system, turns, onText, onActivity);
}

// --- Claude -----------------------------------------------------------------

async function claude(apiKey: string, system: string, turns: Turn[], onText: (d: string) => void, onActivity: OnActivity): Promise<Result> {
  // The key belongs to the user and lives only in their browser.
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  const messages: Anthropic.Beta.BetaMessageParam[] = turns.map((t) => ({ role: t.role, content: turnText(t) }));
  const result: Result = { refused: false, truncated: false, usedWeb: false };
  let search = true; // dropped if this key's account can't use web search
  let wrote = false;

  try {
    // A long search can pause the turn; keep going a few times until Claude is done.
    for (let round = 0; round < 4; round++) {
      const stream = client.beta.messages.stream({
        model: CLAUDE_MODEL,
        max_tokens: 64000,
        system,
        thinking: { type: "adaptive" },
        output_config: { effort: "medium" },
        // Claude decides when it needs to look something up.
        ...(search ? { tools: [{ type: "web_search_20260318", name: "web_search", max_uses: 3 }] } : {}),
        // If a request is declined, the API retries it on a suitable fallback model.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        messages,
      });
      stream.on("text", (d) => { wrote = true; onText(d); });
      stream.on("streamEvent", (e) => {
        if (e.type === "content_block_start" && e.content_block.type === "server_tool_use") {
          result.usedWeb = true;
          onActivity("web");
        }
      });
      let final;
      try {
        final = await stream.finalMessage();
      } catch (err) {
        // Maybe web search isn't turned on for this account: try again without it.
        if (search && !wrote && err instanceof Anthropic.BadRequestError && /web.?search|tool/i.test(err.message)) {
          console.info("Mind: web search isn't available for this key, continuing without it");
          search = false;
          round--;
          continue;
        }
        throw err;
      }
      result.refused = final.stop_reason === "refusal";
      result.truncated = final.stop_reason === "max_tokens";
      if (final.stop_reason !== "pause_turn") break;
      messages.push({ role: "assistant", content: final.content });
    }
    return result;
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw new ChatError("That API key didn't work. Change it in Settings.", true);
    if (err instanceof Anthropic.PermissionDeniedError) throw new ChatError("This API key isn't allowed to use that model.");
    if (err instanceof Anthropic.RateLimitError) throw new ChatError("Slow down a little: rate limit reached. Try again in a moment.");
    if (err instanceof Anthropic.APIConnectionError) throw new ChatError("Couldn't reach the API. Check your connection.");
    throw err; // unexpected: the chat shows its general error message
  }
}

// --- Gemini -----------------------------------------------------------------

async function gemini(apiKey: string, system: string, turns: Turn[], onText: (d: string) => void, onActivity: OnActivity): Promise<Result> {
  // Use the quick model, and fall back to the regular one if this key can't use it.
  // Google Search is built in to Gemini keys, so Mind can look things up when it needs to.
  const request = async (model: string, search = true) => {
    try {
      return await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: turns.map((t) => ({ role: t.role === "assistant" ? "model" : "user", parts: [{ text: turnText(t) }] })),
          ...(search ? { tools: [{ google_search: {} }] } : {}),
        }),
      });
    } catch {
      throw new ChatError("Couldn't reach the API. Check your connection.");
    }
  };

  const started = performance.now();
  let model = GEMINI_FAST_MODEL;
  let res = await request(model);
  if (!res.ok) {
    console.info(`Mind: ${model} failed (${res.status}), trying ${GEMINI_MODEL}`);
    res = await request((model = GEMINI_MODEL));
  }
  if (res.status === 400) {
    // Maybe this key can't search: try once more without it.
    const plain = await request(model, false);
    if (plain.ok) res = plain;
  }
  let waiting = true;

  if (!res.ok) await geminiFail(res);
  if (!res.body) throw new Error("Couldn't read the reply.");

  const result: Result = { refused: false, truncated: false, usedWeb: false };
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const handle = (line: string) => {
    if (!line.startsWith("data:")) return;
    let chunk: any;
    try { chunk = JSON.parse(line.slice(5)); } catch { return; }
    if (chunk.promptFeedback?.blockReason) result.refused = true;
    const cand = chunk.candidates?.[0];
    if (!result.usedWeb && (cand?.groundingMetadata?.webSearchQueries?.length || cand?.groundingMetadata?.groundingChunks?.length)) {
      result.usedWeb = true;
      onActivity("web");
    }
    for (const part of cand?.content?.parts ?? []) {
      if (typeof part.text !== "string") continue;
      if (waiting) console.info(`Mind: ${model} started replying after ${((performance.now() - started) / 1000).toFixed(1)}s`);
      waiting = false;
      onText(part.text);
    }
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

async function geminiFail(res: Response, forImages = false): Promise<never> {
  let detail = "";
  try { detail = (await res.json())?.error?.message ?? ""; } catch { /* not JSON */ }
  if (res.status === 400 && /api key/i.test(detail)) throw new ChatError("That API key didn't work. Change it in Settings.", true);
  if (forImages && (res.status === 429 || res.status === 403 || /billing|free tier|quota/i.test(detail)))
    throw new ChatError("Google wouldn't make that image. Image creation often isn't included in the free Gemini plan, so your key may need billing turned on, or you may have hit today's limit.");
  if (res.status === 401 || res.status === 403) throw new ChatError("That API key didn't work. Change it in Settings.", true);
  if (res.status === 429) throw new ChatError("Slow down a little: rate limit reached. Try again in a moment.");
  throw new Error(`Gemini error (${res.status}): ${detail || "unknown error"}`);
}

// --- Images (Gemini) --------------------------------------------------------

const GEMINI_API = "https://generativelanguage.googleapis.com/v1beta";
let imageModel: string | null = null;

/** Ask Google which image model this key can use, so we never rely on an old name. */
async function findImageModel(apiKey: string): Promise<string> {
  if (imageModel) return imageModel;
  let res: Response;
  try {
    res = await fetch(`${GEMINI_API}/models?pageSize=200`, { headers: { "x-goog-api-key": apiKey } });
  } catch {
    throw new ChatError("Couldn't reach the API. Check your connection.");
  }
  if (!res.ok) await geminiFail(res, true);
  const list: { name: string; supportedGenerationMethods?: string[] }[] = (await res.json()).models ?? [];
  const found = list
    .filter((m) => /image/i.test(m.name) && !/imagen/i.test(m.name) && m.supportedGenerationMethods?.includes("generateContent"))
    .map((m) => m.name.replace(/^models\//, ""))
    // finished models before previews, then the highest version first
    .sort((a, b) => Number(/preview|exp/.test(a)) - Number(/preview|exp/.test(b)) || b.localeCompare(a, undefined, { numeric: true }));
  if (!found.length) throw new ChatError("This Gemini key can't make images. Check that image creation is turned on for your Google account.");
  return (imageModel = found[0]);
}

export async function createImage(apiKey: string, prompt: string): Promise<{ text: string; images: Img[] }> {
  const model = await findImageModel(apiKey);
  let res: Response;
  try {
    res = await fetch(`${GEMINI_API}/models/${model}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
      }),
    });
  } catch {
    throw new ChatError("Couldn't reach the API. Check your connection.");
  }
  if (!res.ok) {
    if (res.status === 404) imageModel = null; // the model went away; look again next time
    await geminiFail(res, true);
  }
  const json = await res.json();
  if (json.promptFeedback?.blockReason) throw new ChatError("Mind can't make that one. Try describing it a different way.");
  const text: string[] = [];
  const images: Img[] = [];
  for (const part of json.candidates?.[0]?.content?.parts ?? []) {
    const inline = part.inlineData ?? part.inline_data;
    if (inline?.data) images.push({ mime: inline.mimeType ?? inline.mime_type ?? "image/png", data: inline.data });
    else if (typeof part.text === "string") text.push(part.text);
  }
  if (!images.length) throw new ChatError(text.join("").trim() || "Mind couldn't make an image from that. Try describing it differently.");
  return { text: text.join("").trim(), images };
}
