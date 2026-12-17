import { APP_VERSION, CHANGELOG } from "./changelog";
import { ChatError, PROVIDERS, createImage, streamReply, type Img, type Provider, type Turn } from "./ai";
import { supabase, type Profile } from "./account";
import { pickGreeting } from "./greetings";
import { Tinkz } from "./tinkz";
import { lock, unlock } from "./vault";
import { authPassword, signIn } from "./auth";
import { createLoader } from "./loader";
import { ACTIVITY, SMART_CONTEXT_NOTE, WEB_NOTE, WAITING, WRITING, pick, type Activity } from "./statuses";
import { DEFAULT_MODEL, MODELS, STATUS_URL, type MindModel } from "./models";
import { listChats, loadTurns, removeAll, removeChat, saveChat, type Chat, type ChatMeta } from "./history";

const SYSTEM =
  "You are Mind, an AI assistant made by Thought. Be warm, clear and concise. " +
  "The user's name is given below; use it naturally, not in every reply.";

// This device only: the unlocked key and a cached name. Nothing here is in the code.
const STORE_KEY = "mind.apiKey";
const STORE_NAME = "mind.name";
const STORE_PROVIDER = "mind.provider";
const STORE_SEEN = "mind.seenVersion";
const STORE_MODEL = "mind.model";

/** Shown in the chat when something unexpected goes wrong. */
const ERROR_TEXT = "Ack! We hit a roadblock - Something went wrong, try refreshing or trying again, 556.";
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
const imageBtn = $<HTMLButtonElement>("image-toggle");
const drawer = $("drawer");
const drawerBackdrop = $("drawer-backdrop");
const historyList = $("history-list");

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
let owner = "local"; // whose chats these are: the account id, or "local"
let currentChat: Chat | null = null;
const deletedChats = new Set<string>(); // so a reply still in progress can't save one again
let imageMode = false;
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
  imageMode = false;
  syncImageButton();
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
  $("migrate-banner").hidden = m !== "signin";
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
      password: await authPassword(email, password),
      options: { data: profile, emailRedirectTo: location.origin + location.pathname },
    });
    if (error) return say(authMsg, error.message, true);
    localStorage.setItem(STORE_HAS_ACCOUNT, "1");
    owner = data.user?.id ?? "local";
    if (!data.session) {
      fPassword.value = "";
      return setMode("signin", `Almost there! We sent a link to ${email}. Confirm it, then sign in here.`);
    }
    return startSession(name, key, provider);
  }

  if (mode === "signin") {
    const { data, error } = await signIn(supabase, email, password);
    if (error) return say(authMsg, error.message, true);
    localStorage.setItem(STORE_HAS_ACCOUNT, "1");
    owner = data.user.id;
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
        const { error } = await signIn(supabase, account.email!, password);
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
  else await removeAll(owner); // "Forget me" in this-browser-only mode
  clearDevice();
  currentChat = null;
  openWelcome(supabase ? "signin" : "local");
});

// --- chat -------------------------------------------------------------------

