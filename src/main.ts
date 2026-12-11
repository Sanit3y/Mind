import Anthropic from "@anthropic-ai/sdk";
import { pickGreeting } from "./greetings";
import { Tinkz } from "./tinkz";

const MODEL = "claude-opus-5-5";
const SYSTEM =
  "You are Mind, an AI assistant made by Thought. Be warm, clear and concise. " +
  "The user's name is given below; use it naturally, not in every reply.";

const STORE_KEY = "mind.apiKey";
const STORE_NAME = "mind.name";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const setup = $("setup");
const setupForm = $<HTMLFormElement>("setup-form");
const nameInput = $<HTMLInputElement>("name-input");
const keyInput = $<HTMLInputElement>("key-input");
const setupError = $("setup-error");

const chat = $("chat");
const messagesEl = $("messages");
const greetingEl = $("greeting");
const composer = $<HTMLFormElement>("composer");
const promptEl = $<HTMLTextAreaElement>("prompt");
const sendBtn = $<HTMLButtonElement>("send");

let client: Anthropic | null = null;
let history: Anthropic.Beta.BetaMessageParam[] = [];
let busy = false;
const tinkz = new Tinkz();

function userName() {
  return localStorage.getItem(STORE_NAME) ?? "";
}

function makeClient(apiKey: string) {
  // The key belongs to the user and lives only in their browser.
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
}

function show(screen: "setup" | "chat") {
  setup.hidden = screen !== "setup";
  chat.hidden = screen !== "chat";
  if (screen === "setup") {
    nameInput.value = userName();
    keyInput.value = localStorage.getItem(STORE_KEY) ?? "";
    (nameInput.value ? keyInput : nameInput).focus();
  } else {
    promptEl.focus();
  }
}

function newChat() {
  if (busy) return;
  history = [];
  messagesEl.replaceChildren(greetingEl, tinkz.stage);
  greetingEl.textContent = pickGreeting(userName());
  greetingEl.hidden = false;
  tinkz.stage.hidden = false;
  tinkz.start();
  promptEl.value = "";
  promptEl.focus();
}

function addBubble(role: "user" | "assistant", text = "") {
  const el = document.createElement("div");
  el.className = `bubble ${role}`;
  el.textContent = text;
  messagesEl.append(el);
  el.scrollIntoView({ block: "end" });
  return el;
}

function friendlyError(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) return "That API key didn't work. Check it in Settings.";
  if (err instanceof Anthropic.PermissionDeniedError) return "This API key isn't allowed to use that model.";
  if (err instanceof Anthropic.RateLimitError) return "Slow down a little — rate limit reached. Try again in a moment.";
  if (err instanceof Anthropic.APIError) return `Something went wrong (${err.status ?? "network"}): ${err.message}`;
  return "Couldn't reach the API. Check your connection.";
}

async function send(text: string) {
  if (!client || busy) return;
  busy = true;
  sendBtn.disabled = true;
  greetingEl.hidden = true;
  tinkz.stop();
  tinkz.stage.hidden = true;

  addBubble("user", text);
  history.push({ role: "user", content: text });
  const reply = addBubble("assistant");
  reply.classList.add("pending");

  try {
    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: 64000,
      system: `${SYSTEM}\n\nUser's name: ${userName()}`,
      thinking: { type: "adaptive" },
      output_config: { effort: "medium" },
      // If a request is declined, the API retries it on a suitable fallback model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      messages: history,
    });

    stream.on("text", (delta) => {
      reply.classList.remove("pending");
      reply.textContent += delta;
      reply.scrollIntoView({ block: "end" });
    });

    const final = await stream.finalMessage();
    reply.classList.remove("pending");

    if (final.stop_reason === "refusal") {
      reply.classList.add("note");
      reply.textContent ||= "Mind can't help with that one.";
      history.pop(); // drop the declined prompt so the chat can continue
    } else {
      // Keep the full content (including thinking blocks) for the next turn.
      history.push({ role: "assistant", content: final.content });
      if (final.stop_reason === "max_tokens") reply.textContent += "\n\n[Reply cut off — it hit the length limit.]";
    }
  } catch (err) {
    reply.classList.remove("pending");
    reply.classList.add("note");
    reply.textContent = friendlyError(err);
    history.pop();
    if (err instanceof Anthropic.AuthenticationError) setTimeout(() => show("setup"), 1200);
  } finally {
    busy = false;
    sendBtn.disabled = false;
    promptEl.focus();
  }
}

// --- events ---------------------------------------------------------------

setupForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const name = nameInput.value.trim();
  const key = keyInput.value.trim();
  if (!name || !key) return;
  if (!key.startsWith("sk-ant-")) {
    setupError.textContent = "That doesn't look like an Anthropic API key (it should start with sk-ant-).";
    setupError.hidden = false;
    return;
  }
  setupError.hidden = true;
  localStorage.setItem(STORE_NAME, name);
  localStorage.setItem(STORE_KEY, key);
  client = makeClient(key);
  show("chat");
  newChat();
});

composer.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = promptEl.value.trim();
  if (!text) return;
  promptEl.value = "";
  autosize();
  void send(text);
});

promptEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    composer.requestSubmit();
  }
});

function autosize() {
  promptEl.style.height = "auto";
  promptEl.style.height = `${Math.min(promptEl.scrollHeight, 200)}px`;
}
promptEl.addEventListener("input", autosize);

$("new-chat").addEventListener("click", newChat);
$("settings").addEventListener("click", () => show("setup"));

// --- start ----------------------------------------------------------------

const savedKey = localStorage.getItem(STORE_KEY);
if (savedKey && userName()) {
  client = makeClient(savedKey);
  show("chat");
  newChat();
} else {
  show("setup");
}
