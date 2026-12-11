import Anthropic from "@anthropic-ai/sdk";
import { supabase, type Profile } from "./account";
import { pickGreeting } from "./greetings";
import { Tinkz } from "./tinkz";
import { lock, unlock } from "./vault";

const MODEL = "claude-opus-5-5";
const SYSTEM =
  "You are Mind, an AI assistant made by Thought. Be warm, clear and concise. " +
  "The user's name is given below; use it naturally, not in every reply.";

// This device only: the unlocked key and a cached name. Nothing here is in the code.
const STORE_KEY = "mind.apiKey";
const STORE_NAME = "mind.name";
const STORE_WELCOMED = "mind.welcomed";
const STORE_HAS_ACCOUNT = "mind.hasAccount";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// --- elements ---------------------------------------------------------------

const screens = { welcome: $("welcome"), settings: $("settings"), chat: $("chat") };

const tabs = $("tabs");
const authForm = $<HTMLFormElement>("auth-form");
const fName = $<HTMLInputElement>("f-name");
const fEmail = $<HTMLInputElement>("f-email");
const fPassword = $<HTMLInputElement>("f-password");
const fKey = $<HTMLInputElement>("f-key");
const keyHint = $("key-hint");
const authMsg = $("auth-msg");
const authSubmit = $<HTMLButtonElement>("auth-submit");

const settingsForm = $<HTMLFormElement>("settings-form");
const sName = $<HTMLInputElement>("s-name");
const sKey = $<HTMLInputElement>("s-key");
const sPassword = $<HTMLInputElement>("s-password");
const settingsEmail = $("settings-email");
const settingsMsg = $("settings-msg");

const messagesEl = $("messages");
const greetingEl = $("greeting");
const composer = $<HTMLFormElement>("composer");
const promptEl = $<HTMLTextAreaElement>("prompt");
const sendBtn = $<HTMLButtonElement>("send");

const welcomeTinkz = new Tinkz();
$("welcome-tinkz").append(welcomeTinkz.stage);
const chatTinkz = new Tinkz();

// --- state ------------------------------------------------------------------

type Mode = "signup" | "signin" | "needkey" | "local";
let mode: Mode = "signup";
let pendingPassword = ""; // held briefly after sign-in if the key still needs saving

let client: Anthropic | null = null;
let history: Anthropic.Beta.BetaMessageParam[] = [];
let busy = false;

const userName = () => localStorage.getItem(STORE_NAME) ?? "";

function startSession(name: string, apiKey: string) {
  localStorage.setItem(STORE_NAME, name);
  localStorage.setItem(STORE_KEY, apiKey);
  client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  pendingPassword = "";
  fPassword.value = "";
  fKey.value = "";
  show("chat");
  newChat();
}

function clearDevice() {
  localStorage.removeItem(STORE_KEY);
  localStorage.removeItem(STORE_NAME);
  client = null;
}

// --- screens ----------------------------------------------------------------

function show(screen: keyof typeof screens) {
  for (const [k, el] of Object.entries(screens)) el.hidden = k !== screen;
  if (screen === "welcome") requestAnimationFrame(() => welcomeTinkz.start());
  else welcomeTinkz.stop();
  if (screen !== "chat") chatTinkz.stop();
}

const FIELDS: Record<Mode, string[]> = {
  signup: ["name", "email", "password", "key"],
  signin: ["email", "password"],
  needkey: ["key"],
  local: ["name", "key"],
};
const SUBMIT: Record<Mode, string> = {
  signup: "Create account",
  signin: "Sign in",
  needkey: "Start",
  local: "Start",
};

function setMode(m: Mode, message = "") {
  mode = m;
  tabs.hidden = m === "local" || m === "needkey";
  tabs.querySelectorAll<HTMLButtonElement>("button").forEach((b) =>
    b.classList.toggle("active", b.dataset.mode === m),
  );
  authForm.querySelectorAll<HTMLElement>(".field").forEach((f) => {
    f.hidden = !FIELDS[m].includes(f.dataset.for!);
  });
  fPassword.autocomplete = m === "signup" ? "new-password" : "current-password";
  keyHint.textContent =
    m === "local"
      ? "It's saved only in this browser and sent only to Anthropic's API."
      : "It's locked with your password before it's saved to your account, so only you can unlock it.";
  authSubmit.textContent = SUBMIT[m];
  say(authMsg, message);
}

function say(el: HTMLElement, text: string, isError = false) {
  el.textContent = text;
  el.hidden = !text;
  el.classList.toggle("error", isError);
}

function openWelcome(m: Mode, message = "") {
  setMode(m, message);
  show("welcome");
  const first = authForm.querySelector<HTMLInputElement>(".field:not([hidden]) input");
  first?.focus();
}

// --- auth -------------------------------------------------------------------

const looksLikeKey = (k: string) => k.startsWith("sk-ant-");