function newChat() {
  if (busy) return;
  currentChat = null;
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

interface Live {
  el: HTMLElement; body: HTMLElement; setLabel(l: string): void; done(): void;
  /** Rotate the label through playful words from `pool` until done. */
  cycle(pool: string[]): void;
  /** Show what Mind is doing with a tool, e.g. "Surfing the Web". */
  activity(kind: Activity): void;
  /** Add a starred line under the reply, e.g. "Used Smart Context". */
  starNote(text: string): void;
}

/** A chat bubble. Pass `status` (e.g. "Thinking") to show the spinning loader inside it. */
function addBubble(role: "user" | "assistant", text = "", status = ""): Live {
  const el = document.createElement("div");
  el.className = `bubble ${role}`;
  let setLabel = (_: string) => {};
  let timer = 0;
  let word = "";
  let loader: HTMLElement | null = null;
  if (status) {
    const l = createLoader(status);
    loader = l.el;
    setLabel = l.setLabel;
    el.append(loader);
  }
  const body = document.createElement("div");
  body.className = "body";
  body.textContent = text;
  el.append(body);
  messagesEl.append(el);
  el.scrollIntoView({ block: "end" });
  const stop = () => clearInterval(timer);
  const cycle = (pool: string[]) => {
    stop();
    const next = () => setLabel((word = pick(pool, word)));
    next();
    timer = window.setInterval(next, 3500);
  };
  return {
    el, body, setLabel, cycle,
    activity: (kind) => { stop(); setLabel(pick(ACTIVITY[kind])); },
    starNote: (text) => {
      const n = Object.assign(document.createElement("div"), { className: "star-note", textContent: `\u2726 ${text}` });
      el.append(n);
    },
    done: () => { stop(); loader?.remove(); },
  };
}

function renderImages(parent: HTMLElement, images: Img[]) {
  for (const img of images) {
    const src = `data:${img.mime};base64,${img.data}`;
    const fig = document.createElement("figure");
    fig.className = "pic";
    const image = document.createElement("img");
    image.src = src;
    image.alt = "An image made by Mind";
    image.addEventListener("load", () => parent.scrollIntoView({ block: "end" }));
    const save = document.createElement("a");
    save.href = src;
    save.download = `mind-image.${img.mime.split("/")[1] || "png"}`;
    save.textContent = "Save image";
    fig.append(image, save);
    parent.append(fig);
  }
}

function showNote(text: string) {
  greetingEl.hidden = true;
  addBubble("assistant", text).el.classList.add("note");
}

async function persist(chat: Chat) {
  if (chat.turns.length === 0 || deletedChats.has(chat.id)) return;
  chat.title = (chat.turns.find((t) => t.role === "user")?.text ?? "Chat").slice(0, 60);
  chat.updated = Date.now();
  await saveChat(chat);
  if (!drawer.hidden) void renderHistoryList();
}

async function send(text: string) {
  if (!session || busy) return;
  const makeImage = imageMode;
  busy = true;
  sendBtn.disabled = true;
  greetingEl.hidden = true;
  chatTinkz.setWorking(true);

  if (!currentChat) {
    currentChat = { id: crypto.randomUUID(), owner, title: "", created: Date.now(), updated: Date.now(), turns: [] };
    history = currentChat.turns;
  }
  const chat = currentChat;

  addBubble("user", text);
  history.push({ role: "user", text });
  const reply = addBubble("assistant", "", makeImage ? "Creating image" : pick(WAITING));
  if (!makeImage) reply.cycle(WAITING);

  try {
    if (makeImage) {
      const made = await createImage(session.key, text);
      reply.done();
      reply.body.textContent = made.text;
      renderImages(reply.el, made.images);
      history.push({ role: "assistant", text: made.text, images: made.images });
    } else {
      const system = `${SYSTEM}\n\nUser's name: ${userName()}`;
      let got = "";
      const earlier = history.length > 1; // earlier messages in this chat go along with the new one
      const result = await streamReply(session.provider, session.key, system, history, (delta) => {
        if (!got) reply.cycle(WRITING);
        got += delta;
        reply.body.textContent = got;
        reply.el.scrollIntoView({ block: "end" });
      }, () => { if (!got) reply.activity("web"); });
      reply.done();

      if (result.refused && !got) {
        reply.el.classList.add("note");
        reply.body.textContent = "Mind can't help with that one.";
        history.pop();
      } else {
        history.push({ role: "assistant", text: got });
        if (result.truncated) reply.body.textContent += "\n\n[Reply cut off: it hit the length limit.]";
        if (result.usedWeb) reply.starNote(WEB_NOTE);
        if (earlier) reply.starNote(SMART_CONTEXT_NOTE);
      }
    }
    await persist(chat);
  } catch (err) {
    reply.done();
    reply.el.classList.add("note");
    console.error("Mind error:", err); // the real reason, for debugging
    // Known problems explain themselves; anything else gets the roadblock message.
    reply.body.textContent = err instanceof ChatError ? err.message : ERROR_TEXT;
    history.pop();
    await persist(chat);
  } finally {
    busy = false;
    chatTinkz.setWorking(false);
    sendBtn.disabled = false;
    if (deletedChats.has(chat.id)) newChat(); // it was deleted while Mind was replying
    promptEl.focus();
  }
}

// --- image mode -------------------------------------------------------------

function syncImageButton() {
  imageBtn.classList.toggle("on", imageMode);
  imageBtn.classList.toggle("unavailable", session?.provider !== "gemini");
  imageBtn.setAttribute("aria-pressed", String(imageMode));
  promptEl.placeholder = imageMode ? "Describe the image you want…" : "Ask Mind anything…";
}

imageBtn.addEventListener("click", () => {
  if (session?.provider !== "gemini") {
    showNote("Mind 4 makes images with a Gemini key. Switch to Gemini in Settings to try it.");
    return;
  }
  imageMode = !imageMode;
  syncImageButton();
  promptEl.focus();
});

// --- history drawer ---------------------------------------------------------

async function renderHistoryList() {
  const chats = await listChats(owner);
  historyList.replaceChildren();
  if (!chats.length) {
    historyList.append(Object.assign(document.createElement("li"), { className: "empty", textContent: "No chats yet. Say hi to Mind!" }));
    return;
  }
  for (const c of chats) {
    const li = document.createElement("li");
    if (c.id === currentChat?.id) li.className = "current";
    const open = document.createElement("button");
    open.className = "open";
    open.append(
      Object.assign(document.createElement("span"), { className: "t", textContent: c.title || "Chat" }),
      Object.assign(document.createElement("span"), {
        className: "d",
        textContent: new Date(c.updated).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
      }),
    );
    open.addEventListener("click", () => void openChat(c));
    const del = document.createElement("button");
    del.className = "del";
    del.setAttribute("aria-label", `Delete chat: ${c.title}`);
    del.textContent = "\u00d7";
    del.addEventListener("click", async () => {
      deletedChats.add(c.id);
      await removeChat(c.id);
      if (currentChat?.id === c.id) newChat();
      void renderHistoryList();
    });
    li.append(open, del);
    historyList.append(li);
  }
}

async function openChat(meta: ChatMeta) {
  if (busy) return;
  const turns = await loadTurns(meta.id);
  currentChat = { ...meta, turns };
  history = turns;
  messagesEl.replaceChildren(greetingEl);
  greetingEl.hidden = true;
  for (const t of turns) {
    const b = addBubble(t.role, t.text);
    if (t.images?.length) renderImages(b.el, t.images);
  }
  messagesEl.scrollTop = messagesEl.scrollHeight;
  closeDrawer();
  promptEl.focus();
}

function openDrawer() {
  void renderHistoryList();
  drawer.hidden = false;
  drawerBackdrop.hidden = false;
}
function closeDrawer() {
  drawer.hidden = true;
  drawerBackdrop.hidden = true;
}

$("open-history").addEventListener("click", openDrawer);
$("drawer-close").addEventListener("click", closeDrawer);
drawerBackdrop.addEventListener("click", closeDrawer);
$("drawer-new").addEventListener("click", () => { newChat(); closeDrawer(); });
addEventListener("keydown", (e) => { if (e.key === "Escape" && !drawer.hidden) closeDrawer(); });

$("clear-history").addEventListener("click", async () => {
  if (!confirm("Delete all saved chats on this device? This can't be undone.")) return;
  await removeAll(owner);
  currentChat = null;
  say(settingsMsg, "Chat history deleted.");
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
$("open-settings").addEventListener("click", () => void openSettings());

// --- model picker -----------------------------------------------------------

const modelBtn = $<HTMLButtonElement>("model-btn");
const modelMenu = $("model-menu");
const offline = $("offline");
const offlineTinkz = new Tinkz();
$("offline-tinkz").append(offlineTinkz.stage);

// Models with a time limit count your use on this device (see tickUsage).
const usedKey = (m: MindModel) => `mind.used.${m.id}`;
const usedMs = (m: MindModel) => Number(localStorage.getItem(usedKey(m))) || 0;
const timeLeft = (m: MindModel) => (m.limitMs ? Math.max(0, m.limitMs - usedMs(m)) : Infinity);
const usable = (m: MindModel) => m.ready && timeLeft(m) > 0;
const leftText = (ms: number) => {
  const mins = Math.ceil(ms / 60000);
  return mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`;
};

let currentModel: MindModel = MODELS.find((m) => m.id === localStorage.getItem(STORE_MODEL) && usable(m)) ?? DEFAULT_MODEL;
let wantedModel: MindModel = currentModel; // the one that couldn't connect
let retryTimer = 0;

function renderModelMenu() {
  $("model-name").textContent = currentModel.name;
  modelMenu.replaceChildren();
  for (const m of MODELS) {
    const item = document.createElement("button");
    item.type = "button";
    item.setAttribute("role", "menuitemradio");
    item.setAttribute("aria-checked", String(m.id === currentModel.id));
    item.className = m.id === currentModel.id ? "on" : "";
    item.append(
      Object.assign(document.createElement("span"), { className: "mn", textContent: m.name }),
      Object.assign(document.createElement("span"), {
        className: "mb",
        textContent: !m.limitMs ? m.blurb : timeLeft(m) > 0 ? `${m.blurb} ${leftText(timeLeft(m))} left.` : "Your preview time is used up.",
      }),
    );
    item.addEventListener("click", () => pickModel(m));
    modelMenu.append(item);
  }
}

function toggleModelMenu(open = modelMenu.hidden) {
  if (open) renderModelMenu(); // refresh the time left
  modelMenu.hidden = !open;
  modelBtn.setAttribute("aria-expanded", String(open));
}

function pickModel(m: MindModel) {
  toggleModelMenu(false);
  if (m.ready && timeLeft(m) === 0) return showTimeUp(m);
  if (m.ready && m.notice && m.id !== currentModel.id) return showModelNotice(m);
  if (m.ready) {
    currentModel = m;
    localStorage.setItem(STORE_MODEL, m.id);
    renderModelMenu();
    return;
  }
  showDisconnected(m);
}

const noticeModal = $<HTMLDialogElement>("model-notice");
let noticeFor: MindModel | null = null;

function showModelNotice(m: MindModel) {
  noticeFor = m;
  $("mn-title").textContent = m.notice!.title;
  $("mn-body").replaceChildren(...m.notice!.body.map((t) => Object.assign(document.createElement("p"), { textContent: t })));
  $("mn-use").hidden = false;
  $("mn-use").textContent = `Use ${m.name}`;
  $("mn-stay").textContent = `Stay on ${currentModel.name}`;
  noticeModal.showModal();
}

function showTimeUp(m: MindModel) {
  noticeFor = null;
  $("mn-title").textContent = `${m.name} time is up`;
  $("mn-body").replaceChildren(
    Object.assign(document.createElement("p"), {
      textContent: `You've used all the time ${m.name} allows on this device. Mind has you on ${DEFAULT_MODEL.name}, which has no time limit.`,
    }),
  );
  $("mn-use").hidden = true;
  $("mn-stay").textContent = "Got it";
  if (!noticeModal.open) noticeModal.showModal();
}

