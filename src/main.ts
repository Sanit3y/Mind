import { APP_VERSION, CHANGELOG } from "./changelog";
import { ChatError, PROVIDERS, streamReply, type Provider, type Turn } from "./ai";
import { supabase, type Profile } from "./account";
import { pickGreeting } from "./greetings";
import { Tinkz } from "./tinkz";
import { lock, unlock } from "./vault";

const SYSTEM =
  "You are Mind, an AI assistant made by Thought. Be warm, clear and concise. " +
  "The user's name is given below; use it naturally, not in every reply.";

// This device only: the unlocked key and a cached name. Nothing here is in the code.
const STORE_KEY = "mind.apiKey";
const STORE_NAME = "mind.name";
const STORE_PROVIDER = "mind.provider";
const STORE_SEEN = "mind.seenVersion";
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
const fProvider = $<HTMLSelectElement>("f-provider");
const keyLink = $<HTMLAnchorElement>("key-link");
const keyNote = $("key-note");
const keyHint = $("key-hint");
const authMsg = $("auth-msg");
const authSubmit = $<HTMLButtonElement>("auth-submit");

const settingsForm = $<HTMLFormElement>("settings-form");
const sName = $<HTMLInputElement>("s-name");
const sKey = $<HTMLInputElement>("s-key");
const sProvider = $<HTMLSelectElement>("s-provider");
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
$("chat-tinkz").append(chatTinkz.stage);

// --- state ------------------------------------------------------------------

type Mode = "signup" | "signin" | "needkey" | "local";
let mode: Mode = "signup";
let pendingPassword = ""; // held briefly after sign-in if the key still needs saving

let session: { provider: Provider; key: string } | null = null;
let history: Turn[] = [];
let busy = false;

const userName = () => localStorage.getItem(STORE_NAME) ?? "";
const asProvider = (p: unknown): Provider => (p === "gemini" ? "gemini" : "claude");
const savedProvider = () => asProvider(localStorage.getItem(STORE_PROVIDER));

for (const sel of [fProvider, sProvider])
  for (const [id, info] of Object.entries(PROVIDERS)) sel.add(new Option(info.label, id));

function updateKeyHelp() {
  const info = PROVIDERS[asProvider(fProvider.value)];
  fKey.placeholder = info.placeholder;
  keyLink.href = info.getKeyUrl;
  keyLink.textContent = info.getKeyHost;
  keyNote.textContent = info.note;
}
fProvider.addEventListener("change", updateKeyHelp);
updateKeyHelp();

function startSession(name: string, apiKey: string, provider: Provider) {
  const returning = !!localStorage.getItem(STORE_WELCOMED);
  localStorage.setItem(STORE_NAME, name);
  localStorage.setItem(STORE_KEY, apiKey);
  localStorage.setItem(STORE_PROVIDER, provider);
  session = { provider, key: apiKey };
  pendingPassword = "";
  fPassword.value = "";
  fKey.value = "";
  show("chat");
  newChat();
  if (localStorage.getItem(STORE_SEEN) !== APP_VERSION) {
    if (returning) setTimeout(openWhatsNew, 600);
    else localStorage.setItem(STORE_SEEN, APP_VERSION); // brand new: nothing to catch up on
  }
}

function clearDevice() {
  localStorage.removeItem(STORE_KEY);
  localStorage.removeItem(STORE_NAME);
  localStorage.removeItem(STORE_PROVIDER);
  session = null;
}

// --- screens ----------------------------------------------------------------

function show(screen: keyof typeof screens) {
  for (const [k, el] of Object.entries(screens)) el.hidden = k !== screen;
  if (screen === "welcome") requestAnimationFrame(() => welcomeTinkz.start());
  else welcomeTinkz.stop();
  if (screen === "chat") requestAnimationFrame(() => chatTinkz.resume());
  else chatTinkz.stop();
}