async function handleAuth() {
  const name = fName.value.trim();
  const email = fEmail.value.trim();
  const password = fPassword.value;
  const key = fKey.value.trim();

  const need = FIELDS[mode];
  if (need.includes("name") && !name) return say(authMsg, "Tell Mind your name.", true);
  if (need.includes("email") && !email) return say(authMsg, "Enter your email.", true);
  if (need.includes("password") && password.length < 8)
    return say(authMsg, "Your password needs at least 8 characters.", true);
  if (need.includes("key") && !looksLikeKey(key))
    return say(authMsg, "That doesn't look like an Anthropic API key (it starts with sk-ant-).", true);

  if (mode === "local") return startSession(name, key);
  if (!supabase) return;

  if (mode === "signup") {
    const profile: Profile = { name, key_locked: await lock(key, password) };
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: profile, emailRedirectTo: location.origin + location.pathname },
    });
    if (error) return say(authMsg, error.message, true);
    localStorage.setItem(STORE_HAS_ACCOUNT, "1");
    if (!data.session) {
      fPassword.value = "";
      return setMode("signin", `Almost there! We sent a link to ${email}. Confirm it, then sign in here.`);
    }
    return startSession(name, key);
  }

  if (mode === "signin") {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return say(authMsg, error.message, true);
    localStorage.setItem(STORE_HAS_ACCOUNT, "1");
    const profile = (data.user.user_metadata ?? {}) as Profile;
    const unlocked = profile.key_locked ? await unlock(profile.key_locked, password) : null;
    if (unlocked) return startSession(profile.name || email.split("@")[0], unlocked);
    pendingPassword = password;
    localStorage.setItem(STORE_NAME, profile.name || email.split("@")[0]);
    return setMode("needkey", "Signed in! Mind doesn't have an API key for you yet.");
  }

  if (mode === "needkey") {
    if (!pendingPassword) return openWelcome("signin");
    const { error } = await supabase.auth.updateUser({ data: { key_locked: await lock(key, pendingPassword) } });
    if (error) return say(authMsg, error.message, true);
    return startSession(userName(), key);
  }
}

authForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  authSubmit.disabled = true;
  try {
    await handleAuth();
  } catch {
    say(authMsg, "Couldn't reach the server. Check your connection and try again.", true);
  } finally {
    authSubmit.disabled = false;
  }
});

tabs.addEventListener("click", (e) => {
  const m = (e.target as HTMLElement).dataset.mode as Mode | undefined;
  if (m) openWelcome(m);
});

// --- settings ---------------------------------------------------------------

async function openSettings() {
  if (busy) return;
  sName.value = userName();
  sKey.value = "";
  sPassword.value = "";
  say(settingsMsg, "");
  const account = supabase ? (await supabase.auth.getUser()).data.user : null;
  settingsEmail.textContent = account?.email ? `Signed in as ${account.email}` : "Saved in this browser only";
  settingsForm.querySelector<HTMLElement>('[data-for="s-password"]')!.hidden = !account;
  $("sign-out").textContent = account ? "Sign out" : "Forget me";
  show("settings");
  sName.focus();
}

settingsForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = sName.value.trim();
  const key = sKey.value.trim();
  if (!name) return say(settingsMsg, "Your name can't be empty.", true);
  if (key && !looksLikeKey(key))
    return say(settingsMsg, "That doesn't look like an Anthropic API key (it starts with sk-ant-).", true);

  try {
    const account = supabase ? (await supabase.auth.getUser()).data.user : null;
    if (supabase && account) {
      const update: Profile = { name };
      if (key) {
        // Check the password first, so the key is never locked with a typo.
        const password = sPassword.value;
        if (!password) return say(settingsMsg, "Enter your password to change your key.", true);
        const { error } = await supabase.auth.signInWithPassword({ email: account.email!, password });
        if (error) return say(settingsMsg, "That password isn't right.", true);
        update.key_locked = await lock(key, password);
      }
      const { error } = await supabase.auth.updateUser({ data: update });
      if (error) return say(settingsMsg, error.message, true);
    }
    startSession(name, key || localStorage.getItem(STORE_KEY)!);
  } catch {
    say(settingsMsg, "Couldn't reach the server. Try again.", true);
  }
});

$("settings-back").addEventListener("click", () => show("chat"));

$("sign-out").addEventListener("click", async () => {
  if (supabase) await supabase.auth.signOut().catch(() => {});
  clearDevice();
  openWelcome(supabase ? "signin" : "local");
});

// --- chat -------------------------------------------------------------------

function newChat() {
  if (busy) return;
  history = [];
  messagesEl.replaceChildren(greetingEl, chatTinkz.stage);
  const name = userName();
  if (!localStorage.getItem(STORE_WELCOMED)) {
    greetingEl.textContent = `Welcome to Mind, ${name}.`;
    localStorage.setItem(STORE_WELCOMED, "1");
  } else {
    greetingEl.textContent = pickGreeting(name);
  }
  greetingEl.hidden = false;
  chatTinkz.stage.hidden = false;
  requestAnimationFrame(() => chatTinkz.start());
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
  if (err instanceof Anthropic.AuthenticationError) return "That API key didn't work. Change it in Settings.";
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
  chatTinkz.stop();
  chatTinkz.stage.hidden = true;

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
      history.pop();
    } else {
      history.push({ role: "assistant", content: final.content });
      if (final.stop_reason === "max_tokens") reply.textContent += "\n\n[Reply cut off — it hit the length limit.]";
    }
  } catch (err) {
    reply.classList.remove("pending");
    reply.classList.add("note");
    reply.textContent = friendlyError(err);
    history.pop();
  } finally {
    busy = false;
    sendBtn.disabled = false;
    promptEl.focus();
  }
}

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
$("open-settings").addEventListener("click", () => void openSettings());

// --- start ------------------------------------------------------------------

async function boot() {
  const savedKey = localStorage.getItem(STORE_KEY);

  if (!supabase) {
    if (savedKey && userName()) return startSession(userName(), savedKey);
    return openWelcome(
      "local",
      "Accounts aren't switched on for this site yet, so Mind will remember you in this browser only.",
    );
  }

  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  if (user && savedKey) {
    const profile = (user.user_metadata ?? {}) as Profile;
    return startSession(profile.name || userName(), savedKey);
  }
  if (user) await supabase.auth.signOut().catch(() => {}); // need the password to unlock the key
  openWelcome(localStorage.getItem(STORE_HAS_ACCOUNT) ? "signin" : "signup");
}

void boot();