// Counts time while a limited model is selected and Mind is open and in view.
const TICK = 15_000;
let lastTick = Date.now();
setInterval(() => {
  const now = Date.now();
  const elapsed = Math.min(now - lastTick, TICK * 2); // a sleeping laptop doesn't count
  lastTick = now;
  if (!currentModel.limitMs || document.hidden || screens.chat.hidden) return;
  localStorage.setItem(usedKey(currentModel), String(usedMs(currentModel) + elapsed));
  if (timeLeft(currentModel) > 0) return;
  const used = currentModel;
  currentModel = DEFAULT_MODEL;
  localStorage.setItem(STORE_MODEL, DEFAULT_MODEL.id);
  renderModelMenu();
  showTimeUp(used);
}, TICK);

$("mn-use").addEventListener("click", () => {
  noticeModal.close();
  if (noticeFor) {
    currentModel = noticeFor;
    localStorage.setItem(STORE_MODEL, noticeFor.id);
    renderModelMenu();
  }
});
$("mn-stay").addEventListener("click", () => noticeModal.close());
noticeModal.addEventListener("click", (e) => { if (e.target === noticeModal) noticeModal.close(); });

function showDisconnected(m: MindModel) {
  wantedModel = m;
  clearTimeout(retryTimer);
  $("offline-back").textContent = `Back to ${currentModel.name}`;
  $("offline-busy").hidden = true;
  $("offline-retry").hidden = false;
  offline.hidden = false;
  requestAnimationFrame(() => offlineTinkz.sad());
  $("offline-retry").focus();
}