const FIELDS: Record<Mode, string[]> = {
  signup: ["name", "email", "password", "provider", "key"],
  signin: ["email", "password"],
  needkey: ["provider", "key"],
  local: ["name", "provider", "key"],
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
      ? "It's saved only in this browser and sent only to the AI company."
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

const keyProblem = (key: string, provider: Provider) =>
  provider === "claude" && !key.startsWith("sk-ant-") && /^AIza|^AQ\.|^AK/.test(key)
    ? "That looks like a Gemini key. Pick Gemini above, or paste a Claude key."
    : PROVIDERS[provider].problem(key);

async function handleAuth() {
  const name = fName.value.trim();
  const email = fEmail.value.trim();
  const password = fPassword.value;
  const key = fKey.value.trim();
  const provider = asProvider(fProvider.value);

  const need = FIELDS[mode];
  if (need.includes("name") && !name) return say(authMsg, "Tell Mind your name.", true);
  if (need.includes("email") && !email) return say(authMsg, "Enter your email.", true);
  if (need.includes("password") && password.length < 8)
    return say(authMsg, "Your password needs at least 8 characters.", true);
  if (need.includes("key") && keyProblem(key, provider)) return say(authMsg, keyProblem(key, provider), true);

  if (mode === "local") return startSession(name, key, provider);
  if (!supabase) return;

  if (mode === "signup") {
    const profile: Profile = { name, provider, key_locked: await lock(key, password) };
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
    return startSession(name, key, provider);
  }

  if (mode === "signin") {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return say(authMsg, error.message, true);
    localStorage.setItem(STORE_HAS_ACCOUNT, "1");
    const profile = (data.user.user_metadata ?? {}) as Profile;
    const unlocked = profile.key_locked ? await unlock(profile.key_locked, password) : null;
    if (unlocked) return startSession(profile.name || email.split("@")[0], unlocked, asProvider(profile.provider));
    pendingPassword = password;
    localStorage.setItem(STORE_NAME, profile.name || email.split("@")[0]);
    return setMode("needkey", "Signed in! Mind doesn't have an API key for you yet.");
  }

  if (mode === "needkey") {
    if (!pendingPassword) return openWelcome("signin");
    const { error } = await supabase.auth.updateUser({ data: { key_locked: await lock(key, pendingPassword), provider } });
    if (error) return say(authMsg, error.message, true);
    return startSession(userName(), key, provider);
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
  sProvider.value = savedProvider();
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
  const provider = asProvider(sProvider.value);
  if (!name) return say(settingsMsg, "Your name can't be empty.", true);
  if (provider !== savedProvider() && !key)
    return say(settingsMsg, `Switching AI needs a new key. Paste your ${PROVIDERS[provider].label} key below.`, true);
  if (key && keyProblem(key, provider)) return say(settingsMsg, keyProblem(key, provider), true);

  try {
    const account = supabase ? (await supabase.auth.getUser()).data.user : null;
    if (supabase && account) {
      const update: Profile = { name, provider };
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
    startSession(name, key || localStorage.getItem(STORE_KEY)!, provider);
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
  messagesEl.replaceChildren(greetingEl);
  const name = userName();
  if (!localStorage.getItem(STORE_WELCOMED)) {
    greetingEl.textContent = `Welcome to Mind, ${name}.`;
    localStorage.setItem(STORE_WELCOMED, "1");
  } else {
    greetingEl.textContent = pickGreeting(name);
  }
  greetingEl.hidden = false;
  requestAnimationFrame(() => chatTinkz.start(true)); // new chat: laptop routine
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

async function send(text: string) {
  if (!session || busy) return;
  busy = true;
  sendBtn.disabled = true;
  greetingEl.hidden = true;
  chatTinkz.setWorking(true);

  addBubble("user", text);
  history.push({ role: "user", text });
  const reply = addBubble("assistant");
  reply.classList.add("pending");

  try {
    const system = `${SYSTEM}\n\nUser's name: ${userName()}`;
    let got = "";
    const result = await streamReply(session.provider, session.key, system, history, (delta) => {
      got += delta;
      reply.classList.remove("pending");
      reply.textContent = got;
      reply.scrollIntoView({ block: "end" });
    });
    reply.classList.remove("pending");

    if (result.refused && !got) {
      reply.classList.add("note");
      reply.textContent = "Mind can't help with that one.";
      history.pop();
    } else {
      history.push({ role: "assistant", text: got });
      if (result.truncated) reply.textContent += "\n\n[Reply cut off: it hit the length limit.]";
    }
  } catch (err) {
    reply.classList.remove("pending");
    reply.classList.add("note");
    reply.textContent = err instanceof ChatError ? err.message : "Something went wrong. Try again.";
    history.pop();
  } finally {
    busy = false;
    chatTinkz.setWorking(false);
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

// --- what's new -------------------------------------------------------------

const modal = $<HTMLDialogElement>("whatsnew-modal");

function renderChangelog() {
  const body = $("wn-body");
  body.replaceChildren();
  CHANGELOG.forEach((rel, i) => {
    const sec = document.createElement("section");
    const h = document.createElement("h3");
    h.textContent = `${rel.title}: v${rel.version}`;
    if (i === 0) {
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = "Latest";
      h.append(tag);
    }
    const date = document.createElement("p");
    date.className = "hint";
    date.textContent = rel.date;
    const ul = document.createElement("ul");
    rel.notes.forEach((n) => ul.append(Object.assign(document.createElement("li"), { textContent: n })));
    sec.append(h, date, ul);
    body.append(sec);
  });
}

function openWhatsNew() {
  renderChangelog();
  localStorage.setItem(STORE_SEEN, APP_VERSION);
  if (!modal.open) modal.showModal();
}

$("whats-new").addEventListener("click", openWhatsNew);
$("wn-close").addEventListener("click", () => modal.close());
modal.addEventListener("click", (e) => { if (e.target === modal) modal.close(); }); // click outside

// --- start ------------------------------------------------------------------

async function boot() {
  const savedKey = localStorage.getItem(STORE_KEY);

  if (!supabase) {
    if (savedKey && userName()) return startSession(userName(), savedKey, savedProvider());
    return openWelcome(
      "local",
      "Accounts aren't switched on for this site yet, so Mind will remember you in this browser only.",
    );
  }

  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  if (user && savedKey) {
    const profile = (user.user_metadata ?? {}) as Profile;
    return startSession(profile.name || userName(), savedKey, asProvider(profile.provider));
  }
  if (user) await supabase.auth.signOut().catch(() => {}); // need the password to unlock the key
  openWelcome(localStorage.getItem(STORE_HAS_ACCOUNT) ? "signin" : "signup");
}

void boot();

// --- installable app (PWA) --------------------------------------------------

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => { /* works fine without it */ });
  });
}