function hideDisconnected() {
  clearTimeout(retryTimer);
  offline.hidden = true;
  offlineTinkz.stop();
}

$("offline-retry").addEventListener("click", () => {
  // "Reconnecting…" for a moment, then check again. A model that isn't set up stays disconnected.
  const busyEl = $("offline-busy");
  const loader = createLoader("Reconnecting");
  busyEl.replaceChildren(...Array.from(loader.el.childNodes));
  busyEl.hidden = false;
  $("offline-retry").hidden = true;
  retryTimer = window.setTimeout(() => {
    if (wantedModel.ready) { pickModel(wantedModel); hideDisconnected(); return; }
    busyEl.hidden = true;
    $("offline-retry").hidden = false;
    $("offline-retry").focus();
  }, 1600);
});
$("offline-back").addEventListener("click", hideDisconnected);
addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (!offline.hidden) hideDisconnected();
  else if (!modelMenu.hidden) toggleModelMenu(false);
});
if (STATUS_URL) {
  const link = $<HTMLAnchorElement>("offline-status");
  link.href = STATUS_URL;
  link.hidden = false;
}

modelBtn.addEventListener("click", (e) => { e.stopPropagation(); toggleModelMenu(); });
document.addEventListener("click", (e) => {
  if (!modelMenu.hidden && !modelMenu.contains(e.target as Node)) toggleModelMenu(false);
});
renderModelMenu();

// --- what's new -------------------------------------------------------------

const modal = $<HTMLDialogElement>("whatsnew-modal");

function renderChangelog() {
  const body = $("wn-body");
  body.replaceChildren();
  CHANGELOG.forEach((rel, i) => {
    const sec = document.createElement("section");
    const h = document.createElement("h3");
    h.textContent = rel.headline ?? `${rel.title}: v${rel.version}`;
    if (rel.headline) h.append(Object.assign(document.createElement("span"), { className: "ver", textContent: `v${rel.version}` }));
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

// --- account migration notice -----------------------------------------------

const migrateModal = $<HTMLDialogElement>("migrate-modal");
$("migrate-more").addEventListener("click", () => migrateModal.showModal());
$("migrate-close").addEventListener("click", () => migrateModal.close());
migrateModal.addEventListener("click", (e) => { if (e.target === migrateModal) migrateModal.close(); });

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
  if (user) owner = user.id;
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
